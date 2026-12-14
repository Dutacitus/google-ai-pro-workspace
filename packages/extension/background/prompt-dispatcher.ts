import {
  ActionResult,
  classifyNonCreationPageHint,
  isToolHomeUrl,
  matchToolByUrl,
  NativeActionResult,
  PageCompatibilityReport,
  PageHealthStatus,
  pushRecentPrompt,
  RecentPromptEntry,
  ToolConfig,
  ToolId,
  toolWorkspaceUrl
} from '@workspace/shared';
import { pickBestToolTab } from '../adapters/tab-picker';
import { forgetToolPage, recallToolPage, rememberToolPage } from './tool-pages';

/** 首页可能立即跳进上次的项目，判定“停在首页”前稍等片刻 */
const HOME_SETTLE_MS = 600;

export async function findExistingToolTab(target: ToolConfig): Promise<chrome.tabs.Tab | undefined> {
  const [currentTabs, allTabs] = await Promise.all([
    chrome.tabs.query({ currentWindow: true }),
    chrome.tabs.query({})
  ]);
  return pickBestToolTab(target, currentTabs, allTabs);
}

interface OpenedTool {
  tab: chrome.tabs.Tab;
  /** 新开或重新导航的页面，需要更长的就绪等待 */
  created: boolean;
  /** 本次按项目记忆打开的地址 */
  recalled?: string;
}

async function focusTab(existing: chrome.tabs.Tab, url?: string): Promise<chrome.tabs.Tab> {
  if (existing.windowId !== undefined) {
    await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
  }
  return (await chrome.tabs.update(existing.id!, { active: true, ...(url ? { url } : {}) })) ?? existing;
}

/**
 * 当前项目记得具体创作页时优先回到那里（用户眼前正看着另一个创作页时除外），
 * 复用停在首页的标签页，没有才新开。
 */
async function openRecalledPage(target: ToolConfig, page: string): Promise<OpenedTool> {
  const [currentTabs, allTabs] = await Promise.all([
    chrome.tabs.query({ currentWindow: true }),
    chrome.tabs.query({})
  ]);
  const open =
    allTabs.find((t) => toolWorkspaceUrl(target.id, t.url) === page) ??
    currentTabs.find((t) => t.active && toolWorkspaceUrl(target.id, t.url));
  if (open?.id) return { tab: await focusTab(open), created: false };
  const home = allTabs.find((t) => t.id !== undefined && isToolHomeUrl(target.id, t.url));
  if (home) return { tab: await focusTab(home, page), created: true, recalled: page };
  const tab = await chrome.tabs.create({ url: page, active: true });
  return { tab, created: true, recalled: page };
}

