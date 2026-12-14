import {
  ActionResult,
  CreditHistoryEntry,
  ExtensionMessage,
  matchToolByUrl,
  NativeActionResult,
  PageCompatibilityReport,
  QuotaState,
  recordDailyUsage,
  ToolConfig,
  ToolId,
  UsageStats
} from '@workspace/shared';
import { ExtensionIdentity, isMessageAllowed, sanitizeQuotaState } from './message-guard';
import { cancelActiveCompose, forwardNativeMessage, startStreamingCompose } from './native-bridge';
import {
  checkToolPageHealth,
  dispatchPromptToTool,
  findExistingToolTab,
  openOrFocusTool,
  sendTabMessageWithHeal
} from './prompt-dispatcher';
import { rememberToolPage } from './tool-pages';

const ALLOWED_CHROME_URLS = new Set([
  'chrome://extensions/shortcuts',
  'chrome://downloads',
  'chrome://extensions'
]);

/** 直接转发给原生宿主的消息与其 action 映射 */
const NATIVE_FORWARD_ACTIONS: Partial<Record<ExtensionMessage['type'], string>> = {
  NATIVE_ARCHIVE: 'ARCHIVE_TEXT',
  NATIVE_LIST_ARCHIVES: 'LIST_ARCHIVES',
  NATIVE_READ_ARCHIVE: 'READ_ARCHIVE',
  NATIVE_DELETE_ARCHIVE: 'DELETE_ARCHIVE',
  NATIVE_OPEN_ARCHIVE_DIR: 'OPEN_ARCHIVE_DIR',
  NATIVE_GET_STORAGE_STATUS: 'GET_STORAGE_STATUS',
  NATIVE_SET_STORAGE_SETTINGS: 'SET_STORAGE_SETTINGS',
  NATIVE_LIST_PROJECT_MEDIA: 'LIST_PROJECT_MEDIA',
  NATIVE_READ_MEDIA_CHUNK: 'READ_MEDIA_CHUNK',
  NATIVE_PROCESS_AUDIO: 'PROCESS_AUDIO',
  NATIVE_OPEN_ARCHIVE_FILE: 'OPEN_ARCHIVE_FILE',
  NATIVE_REVEAL_ARCHIVE_FILE: 'REVEAL_ARCHIVE_FILE',
  NATIVE_DELETE_MEDIA: 'DELETE_MEDIA_FILE',
  NATIVE_SCAN_RECENT_DOWNLOADS: 'SCAN_RECENT_DOWNLOADS',
  NATIVE_IMPORT_DOWNLOAD: 'IMPORT_DOWNLOAD_FILE',
  NATIVE_EXPORT_COLAB_NOTEBOOK: 'EXPORT_COLAB_NOTEBOOK',
  NATIVE_BACKFILL_DRIVE: 'BACKFILL_DRIVE',
  NATIVE_SAVE_COLAB_PLAN: 'SAVE_COLAB_PLAN',
  NATIVE_GET_COLAB_STATUS: 'GET_COLAB_STATUS',
  NATIVE_GET_DOCTOR_REPORT: 'GET_DOCTOR_REPORT',
  NATIVE_PULL_STORYBOARD_INBOX: 'PULL_STORYBOARD_INBOX',
  NATIVE_GENERATE_CONTACT_SHEET: 'GENERATE_CONTACT_SHEET'
};

export interface MessageRouterDeps {
  identity: ExtensionIdentity;
  getTools: (includeDisabled?: boolean) => Promise<ToolConfig[]>;
  openAllEnabledTools: () => Promise<ActionResult>;
  syncRemoteRules: (overrideUrl?: string) => Promise<ActionResult>;
  enqueueStorageOp: (task: () => Promise<void>) => Promise<void>;
  scheduleQuotaSync: () => void;
}

type SendResponse = (response: unknown) => void;

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 保证任何异步分支都会回包，避免调用方一直等到端口关闭 */
function respondWith(task: Promise<unknown>, sendResponse: SendResponse, label: string): true {
  task.then(sendResponse, (err) => {
    sendResponse({ ok: false, message: `${label}失败：${describeError(err)}` } satisfies ActionResult);
  });
  return true;
}

