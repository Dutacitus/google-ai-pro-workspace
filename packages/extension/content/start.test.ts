// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtensionMessage } from '@workspace/shared';
import { extractLatestResponseText, getFallbackConfig } from './page-context';
import { startContentScript } from './start';

type MessageListener = (
  msg: ExtensionMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (resp?: unknown) => void
) => boolean;

let store: Record<string, unknown>;
let messageListeners: Set<MessageListener>;
let storageListeners: Set<unknown>;
let sent: ExtensionMessage[];
let teardown: (() => void) | undefined;

function stubChrome() {
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'ext-id',
      lastError: undefined,
      getManifest: () => ({ version: '3.0.0' }),
      sendMessage: vi.fn((msg: ExtensionMessage, cb?: (res: unknown) => void) => {
        sent.push(msg);
        cb?.({ ok: true, message: 'ok' });
      }),
      onMessage: {
        addListener: (l: MessageListener) => messageListeners.add(l),
        removeListener: (l: MessageListener) => messageListeners.delete(l)
      }
    },
    storage: {
      local: {
        get: vi.fn(async () => ({ ...store })),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store, items);
        })
      },
      onChanged: {
        addListener: (l: unknown) => storageListeners.add(l),
        removeListener: (l: unknown) => storageListeners.delete(l)
      }
    }
  });
}

function setUrl(url: string) {
  (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(url);
}

function ask(msg: ExtensionMessage): Promise<{ ok: boolean; message: string }> {
  const [listener] = [...messageListeners];
  return new Promise((resolve) => {
    listener(msg, {}, (resp) => resolve(resp as { ok: boolean; message: string }));
  });
}

beforeEach(() => {
  store = { floatingDockEnabled: false };
  messageListeners = new Set();
  storageListeners = new Set();
  sent = [];
  document.body.innerHTML = '';
  setUrl('https://gemini.google.com/app');
  stubChrome();
});

afterEach(() => {
  teardown?.();
  teardown = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('extractLatestResponseText', () => {
  it('returns the last non-empty reply and skips invalid selectors', () => {
    document.body.innerHTML = '<article>first</article><article>second</article><article></article>';
    const config = { ...getFallbackConfig(), responseSelectors: [':::bad'] };
    expect(extractLatestResponseText(config)).toBe('second');
    document.body.innerHTML = '';
    expect(extractLatestResponseText(config)).toBeNull();
  });
});

describe('content script', () => {
  it('registers once and removes every listener on teardown', async () => {
    teardown = await startContentScript();
    expect(messageListeners.size).toBe(1);
    expect(storageListeners.size).toBe(1);

    expect(await startContentScript()).toBeUndefined();
    expect(messageListeners.size).toBe(1);

    teardown?.();
    expect(messageListeners.size).toBe(0);
    expect(storageListeners.size).toBe(0);
  });

  it('does nothing on the Google sign-in page', async () => {
    setUrl('https://accounts.google.com/signin');
    expect(await startContentScript()).toBeUndefined();
    expect(messageListeners.size).toBe(0);
  });

  it('answers extraction requests', async () => {
    teardown = await startContentScript();
    expect(await ask({ type: 'EXTRACT_LATEST_RESPONSE' })).toMatchObject({ ok: false });
    document.body.innerHTML = '<model-response>生成结果</model-response>';
    expect(await ask({ type: 'EXTRACT_LATEST_RESPONSE' })).toEqual({
      ok: true,
      message: '生成结果'
    });
    expect(await ask({ type: 'EXTRACT_SELECTION' })).toMatchObject({ ok: false });
  });

  it('reports quota for the matched tool on demand', async () => {
    teardown = await startContentScript();
    const res = await ask({ type: 'SCRAPE_QUOTA_NOW' });
    expect(res.ok).toBe(true);
    expect(sent).toContainEqual(
      expect.objectContaining({
        type: 'UPDATE_QUOTA',
        payload: expect.objectContaining({ toolId: 'gemini' })
      })
    );
  });

  it('tells the user to open the account menu when a balance is not visible', async () => {
    setUrl('https://www.flowmusic.app/');
    teardown = await startContentScript();
    const res = await ask({ type: 'SCRAPE_QUOTA_NOW' });
    expect(res).toMatchObject({ ok: false });
    expect(res.message).toContain('打开账号菜单');
  });

  it('still samples quota while the page keeps mutating', async () => {
    vi.useFakeTimers();
    setUrl('https://www.flowmusic.app/');
    teardown = await startContentScript();
    await vi.advanceTimersByTimeAsync(10_000);
    sent.length = 0;

    document.body.innerHTML = '<div role="menu"><div role="menuitem">10630 credits</div></div>';
    const clock = document.body.appendChild(document.createElement('span'));
    // 模拟播放器计时：变动间隔短于防抖时间
    for (let i = 0; i < 10; i++) {
      clock.textContent = `0:0${i}`;
      await vi.advanceTimersByTimeAsync(300);
    }

    expect(sent).toContainEqual(
      expect.objectContaining({
        type: 'UPDATE_QUOTA',
        payload: expect.objectContaining({
          toolId: 'flowmusic',
          state: expect.objectContaining({ status: 'ok', numericValue: 10630 })
        })
      })
    );
  });

  it('reports a failure instead of hanging when page inspection throws', async () => {
    teardown = await startContentScript();
    chrome.runtime.getManifest = () => {
      throw new Error('context gone');
    };
    expect(await ask({ type: 'INSPECT_PAGE_COMPAT' })).toEqual({
      ok: false,
      message: '页面操作失败：context gone'
    });
  });

  it('counts one debounced usage event for Enter in the prompt box', async () => {
    teardown = await startContentScript();
    vi.useFakeTimers();
    document.body.innerHTML = '<div role="textbox"></div>';
    const box = document.querySelector('div') as HTMLDivElement;
    const press = (init: KeyboardEventInit) =>
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init }));
    press({ shiftKey: true });
    vi.advanceTimersByTime(2000);
    expect(sent.filter((m) => m.type === 'INCREMENT_USAGE')).toHaveLength(0);
    press({});
    press({});
    vi.advanceTimersByTime(2000);
    expect(sent.filter((m) => m.type === 'INCREMENT_USAGE')).toHaveLength(1);
  });
});
