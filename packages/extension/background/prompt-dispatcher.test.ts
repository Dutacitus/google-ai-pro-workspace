import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToolConfig } from '@workspace/shared';
import {
  dispatchPromptToTool,
  maybeInjectCustomToolTab,
  sendTabMessageWithHeal
} from './prompt-dispatcher';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function createSampleTools(): ToolConfig[] {
  return [
    {
      id: 'flow',
      name: 'Flow',
      urlPrefixes: ['https://flow.google.com'],
      defaultUrl: 'https://flow.google.com/',
      promptInputSelector: 'textarea',
      quotaRule: { fallbackText: '在线' }
    },
    {
      id: 'custom-perplexity',
      name: 'Perplexity',
      urlPrefixes: ['https://www.perplexity.ai'],
      defaultUrl: 'https://www.perplexity.ai/',
      isCustom: true,
      enabled: true,
      quotaRule: { fallbackText: '自定义在线' }
    }
  ];
}

describe('prompt-dispatcher', () => {
  it('maybeInjectCustomToolTab injects only when tab matches an authorized custom HTTPS tool', async () => {
    const executeScript = vi.fn().mockResolvedValue([]);
    const contains = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('chrome', {
      permissions: { contains },
      scripting: { executeScript }
    });

    const getTools = async () => createSampleTools();

    expect(await maybeInjectCustomToolTab(1, 'http://www.perplexity.ai/', getTools)).toBe(false);
    expect(await maybeInjectCustomToolTab(2, 'https://flow.google.com/project/1', getTools)).toBe(
      false
    );
    expect(executeScript).not.toHaveBeenCalled();

    expect(await maybeInjectCustomToolTab(3, 'https://www.perplexity.ai/search', getTools)).toBe(
      true
    );
    expect(contains).toHaveBeenCalledWith({ origins: ['https://www.perplexity.ai/*'] });
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 3 },
      files: ['content-scripts/content.js']
    });

    contains.mockResolvedValueOnce(false);
    expect(await maybeInjectCustomToolTab(4, 'https://www.perplexity.ai/search', getTools)).toBe(
      false
    );
  });

  it('sendTabMessageWithHeal short-circuits on Google login and self-heals via executeScript', async () => {
    vi.useFakeTimers();
    const tabsGet = vi.fn();
    const sendMessage = vi.fn();
    const executeScript = vi.fn().mockResolvedValue([]);
    vi.stubGlobal('chrome', {
      tabs: { get: tabsGet, sendMessage },
      scripting: { executeScript }
    });

    tabsGet.mockResolvedValueOnce({ id: 10, url: 'https://accounts.google.com/v3/signin' });
    const loginRes = await sendTabMessageWithHeal<{ ok: boolean; message: string }>(10, {
      type: 'INSPECT_PAGE_COMPAT'
    });
    expect(loginRes?.ok).toBe(false);
    expect(loginRes?.message).toContain('登录');
    expect(sendMessage).not.toHaveBeenCalled();

    tabsGet.mockResolvedValue({ id: 11, url: 'https://flow.google.com/project/abc' });
    sendMessage
      .mockRejectedValueOnce(new Error('Receiving end does not exist'))
      .mockResolvedValueOnce({ ok: true, message: 'filled' });

    const healPromise = sendTabMessageWithHeal<{ ok: boolean; message: string }>(
      11,
      { type: 'FILL_PROMPT' },
      3,
      50
    );
    await vi.runAllTimersAsync();
    const healed = await healPromise;

    expect(executeScript).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(healed).toEqual({ ok: true, message: 'filled' });
  });

  it('dispatchPromptToTool detects non-creation Flow home via preflight and records recentPrompts on success', async () => {
    const localStore: Record<string, unknown> = {};
    const tabsQuery = vi.fn().mockResolvedValue([
      {
        id: 21,
        windowId: 1,
        url: 'https://flow.google.com/',
        status: 'complete',
        active: true
      }
    ]);
    const tabsGet = vi.fn((tabId: number, cb?: (tab: chrome.tabs.Tab) => void) => {
      const tab = {
        id: tabId,
        windowId: 1,
        url: 'https://flow.google.com/',
        status: 'complete'
      } as chrome.tabs.Tab;
      if (cb) cb(tab);
      return Promise.resolve(tab);
    });
    const sendMessage = vi.fn().mockResolvedValue({
      ok: true,
      message: 'ready',
      data: {
        url: 'https://flow.google.com/',
        contentScriptAlive: true,
        bestInputSummary: null,
        diagnosis: 'no input'
      }
    });

    vi.stubGlobal('chrome', {
      runtime: { lastError: undefined },
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: localStore[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(localStore, items);
          })
        }
      },
      windows: { update: vi.fn().mockResolvedValue({}) },
      tabs: {
        query: tabsQuery,
        update: vi.fn(async (id: number) => ({ id, url: 'https://flow.google.com/' })),
        get: tabsGet,
        sendMessage,
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
        onRemoved: { addListener: vi.fn(), removeListener: vi.fn() }
      },
      scripting: { executeScript: vi.fn() }
    });

    const getTools = async () => createSampleTools();
    const enqueueStorageOp = async (task: () => Promise<void>) => {
      await task();
    };

    const preflightFail = await dispatchPromptToTool(
      'flow',
      'Wide cinematic rain shot',
      false,
      getTools,
      enqueueStorageOp
    );
    expect(preflightFail.ok).toBe(false);
    expect(preflightFail.code).toBe('NO_INPUT_ON_PAGE');
    expect(preflightFail.message).toContain('项目首页');
    expect(localStore.lastDispatchedToolId).toBe('flow');
    expect(Array.isArray(localStore.recentPrompts)).toBe(true);

    // Now test successful dispatch on a project page
    tabsQuery.mockResolvedValue([
      {
        id: 22,
        windowId: 1,
        url: 'https://flow.google.com/project/xyz',
        status: 'complete',
        active: true
      }
    ]);
    tabsGet.mockImplementation((tabId: number, cb?: (tab: chrome.tabs.Tab) => void) => {
      const tab = {
        id: tabId,
        windowId: 1,
        url: 'https://flow.google.com/project/xyz',
        status: 'complete'
      } as chrome.tabs.Tab;
      if (cb) cb(tab);
      return Promise.resolve(tab);
    });
    sendMessage
      .mockResolvedValueOnce({
        ok: true,
        data: {
          url: 'https://flow.google.com/project/xyz',
          contentScriptAlive: true,
          bestInputSummary: 'textarea',
          diagnosis: 'ok'
        }
      })
      .mockResolvedValueOnce({ ok: true, message: '已填入 Flow' });

    const okRes = await dispatchPromptToTool(
      'flow',
      'Neon alley dolly shot',
      true,
      getTools,
      enqueueStorageOp
    );
    expect(okRes).toEqual({ ok: true, message: '已填入 Flow' });
  });
});