export function createRuntimeMessageListener(deps: MessageRouterDeps) {
  const { getTools, enqueueStorageOp, scheduleQuotaSync } = deps;

  const switchTool = async (toolId: ToolId) => {
    const tools = await getTools(true);
    const target = tools.find((t) => t.id === toolId);
    if (target) await openOrFocusTool(target);
  };

  const isKnownTool = async (toolId: unknown) =>
    (await getTools(true)).some((t) => t.id === toolId);

  const updateQuota = (toolId: ToolId, next: QuotaState) =>
    enqueueStorageOp(async () => {
      if (!(await isKnownTool(toolId))) return;
      const res = await chrome.storage.local.get(['quotas', 'creditHistory']);
      const quotas = (res.quotas as Record<string, QuotaState> | undefined) ?? {};
      const prev = quotas[toolId];
      // 余额只在账号菜单打开时可见：读不到时保留上次读数，不用占位文案覆盖
      if (next.status === 'unknown' && prev?.status === 'ok') return;
      quotas[toolId] = next;

      const updates: Record<string, unknown> = { quotas };

      if (
        prev?.numericValue !== undefined &&
        next.numericValue !== undefined &&
        prev.numericValue !== next.numericValue
      ) {
        const history = (res.creditHistory as CreditHistoryEntry[] | undefined) ?? [];
        const entry: CreditHistoryEntry = {
          timestamp: Date.now(),
          toolId,
          before: prev.numericValue,
          after: next.numericValue,
          delta: next.numericValue - prev.numericValue
        };
        updates.creditHistory = [entry, ...history].slice(0, 30);
      }

      await chrome.storage.local.set(updates);
      scheduleQuotaSync();
    });

  const incrementUsage = (toolId: ToolId) =>
    enqueueStorageOp(async () => {
      if (!(await isKnownTool(toolId))) return;
      const res = await chrome.storage.local.get('usage');
      const usage = (res.usage as Record<string, UsageStats> | undefined) ?? {};
      usage[toolId] = recordDailyUsage(usage[toolId]);
      await chrome.storage.local.set({ usage });
      scheduleQuotaSync();
    });

  /** 提交生成后按页面标注的消耗估算余额；下次真实读数会覆盖 */
  const consumeQuota = (toolId: ToolId, cost: number) =>
    enqueueStorageOp(async () => {
      if (!Number.isInteger(cost) || cost <= 0 || cost > 100_000) return;
      if (!(await isKnownTool(toolId))) return;
      const res = await chrome.storage.local.get('quotas');
      const quotas = (res.quotas as Record<string, QuotaState> | undefined) ?? {};
      const prev = quotas[toolId];
      if (prev?.status !== 'ok' || prev.numericValue === undefined) return;
      const numericValue = Math.max(0, prev.numericValue - cost);
      quotas[toolId] = {
        ...prev,
        numericValue,
        estimated: true,
        text: `约剩余: ${numericValue} 积分（估算）`
      };
      await chrome.storage.local.set({ quotas });
      scheduleQuotaSync();
    });

  const refreshQuota = async (toolId: ToolId): Promise<ActionResult> => {
    const tools = await getTools(true);
    const target = tools.find((t) => t.id === toolId);
    if (!target) return { ok: false, message: '未找到目标工具配置' };
    const tab = await findExistingToolTab(target);
    if (!tab?.id) return { ok: false, message: `请先打开 ${target.name} 页面后再刷新` };
    const resp = await sendTabMessageWithHeal<ActionResult>(
      tab.id,
      { type: 'SCRAPE_QUOTA_NOW' },
      3,
      300
    );
    if (!resp) return { ok: false, message: '页面暂未响应，请确认页面已加载完成' };
    return resp.ok ? { ok: true, message: `${target.name} 状态已同步：${resp.message}` } : resp;
  };

  const refreshAllQuotas = async (): Promise<ActionResult> => {
    const tools = await getTools(false);
    const quotaTools = tools.filter((t) =>
      Boolean(t.quotaRule.selectors?.length || t.quotaRule.regex)
    );
    const targetTools = quotaTools.length > 0 ? quotaTools : tools;
    const tabs = await chrome.tabs.query({});
    let synced = 0;
    let openMatched = 0;

    await Promise.all(
      targetTools.map(async (tool) => {
        const tab = tabs.find((t) => Boolean(matchToolByUrl([tool], t.url)));
        if (!tab?.id) return;
        openMatched += 1;
        const resp = await sendTabMessageWithHeal<ActionResult>(
          tab.id,
          { type: 'SCRAPE_QUOTA_NOW' },
          3,
          300
        );
        if (resp?.ok) synced += 1;
      })
    );

    if (openMatched === 0) {
      return { ok: false, message: '当前没有已打开的积分工具页面（请先打开 Flow / Flow Music）' };
    }
    return {
      ok: synced > 0,
      message:
        synced > 0
          ? `已同步 ${synced}/${openMatched} 个已打开工具的实时额度`
          : '未读到额度：请在 Flow / Flow Music 页面打开账号菜单后重试'
    };
  };

  const diagnoseActiveTab = async (): Promise<NativeActionResult<PageCompatibilityReport>> => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const manifest = chrome.runtime.getManifest();
    const extensionVersion = manifest.version_name || manifest.version || '未知';
    const url = tab?.url || '';
    const title = tab?.title || '';
    const tools = await getTools(true);
    const matched = matchToolByUrl(tools, url);

    const failedReport = (diagnosis: string, promptInputSelector: string) => {
      const report: PageCompatibilityReport = {
        url,
        title,
        extensionVersion,
        matchedToolId: matched?.id ?? null,
        matchedToolName: matched?.name ?? null,
        contentScriptAlive: false,
        promptInputSelector,
        bestInputSummary: null,
        submitButtonSummary: null,
        quotaSummary: null,
        diagnosis,
        candidates: [],
        checkedAt: Date.now()
      };
      return { ok: false, message: diagnosis, data: report };
    };

    if (!tab?.id || !url) {
      return failedReport('未检测到当前激活的浏览器标签页', '');
    }

    const isLoginPage = url.startsWith('https://accounts.google.com');
    if (!url.startsWith('https://') || isLoginPage) {
      return failedReport(
        isLoginPage
          ? '当前停留在 Google 登录页，请先完成账号登录后再检测'
          : '当前页面为浏览器内部页或非 HTTPS 工具页，无法注入内容脚本',
        matched?.promptInputSelector || ''
      );
    }

    const resp = await sendTabMessageWithHeal<NativeActionResult<PageCompatibilityReport>>(
      tab.id,
      { type: 'INSPECT_PAGE_COMPAT' },
      4,
      300
    );
    if (resp?.ok && resp.data) return resp;

    return failedReport(
      resp?.message || '当前标签页内容脚本未响应，建议先点击上方「重载扩展」或按 ⌘+R 刷新网页后重试',
      matched?.promptInputSelector || ''
    );
  };

  const grabFromActiveTab = async (
    extractType: 'EXTRACT_LATEST_RESPONSE' | 'EXTRACT_SELECTION'
  ): Promise<ActionResult> => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return { ok: false, message: '未找到当前激活标签页' };
    const resp = await sendTabMessageWithHeal<ActionResult>(
      tab.id,
      { type: extractType },
      3,
      300
    );
    if (!resp?.ok || !resp.message) {
      return { ok: false, message: resp?.message || '当前页面暂不支持提取或内容为空' };
    }
    await chrome.storage.local.set({ draftPrompt: resp.message, draftUpdatedAt: Date.now() });
    const grabbedFrom = matchToolByUrl(await getTools(true), tab.url);
    if (grabbedFrom) await enqueueStorageOp(() => rememberToolPage(grabbedFrom.id, tab.url));
    return { ok: true, message: resp.message };
  };

  const openToolUrl = async (raw: string, reload = false): Promise<ActionResult> => {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return { ok: false, message: '无效的工具地址' };
    }
    if (parsed.protocol !== 'https:') {
      return { ok: false, message: '仅支持打开 HTTPS 工具地址' };
    }
    const tools = await getTools(false);
    const matched = matchToolByUrl(tools, parsed.href);
    if (!matched && !parsed.href.startsWith('https://aistudio.google.com/')) {
      return { ok: false, message: '该网址不在已配置工具白名单中' };
    }
    const tabs = await chrome.tabs.query({});
    const existing = tabs.find((t) => t.id !== undefined && t.url?.startsWith(parsed.href));
    if (existing?.id) {
      if (existing.windowId !== undefined) {
        await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
      }
      await chrome.tabs.update(existing.id, { active: true });
      // 页面内容来自刚刚改写过的文件时需要重新载入
      if (reload) await chrome.tabs.reload(existing.id);
    } else {
      await chrome.tabs.create({ url: parsed.href, active: true });
    }
    return { ok: true, message: '已打开目标页面' };
  };

  return (
    msg: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: SendResponse
  ): boolean => {
    if (!msg || typeof msg.type !== 'string') return false;
    if (!isMessageAllowed(msg.type, sender, deps.identity)) {
      sendResponse({ ok: false, message: '该来源无权执行此操作' } satisfies ActionResult);
      return false;
    }

    const nativeAction = NATIVE_FORWARD_ACTIONS[msg.type];
    if (nativeAction) {
      const payload = 'payload' in msg ? msg.payload : undefined;
      forwardNativeMessage({ action: nativeAction, payload: payload ?? {} }, sendResponse);
      return true;
    }

    switch (msg.type) {
      case 'SWITCH_TOOL':
        switchTool(msg.payload?.toolId).catch(() => {});
        return false;
      case 'OPEN_ALL_TOOLS':
        return respondWith(deps.openAllEnabledTools(), sendResponse, '打开工具');
      case 'OPEN_CHROME_URL': {
        if (!ALLOWED_CHROME_URLS.has(msg.payload.url)) {
          sendResponse({ ok: false, message: '不支持打开该内部地址' } satisfies ActionResult);
          return false;
        }
        const opened = chrome.tabs
          .create({ url: msg.payload.url, active: true })
          .then((): ActionResult => ({ ok: true, message: '已打开浏览器设置页' }));
        return respondWith(opened, sendResponse, '打开');
      }
      case 'UPDATE_QUOTA': {
        const state = sanitizeQuotaState(msg.payload?.state);
        if (state) updateQuota(msg.payload.toolId, state).catch(() => {});
        return false;
      }
      case 'INCREMENT_USAGE':
        incrementUsage(msg.payload?.toolId).catch(() => {});
        return false;
      case 'CONSUME_QUOTA':
        consumeQuota(msg.payload?.toolId, msg.payload?.cost).catch(() => {});
        return false;
      case 'REFRESH_QUOTA':
        return respondWith(refreshQuota(msg.payload.toolId), sendResponse, '刷新额度');
      case 'REFRESH_ALL_QUOTAS':
        return respondWith(refreshAllQuotas(), sendResponse, '刷新额度');
      case 'DIAGNOSE_ACTIVE_TAB':
        return respondWith(diagnoseActiveTab(), sendResponse, '页面诊断');
      case 'CHECK_PAGE_HEALTH':
        return respondWith(
          checkToolPageHealth(msg.payload?.targetToolId, getTools),
          sendResponse,
          '页面健康检查'
        );
      case 'GRAB_LATEST_RESPONSE':
        return respondWith(grabFromActiveTab('EXTRACT_LATEST_RESPONSE'), sendResponse, '提取');
      case 'GRAB_PAGE_SELECTION':
        return respondWith(grabFromActiveTab('EXTRACT_SELECTION'), sendResponse, '提取');
      case 'SYNC_RULES_NOW':
        return respondWith(deps.syncRemoteRules(msg.payload?.url), sendResponse, '规则同步');
      case 'DISPATCH_PROMPT':
        return respondWith(
          dispatchPromptToTool(
            msg.payload.targetToolId,
            msg.payload.text,
            Boolean(msg.payload.autoSubmit),
            getTools,
            enqueueStorageOp
          ),
          sendResponse,
          '派发'
        );
      case 'NATIVE_COMPOSE_VIDEO':
      case 'NATIVE_COMPOSE_IMAGE_VIDEO': {
        const action =
          msg.type === 'NATIVE_COMPOSE_VIDEO' ? 'COMPOSE_PROJECT_VIDEO' : 'COMPOSE_IMAGE_VIDEO';
        if (msg.payload.streamProgress) {
          startStreamingCompose(
            action,
            msg.payload as unknown as Record<string, unknown>,
            sendResponse
          );
        } else {
          forwardNativeMessage({ action, payload: msg.payload }, sendResponse);
        }
        return true;
      }
      case 'NATIVE_CANCEL_COMPOSE':
        sendResponse(cancelActiveCompose());
        return false;
      case 'OPEN_TOOL_URL':
        return respondWith(
          openToolUrl(msg.payload?.url?.trim() || '', msg.payload?.reload === true),
          sendResponse,
          '打开页面'
        );
      default:
        return false;
    }
  };
}
