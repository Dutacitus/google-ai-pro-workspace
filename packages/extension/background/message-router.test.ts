import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOOLS, ExtensionMessage } from '@workspace/shared';
import { isMessageAllowed, sanitizeQuotaState } from './message-guard';
import { createRuntimeMessageListener, MessageRouterDeps } from './message-router';
import { forwardNativeMessage } from './native-bridge';

vi.mock('./native-bridge', () => ({
  cancelActiveCompose: vi.fn(() => ({ ok: true, message: 'cancelled' })),
  forwardNativeMessage: vi.fn(),
  startStreamingCompose: vi.fn()
}));

const identity = { id: 'ext-id', baseUrl: 'chrome-extension://ext-id/' };
const panelSender = { id: 'ext-id', url: 'chrome-extension://ext-id/sidepanel.html' };
const contentSender = {
  id: 'ext-id',
  url: 'https://gemini.google.com/app',
  tab: { id: 1 } as chrome.tabs.Tab
};

let store: Record<string, unknown>;
const createTab = vi.fn();

beforeEach(() => {
  store = {};
  createTab.mockResolvedValue({});
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async () => ({ ...store })),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store, items);
        })
      }
    },
    tabs: { create: createTab, query: vi.fn(async () => []) }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function setup(overrides: Partial<MessageRouterDeps> = {}) {
  const pending: Promise<void>[] = [];
  const deps: MessageRouterDeps = {
    identity,
    getTools: vi.fn(async () => DEFAULT_TOOLS),
    openAllEnabledTools: vi.fn(async () => ({ ok: true, message: 'opened' })),
    syncRemoteRules: vi.fn(async () => ({ ok: true, message: 'synced' })),
    enqueueStorageOp: (task) => {
      const run = task();
      pending.push(run);
      return run;
    },
    scheduleQuotaSync: vi.fn(),
    ...overrides
  };
  const listener = createRuntimeMessageListener(deps);
  const send = (msg: unknown, sender: chrome.runtime.MessageSender = panelSender) => {
    const sendResponse = vi.fn();
    const keepOpen = listener(msg as ExtensionMessage, sender, sendResponse);
    return { keepOpen, sendResponse };
  };
  return { deps, send, settle: () => Promise.all(pending) };
}

describe('message guard', () => {
  it('limits content scripts to low-risk messages', () => {
    expect(isMessageAllowed('NATIVE_DELETE_ARCHIVE', panelSender, identity)).toBe(true);
    expect(isMessageAllowed('NATIVE_DELETE_ARCHIVE', contentSender, identity)).toBe(false);
    expect(isMessageAllowed('UPDATE_QUOTA', contentSender, identity)).toBe(true);
    expect(isMessageAllowed('UPDATE_QUOTA', { id: 'other' }, identity)).toBe(false);
  });

  it('normalises quota reports and drops malformed ones', () => {
    expect(sanitizeQuotaState(null)).toBeNull();
    expect(sanitizeQuotaState({ text: 1, status: 'ok' })).toBeNull();
    expect(sanitizeQuotaState({ text: 'x', status: 'weird' })).toBeNull();
    expect(
      sanitizeQuotaState({ text: 'a'.repeat(999), status: 'ok', numericValue: NaN, x: 1 }, 42)
    ).toEqual({ text: 'a'.repeat(200), status: 'ok', updatedAt: 42 });
  });
});