export async function openOrFocusToolWithInfo(target: ToolConfig): Promise<OpenedTool> {
  const page = await recallToolPage(target.id).catch(() => undefined);
  if (page) return openRecalledPage(target, page);
  const existing = await findExistingToolTab(target);
  if (existing?.id) return { tab: await focusTab(existing), created: false };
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
  const { tab, created, recalled } = await openOrFocusToolWithInfo(target);
  if (!tab.id) {
    return { ok: false, code: 'TAB_NOT_READY', message: '无法打开目标标签页' };
  }
  await waitForTabComplete(tab.id);
  let latestTab = await chrome.tabs.get(tab.id).catch(() => tab);
  if (isToolHomeUrl(target.id, latestTab.url)) {
    await new Promise((resolve) => setTimeout(resolve, HOME_SETTLE_MS));
    latestTab = await chrome.tabs.get(tab.id).catch(() => latestTab);
  }
  const tabUrl = latestTab.url || tab.url || '';
  const onHome = isToolHomeUrl(target.id, tabUrl);
  // 记住的页面已经打不开（被删除后跳回首页）
  if (recalled && onHome) await forgetToolPage(target.id);

  const loginHint = classifyNonCreationPageHint(target.id, tabUrl);
  if (tabUrl.startsWith('https://accounts.google.com') && loginHint) {
    return { ok: false, code: 'LOGIN_REQUIRED', message: loginHint };
  }

  if (!created || onHome) {
    const preflight = await sendTabMessageWithHeal<NativeActionResult<PageCompatibilityReport>>(
      tab.id,
      { type: 'INSPECT_PAGE_COMPAT' },
      2,
      200
    );
    const alive = Boolean(preflight?.ok && preflight.data?.contentScriptAlive);
    if (alive && preflight!.data!.diagnosis.includes('尚未完成登录')) {
      return { ok: false, code: 'LOGIN_REQUIRED', message: preflight!.data!.diagnosis };
    }
    if (alive && !preflight!.data!.bestInputSummary) {
      const pageHint = classifyNonCreationPageHint(target.id, preflight!.data!.url || tabUrl);
      if (pageHint && !onHome) {
        return { ok: false, code: 'NO_INPUT_ON_PAGE', message: pageHint };
      }
    }
    // 项目列表首页没有提示词框（搜索框不算），不必等到填充超时
    const homeHint = onHome ? classifyNonCreationPageHint(target.id, tabUrl) : null;
    if (homeHint) {
      return {
        ok: false,
        code: 'NO_INPUT_ON_PAGE',
        message: `${homeHint}。派发成功一次后，本项目下次会直接打开那个页面`
      };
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
    const healthResp = await sendTabMessageWithHeal<NativeActionResult<PageHealthStatus>>(
      tab.id,
      { type: 'INSPECT_PAGE_HEALTH' },
      1,
      0
    );
    const alert = healthResp?.data?.alert;
    if (alert?.kind === 'rate_limit') {
      return { ok: false, code: 'RATE_LIMITED', message: alert.text };
    }
    if (alert?.kind === 'queue_full') {
      return { ok: false, code: 'QUEUE_FULL', message: alert.text };
    }
    if (alert?.kind === 'login_required') {
      return { ok: false, code: 'LOGIN_REQUIRED', message: alert.text };
    }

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
  const filledTab = await chrome.tabs.get(tab.id).catch(() => latestTab);
  await enqueueStorageOp(() => rememberToolPage(target.id, filledTab.url || tabUrl));
  return result;
}

/** 非侵入式探测目标工具页是否存在限流 / 队列满 / 登录异常 */
export async function checkToolPageHealth(
  targetToolId: ToolId | undefined,
  getTools: (includeDisabled?: boolean) => Promise<ToolConfig[]>
): Promise<NativeActionResult<PageHealthStatus>> {
  const tools = await getTools(true);
  let tab: chrome.tabs.Tab | undefined;
  if (targetToolId) {
    const target = tools.find((t) => t.id === targetToolId);
    if (!target) {
      return {
        ok: true,
        message: '未找到目标工具配置',
        data: { url: '', alert: null, submitReady: false }
      };
    }
    tab = await findExistingToolTab(target);
  } else {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    tab = active;
  }

  if (!tab?.id) {
    return {
      ok: true,
      message: '尚未打开目标工具标签页',
      data: { url: '', alert: null, submitReady: false }
    };
  }

  const url = tab.url || '';
  if (url.startsWith('https://accounts.google.com')) {
    return {
      ok: true,
      code: 'LOGIN_REQUIRED',
      message: '当前停留在 Google 登录页，请先完成账号登录',
      data: {
        url,
        alert: {
          kind: 'login_required',
          text: '当前停留在 Google 登录页，请先完成账号登录'
        },
        submitReady: false
      }
    };
  }

  if (!url.startsWith('https://')) {
    return {
      ok: true,
      message: '当前标签页不是 HTTPS 工具页',
      data: { url, alert: null, submitReady: false }
    };
  }

  const resp = await sendTabMessageWithHeal<NativeActionResult<PageHealthStatus>>(
    tab.id,
    { type: 'INSPECT_PAGE_HEALTH' },
    2,
    200
  );
  if (resp?.data) {
    return { ok: true, message: resp.message, data: resp.data };
  }
  return {
    ok: true,
    message: '页面健康检查未响应',
    data: { url, alert: null, submitReady: false }
  };
}
