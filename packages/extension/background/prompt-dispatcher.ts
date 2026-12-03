import {
  ActionResult,
  classifyNonCreationPageHint,
  matchToolByUrl,
  NativeActionResult,
  PageCompatibilityReport,
  pushRecentPrompt,
  RecentPromptEntry,
  ToolConfig,
  ToolId
} from '@workspace/shared';
import { pickBestToolTab } from '../adapters/tab-picker';

export async function findExistingToolTab(target: ToolConfig): Promise<chrome.tabs.Tab | undefined> {
  const [currentTabs, allTabs] = await Promise.all([
    chrome.tabs.query({ currentWindow: true }),
    chrome.tabs.query({})
  ]);
  return pickBestToolTab(target, currentTabs, allTabs);
}

export async function openOrFocusToolWithInfo(
  target: ToolConfig
): Promise<{ tab: chrome.tabs.Tab; created: boolean }> {
  const existing = await findExistingToolTab(target);
  if (existing?.id) {
    if (existing.windowId !== undefined) {
      await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
    }
    const tab = (await chrome.tabs.update(existing.id, { active: true })) ?? existing;
    return { tab, created: false };
  }
  const tab = await chrome.tabs.create({ url: target.defaultUrl, active: true });
  return { tab, created: true };
}

export async function openOrFocusTool(target: ToolConfig): Promise<chrome.tabs.Tab> {
  const { tab } = await openOrFocusToolWithInfo(target);
  return tab;
}

function waitForTabComplete(tabId: number, timeoutMs = 15000): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    const onRemoved = (id: number) => {
      if (id === tabId) finish();
    };

    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError || !tab || tab.status === 'complete') {
        finish();
      }
    });
  });
}

async function injectContentScript(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content-scripts/content.js']
    });
    return true;
  } catch {
    return false;
  }
}

export async function maybeInjectCustomToolTab(
  tabId: number,
  url: string | undefined,
  getTools: (includeDisabled?: boolean) => Promise<ToolConfig[]>
): Promise<boolean> {
  if (!url || !url.startsWith('https://')) return false;
  const tools = await getTools(false);
  const matched = matchToolByUrl(tools, url);
  if (!matched?.isCustom) return false;
  try {
    const origin = new URL(url).origin;
    if (chrome.permissions?.contains) {
      const allowed = await chrome.permissions.contains({ origins: [`${origin}/*`] });
      if (!allowed) return false;
    }
  } catch {
    return false;
  }
  return injectContentScript(tabId);
}

export async function reinstateOpenToolTabs(
  getTools: (includeDisabled?: boolean) => Promise<ToolConfig[]>
): Promise<void> {
  try {
    const tools = await getTools(true);
    const tabs = await chrome.tabs.query({});
    const targets = tabs.filter(
      (t) => t.id !== undefined && Boolean(matchToolByUrl(tools, t.url))
    );
    await Promise.allSettled(targets.map((t) => injectContentScript(t.id!)));
  } catch {
    // 忽略关闭中的标签页或受限页面异常
  }
}

/** 带自愈注入与重试的跨标签页消息发送，避免扩展重载或 SPA 尚未挂载时报错 */
export async function sendTabMessageWithHeal<T = ActionResult>(
  tabId: number,
  msg: unknown,
  maxRetries = 8,
  retryDelayMs = 450
): Promise<T | null> {
  let triedInject = false;
  for (let i = 0; i < maxRetries; i++) {
    try {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (tab?.url?.startsWith('https://accounts.google.com')) {
        return {
          ok: false,
          message: '请先在打开的页面完成 Google 账号登录'
        } as unknown as T;
      }
      const resp = (await chrome.tabs.sendMessage(tabId, msg)) as T | undefined;
      if (resp !== undefined) return resp;
    } catch {
      if (!triedInject) {
        triedInject = true;
        await injectContentScript(tabId);
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
    }
    await new Promise((r) => setTimeout(r, retryDelayMs));
  }
  return null;
}

export async function dispatchPromptToTool(
  targetToolId: ToolId,
  text: string,
  autoSubmit: boolean,
  getTools: (includeDisabled?: boolean) => Promise<ToolConfig[]>,
  enqueueStorageOp: (task: () => Promise<void>) => Promise<void>
): Promise<ActionResult> {
  const tools = await getTools(true);
  const target = tools.find((t) => t.id === targetToolId);
  if (!target) {
    return { ok: false, message: '未找到目标工具配置' };
  }
  if (text.trim()) {
    await enqueueStorageOp(async () => {
      const res = await chrome.storage.local.get('recentPrompts');
      const existing = (res.recentPrompts as RecentPromptEntry[] | undefined) ?? [];
      const nextRecent = pushRecentPrompt(existing, text, target.id, 10);
      await chrome.storage.local.set({
        lastDispatchedToolId: target.id,
        recentPrompts: nextRecent
      });
    });
  }
  const { tab, created } = await openOrFocusToolWithInfo(target);
  if (!tab.id) {
    return { ok: false, code: 'TAB_NOT_READY', message: '无法打开目标标签页' };
  }
  await waitForTabComplete(tab.id);
  const latestTab = await chrome.tabs.get(tab.id).catch(() => tab);
  const tabUrl = latestTab.url || tab.url || '';

  const loginHint = classifyNonCreationPageHint(target.id, tabUrl);
  if (tabUrl.startsWith('https://accounts.google.com') && loginHint) {
    return { ok: false, code: 'LOGIN_REQUIRED', message: loginHint };
  }

  if (!created) {
    const preflight = await sendTabMessageWithHeal<NativeActionResult<PageCompatibilityReport>>(
      tab.id,
      { type: 'INSPECT_PAGE_COMPAT' },
      2,
      200
    );
    if (preflight?.ok && preflight.data?.contentScriptAlive && !preflight.data.bestInputSummary) {
      if (preflight.data.diagnosis.includes('尚未完成登录')) {
        return { ok: false, code: 'LOGIN_REQUIRED', message: preflight.data.diagnosis };
      }
      const pageHint = classifyNonCreationPageHint(target.id, preflight.data.url || tabUrl);
      if (pageHint) {
        return { ok: false, code: 'NO_INPUT_ON_PAGE', message: pageHint };
      }
    }
  }

  const result = await sendTabMessageWithHeal<ActionResult>(
    tab.id,
    {
      type: 'FILL_PROMPT',
      payload: { text, autoSubmit, waitTimeoutMs: created ? 12000 : 8000 }
    },
    8,
    450
  );
  if (!result) {
    return { ok: false, code: 'TAB_NOT_READY', message: '页面暂未就绪，请确认已打开目标工具页' };
  }
  if (!result.ok) {
    const afterTab = await chrome.tabs.get(tab.id).catch(() => latestTab);
    const afterUrl = afterTab.url || tabUrl;
    const hint = classifyNonCreationPageHint(target.id, afterUrl);
    if (result.message.includes('登录')) {
      return { ok: false, code: 'LOGIN_REQUIRED', message: hint || result.message };
    }
    return {
      ok: false,
      code: 'NO_INPUT_ON_PAGE',
      message: hint && !result.message.includes('Flow 当前') ? hint : result.message
    };
  }
  return result;
}