describe('runtime message router', () => {
  it('rejects privileged messages coming from a web page', () => {
    const { send } = setup();
    const { keepOpen, sendResponse } = send(
      { type: 'NATIVE_DELETE_ARCHIVE', payload: {} },
      contentSender
    );
    expect(keepOpen).toBe(false);
    expect(sendResponse).toHaveBeenCalledWith({ ok: false, message: '该来源无权执行此操作' });
    expect(forwardNativeMessage).not.toHaveBeenCalled();
  });

  it('maps native messages to host actions', () => {
    const { send } = setup();
    const { keepOpen } = send({ type: 'NATIVE_GET_STORAGE_STATUS' });
    expect(keepOpen).toBe(true);
    expect(forwardNativeMessage).toHaveBeenCalledWith(
      { action: 'GET_STORAGE_STATUS', payload: {} },
      expect.any(Function)
    );
  });

  it('always replies when an async branch throws', async () => {
    const { send } = setup({
      syncRemoteRules: vi.fn(async () => {
        throw new Error('boom');
      })
    });
    const { keepOpen, sendResponse } = send({ type: 'SYNC_RULES_NOW', payload: {} });
    expect(keepOpen).toBe(true);
    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith({ ok: false, message: '规则同步失败：boom' })
    );
  });

  it('only opens allow-listed internal pages', async () => {
    const { send } = setup();
    const denied = send({ type: 'OPEN_CHROME_URL', payload: { url: 'chrome://settings' } });
    expect(denied.sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
    expect(createTab).not.toHaveBeenCalled();

    const allowed = send({ type: 'OPEN_CHROME_URL', payload: { url: 'chrome://downloads' } });
    await vi.waitFor(() =>
      expect(allowed.sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: true }))
    );
  });

  it('refuses tool URLs outside the configured tools', async () => {
    const { send } = setup();
    const { sendResponse } = send({
      type: 'OPEN_TOOL_URL',
      payload: { url: 'https://evil.example/' }
    });
    await vi.waitFor(() =>
      expect(sendResponse).toHaveBeenCalledWith({
        ok: false,
        message: '该网址不在已配置工具白名单中'
      })
    );
    expect(createTab).not.toHaveBeenCalled();
  });

  it('stores quota and usage only for known tools', async () => {
    const { send, settle } = setup();
    const state = { text: '100', status: 'ok', updatedAt: 1, numericValue: 100 };
    send({ type: 'UPDATE_QUOTA', payload: { toolId: '__proto__', state } }, contentSender);
    send({ type: 'INCREMENT_USAGE', payload: { toolId: 'nope' } }, contentSender);
    await settle();
    expect(store).toEqual({});

    send({ type: 'UPDATE_QUOTA', payload: { toolId: 'flow', state } }, contentSender);
    await settle();
    expect(store.quotas).toEqual({ flow: state });
  });

  it('keeps the last known balance when a page cannot currently show it', async () => {
    const { send, settle } = setup();
    const known = { text: '剩余: 100 积分', status: 'ok', updatedAt: 1, numericValue: 100 };
    const hidden = { text: '等待同步积分', status: 'unknown', updatedAt: 2 };

    send({ type: 'UPDATE_QUOTA', payload: { toolId: 'flow', state: hidden } }, contentSender);
    await settle();
    expect(store.quotas).toEqual({ flow: hidden });

    send({ type: 'UPDATE_QUOTA', payload: { toolId: 'flow', state: known } }, contentSender);
    await settle();
    send({ type: 'UPDATE_QUOTA', payload: { toolId: 'flow', state: hidden } }, contentSender);
    await settle();
    expect(store.quotas).toEqual({ flow: known });

    const broken = { ...hidden, status: 'error' };
    send({ type: 'UPDATE_QUOTA', payload: { toolId: 'flow', state: broken } }, contentSender);
    await settle();
    expect(store.quotas).toEqual({ flow: broken });
  });
});

describe('quota estimate', () => {
  it('deducts a generation cost without refreshing the reading time', async () => {
    store.quotas = {
      flow: { text: '剩余: 100 积分', numericValue: 100, status: 'ok', updatedAt: 5 }
    };
    const { send, settle } = setup();
    send({ type: 'CONSUME_QUOTA', payload: { toolId: 'flow', cost: 24 } }, contentSender);
    send({ type: 'CONSUME_QUOTA', payload: { toolId: 'flow', cost: -3 } }, contentSender);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await settle();
    expect((store.quotas as Record<string, unknown>).flow).toEqual({
      text: '约剩余: 76 积分（估算）',
      numericValue: 76,
      status: 'ok',
      updatedAt: 5,
      estimated: true
    });
  });
});
