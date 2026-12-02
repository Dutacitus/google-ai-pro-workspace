import {
  ActionResult,
  applyCustomTools,
  buildDefaultArchiveFilename,
  buildDownloadSubpath,
  classifyNonCreationPageHint,
  CreditHistoryEntry,
  CustomToolsState,
  ExtensionMessage,
  matchToolByUrl,
  MediaSyncEvent,
  mergeToolConfigs,
  NativeActionResult,
  PageCompatibilityReport,
  pushRecentPrompt,
  QuotaState,
  QuotaSyncStatus,
  RecentPromptEntry,
  recordDailyUsage,
  RemoteRulesConfig,
  splitStoryboardPrompts,
  StoryboardItem,
  ToolConfig,
  ToolId,
  UsageStats
} from '@workspace/shared';
import {
  detectMediaDownloadSync,
  extractProjectFromDownloadPath,
  inferMediaToolFromTabs,
  mayBeFlowSignedDownload
} from '../adapters/download-matcher';
import { syncRemoteRulesWithDeps } from '../adapters/remote-rules-sync';
import { pickBestToolTab } from '../adapters/tab-picker';

const NATIVE_HOST_NAME = 'ai.workspace.native_host';
const CONTEXT_MENU_ROOT_ID = 'gaw-root';
const CONTEXT_MENU_TO_DRAFT = 'gaw-to-draft';
const CONTEXT_MENU_TO_STORYBOARD = 'gaw-to-storyboard';
const CONTEXT_MENU_ARCHIVE_NOW = 'gaw-archive-now';
const CONTEXT_MENU_SEP_1 = 'gaw-sep-1';
const CONTEXT_MENU_SEND_PREFIX = 'gaw-send:';

const ALLOWED_CHROME_URLS = new Set([
  'chrome://extensions/shortcuts',
  'chrome://downloads',
  'chrome://extensions'
]);

const COMMAND_TO_TOOL: Record<string, ToolId> = {
  'switch-gemini': 'gemini',
  'switch-notebooklm': 'notebooklm',
  'switch-flow': 'flow',
  'switch-flowmusic': 'flowmusic',
  'switch-colab': 'colab'
};

// 串行化本地存储写操作，避免多标签同时上报额度/用量发生覆盖竞态
let storageOpQueue: Promise<void> = Promise.resolve();
function enqueueStorageOp(task: () => Promise<void>): Promise<void> {
  const next = storageOpQueue.then(task, task);
  storageOpQueue = next.catch(() => {});
  return next;
}

function classifyNativeSyncError(errorMessage: string): QuotaSyncStatus['state'] {
  const lower = errorMessage.toLowerCase();
  if (
    lower.includes('not found') ||
    lower.includes('specified native messaging host') ||
    lower.includes('forbidden') ||
    lower.includes('access to the specified')
  ) {
    return 'unbound';
  }
  return 'failed';
}

let snapshotSyncTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleNativeSnapshotSync() {
  if (snapshotSyncTimer) clearTimeout(snapshotSyncTimer);
  snapshotSyncTimer = setTimeout(async () => {
    try {
      const { quotas = {}, usage = {} } = await chrome.storage.local.get(['quotas', 'usage']);
      chrome.runtime.sendNativeMessage(
        NATIVE_HOST_NAME,
        {
          action: 'SYNC_QUOTA_SNAPSHOT',
          payload: { quotas, usage }
        },
        (
          resp:
            | NativeActionResult<{ profileId?: string; updatedAt?: number; code?: string }>
            | undefined
        ) => {
          const lastErr = chrome.runtime.lastError;
          const now = Date.now();
          void enqueueStorageOp(async () => {
            const stored = await chrome.storage.local.get('quotaSyncStatus');
            const prev = stored.quotaSyncStatus as QuotaSyncStatus | undefined;
            const prevSuccess = prev?.lastSuccessAt;

            let nextStatus: QuotaSyncStatus;
            if (lastErr) {
              const msg = lastErr.message || '原生通道通信失败';
              nextStatus = {
                state: classifyNativeSyncError(msg),
                lastAttemptAt: now,
                lastSuccessAt: prevSuccess,
                profileId: prev?.profileId,
                message: msg
              };
            } else if (resp?.ok) {
              nextStatus = {
                state: 'synced',
                lastAttemptAt: now,
                lastSuccessAt: now,
                profileId: resp.data?.profileId ?? prev?.profileId,
                message: resp.message
              };
            } else if (resp?.data?.code === 'UNKNOWN_PROFILE') {
              nextStatus = {
                state: 'unidentified',
                lastAttemptAt: now,
                lastSuccessAt: prevSuccess,
                profileId: prev?.profileId,
                message: resp.message
              };
            } else {
              nextStatus = {
                state: 'failed',
                lastAttemptAt: now,
                lastSuccessAt: prevSuccess,
                profileId: prev?.profileId,
                message: resp?.message || '同步工作区快照失败'
              };
            }
            await chrome.storage.local.set({ quotaSyncStatus: nextStatus });
          });
        }
      );
    } catch (err) {
      const now = Date.now();
      const msg = err instanceof Error ? err.message : String(err);
      void enqueueStorageOp(async () => {
        const stored = await chrome.storage.local.get('quotaSyncStatus');
        const prev = stored.quotaSyncStatus as QuotaSyncStatus | undefined;
        await chrome.storage.local.set({
          quotaSyncStatus: {
            state: classifyNativeSyncError(msg),
            lastAttemptAt: now,
            lastSuccessAt: prev?.lastSuccessAt,
            profileId: prev?.profileId,
            message: msg
          } satisfies QuotaSyncStatus
        });
      });
    }
  }, 1500);
}

async function getTools(includeDisabled = false): Promise<ToolConfig[]> {
  const { remoteRules, customToolsState } = await chrome.storage.local.get([
    'remoteRules',
    'customToolsState'
  ]);
  const all = applyCustomTools(
    mergeToolConfigs(remoteRules as RemoteRulesConfig | undefined),
    customToolsState as CustomToolsState | undefined
  );
  return includeDisabled ? all : all.filter((t) => t.enabled !== false);
}

async function syncRemoteRules(overrideUrl?: string): Promise<ActionResult> {
  return syncRemoteRulesWithDeps(
    {
      storage: {
        get: (keys) => chrome.storage.local.get(keys),
        set: (items) => chrome.storage.local.set(items),
        remove: (keys) => chrome.storage.local.remove(keys)
      }
    },
    overrideUrl
  );
}

async function findExistingToolTab(target: ToolConfig): Promise<chrome.tabs.Tab | undefined> {
  const [currentTabs, allTabs] = await Promise.all([
    chrome.tabs.query({ currentWindow: true }),
    chrome.tabs.query({})
  ]);
  return pickBestToolTab(target, currentTabs, allTabs);
}

async function openAllEnabledTools(): Promise<ActionResult> {
  const tools = await getTools(false);
  const [currentTabs, allTabs] = await Promise.all([
    chrome.tabs.query({ currentWindow: true }),
    chrome.tabs.query({})
  ]);
  let openedCount = 0;
  let firstTabId: number | undefined;

  for (const tool of tools) {
    const existing =
      currentTabs.find((t) => Boolean(matchToolByUrl([tool], t.url))) ??
      allTabs.find((t) => Boolean(matchToolByUrl([tool], t.url)));
    if (existing?.id) {
      if (!firstTabId) firstTabId = existing.id;
    } else {
      const created = await chrome.tabs.create({
        url: tool.defaultUrl,
        active: openedCount === 0 && !firstTabId
      });
      if (!firstTabId && created.id) firstTabId = created.id;
      openedCount += 1;
    }
  }

  if (firstTabId) {
    await chrome.tabs.update(firstTabId, { active: true }).catch(() => {});
  }
  return {
    ok: true,
    message: openedCount > 0 ? `已补开 ${openedCount} 个工具标签页` : '所有启用工具均已打开'
  };
}

let badgeTimer: ReturnType<typeof setTimeout> | undefined;
function flashActionBadge(text: string, color: string) {
  if (badgeTimer) clearTimeout(badgeTimer);
  chrome.action.setBadgeBackgroundColor({ color }).catch(() => {});
  chrome.action.setBadgeText({ text }).catch(() => {});
  badgeTimer = setTimeout(() => {
    chrome.action.setBadgeText({ text: '' }).catch(() => {});
    badgeTimer = undefined;
  }, 4000);
  chrome.alarms?.create?.('clear-action-badge', { delayInMinutes: 0.1 });
}

async function openOrFocusToolWithInfo(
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

async function openOrFocusTool(target: ToolConfig): Promise<chrome.tabs.Tab> {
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

async function reinstateOpenToolTabs(): Promise<void> {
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
async function sendTabMessageWithHeal<T = ActionResult>(
  tabId: number,
  msg: ExtensionMessage,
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

async function dispatchPromptToTool(
  targetToolId: ToolId,
  text: string,
  autoSubmit = false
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

let contextMenuQueue: Promise<void> = Promise.resolve();
function setupContextMenu(): Promise<void> {
  const next = contextMenuQueue.then(
    async () => {
      await new Promise<void>((resolve) => {
        chrome.contextMenus.removeAll(() => {
          void chrome.runtime.lastError;
          resolve();
        });
      });

      const createItem = (opts: chrome.contextMenus.CreateProperties) => {
        chrome.contextMenus.create(opts, () => {
          void chrome.runtime.lastError;
        });
      };

      createItem({
        id: CONTEXT_MENU_ROOT_ID,
        title: 'Google AI 工作台',
        contexts: ['selection']
      });
      createItem({
        id: CONTEXT_MENU_TO_DRAFT,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: '📥 放入中转站',
        contexts: ['selection']
      });
      createItem({
        id: CONTEXT_MENU_TO_STORYBOARD,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: '🎬 拆分为分镜队列',
        contexts: ['selection']
      });
      createItem({
        id: CONTEXT_MENU_ARCHIVE_NOW,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: '💾 归档到当前项目',
        contexts: ['selection']
      });
      createItem({
        id: CONTEXT_MENU_SEP_1,
        parentId: CONTEXT_MENU_ROOT_ID,
        type: 'separator',
        contexts: ['selection']
      });

      const tools = await getTools(false);
      for (const tool of tools) {
        if (tool.supportsPromptDispatch === false) continue;
        createItem({
          id: `${CONTEXT_MENU_SEND_PREFIX}${tool.id}`,
          parentId: CONTEXT_MENU_ROOT_ID,
          title: `↗ 直接发给 ${tool.name}`,
          contexts: ['selection']
        });
      }
    },
    () => {}
  );
  contextMenuQueue = next.catch(() => {});
  return next;
}

interface PendingDownloadRecord {
  project: string;
  toolId: string;
  at: number;
}

const PENDING_DOWNLOAD_STORAGE_KEY = 'pendingMediaDownloads';
const PENDING_DOWNLOAD_TTL_MS = 2 * 60 * 60 * 1000;
const pendingMediaDownloads = new Map<number, PendingDownloadRecord>();
let pendingDlQueue: Promise<void> = Promise.resolve();

function enqueuePendingDlOp(task: () => Promise<void>): Promise<void> {
  const next = pendingDlQueue.then(task, task);
  pendingDlQueue = next.catch(() => {});
  return next;
}

function prunePendingDownloadsMap(
  raw: Record<string, PendingDownloadRecord> | undefined,
  now = Date.now()
): Record<string, PendingDownloadRecord> {
  const entries = Object.entries(raw ?? {})
    .filter(([, rec]) => rec && typeof rec.at === 'number' && now - rec.at < PENDING_DOWNLOAD_TTL_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, 100);
  return Object.fromEntries(entries);
}

async function savePendingDownload(
  downloadId: number,
  info: { project: string; toolId: string }
): Promise<void> {
  const record: PendingDownloadRecord = { ...info, at: Date.now() };
  pendingMediaDownloads.set(downloadId, record);
  await enqueuePendingDlOp(async () => {
    try {
      const res = await chrome.storage.session?.get(PENDING_DOWNLOAD_STORAGE_KEY);
      const map = prunePendingDownloadsMap(
        res?.[PENDING_DOWNLOAD_STORAGE_KEY] as Record<string, PendingDownloadRecord> | undefined
      );
      map[String(downloadId)] = record;
      await chrome.storage.session?.set({
        [PENDING_DOWNLOAD_STORAGE_KEY]: prunePendingDownloadsMap(map)
      });
    } catch {
      // 忽略旧环境不支持 session storage 的情况
    }
  });
}

async function takePendingDownload(downloadId: number): Promise<PendingDownloadRecord | undefined> {
  const fromMem = pendingMediaDownloads.get(downloadId);
  pendingMediaDownloads.delete(downloadId);
  let fromSession: PendingDownloadRecord | undefined;
  await enqueuePendingDlOp(async () => {
    try {
      const res = await chrome.storage.session?.get(PENDING_DOWNLOAD_STORAGE_KEY);
      const map = prunePendingDownloadsMap(
        res?.[PENDING_DOWNLOAD_STORAGE_KEY] as Record<string, PendingDownloadRecord> | undefined
      );
      fromSession = map[String(downloadId)];
      delete map[String(downloadId)];
      await chrome.storage.session?.set({ [PENDING_DOWNLOAD_STORAGE_KEY]: map });
    } catch {
      // 忽略异常
    }
  });
  return fromMem ?? fromSession;
}

function forwardNativeMessage(payload: Record<string, unknown>, sendResponse: (r: unknown) => void) {
  try {
    chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, payload, (response) => {
      if (chrome.runtime.lastError) {
        sendResponse({
          ok: false,
          message: `原生通道未绑定：${chrome.runtime.lastError.message}`
        });
      } else {
        sendResponse(response ?? { ok: false, message: '原生宿主返回空响应' });
      }
    });
  } catch (err) {
    sendResponse({
      ok: false,
      message: `调用原生通道异常：${String(err)}`
    });
  }
}

export default defineBackground(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  void setupContextMenu();
  chrome.runtime.onInstalled.addListener(() => {
    void setupContextMenu();
    void reinstateOpenToolTabs();
  });
  chrome.runtime.onStartup?.addListener?.(() => {
    void reinstateOpenToolTabs();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.remoteRules || changes.customToolsState) {
      void setupContextMenu();
    }
  });

  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    const selected = info.selectionText?.trim();
    if (!selected) return;
    const menuId = String(info.menuItemId);

    if (menuId === CONTEXT_MENU_TO_DRAFT) {
      await chrome.storage.local.set({
        draftPrompt: selected,
        draftUpdatedAt: Date.now(),
        pendingSidepanelTab: 'workspace'
      });
      if (tab?.windowId !== undefined) {
        chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      }
      flashActionBadge('✓', '#4285f4');
      return;
    }

    if (menuId === CONTEXT_MENU_TO_STORYBOARD) {
      const parts = splitStoryboardPrompts(selected);
      const chunks = parts.length > 0 ? parts : [selected];
      const items: StoryboardItem[] = chunks.map((text, idx) => ({
        id: `sb-${Date.now()}-${idx}`,
        text,
        done: false
      }));
      const { currentProject, storyboardByProject } = await chrome.storage.local.get([
        'currentProject',
        'storyboardByProject'
      ]);
      const proj =
        typeof currentProject === 'string' && currentProject.trim()
          ? currentProject.trim()
          : '默认项目';
      const prevMap =
        (storyboardByProject as Record<string, StoryboardItem[]> | undefined) ?? {};
      await chrome.storage.local.set({
        draftPrompt: selected,
        draftUpdatedAt: Date.now(),
        storyboardItems: items,
        storyboardByProject: { ...prevMap, [proj]: items },
        pendingSidepanelTab: 'storyboard'
      });
      if (tab?.windowId !== undefined) {
        chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      }
      flashActionBadge(`${items.length}`, '#4285f4');
      return;
    }

    if (menuId === CONTEXT_MENU_ARCHIVE_NOW) {
      const { currentProject } = await chrome.storage.local.get('currentProject');
      const projectName =
        typeof currentProject === 'string' && currentProject.trim()
          ? currentProject.trim()
          : '默认项目';
      const filename = buildDefaultArchiveFilename(selected, null);
      chrome.runtime.sendNativeMessage(
        NATIVE_HOST_NAME,
        {
          action: 'ARCHIVE_TEXT',
          payload: { project: projectName, filename, content: selected }
        },
        (resp: NativeActionResult | undefined) => {
          const ok = !chrome.runtime.lastError && Boolean(resp?.ok);
          const msg = chrome.runtime.lastError
            ? `归档失败：${chrome.runtime.lastError.message}`
            : resp?.message || (ok ? `已归档至「${projectName}」` : '归档失败');
          flashActionBadge(ok ? '✓' : '!', ok ? '#34a853' : '#ea4335');
          chrome.storage.local.set({
            lastBackgroundToast: { message: msg, isError: !ok, at: Date.now() },
            ...(ok ? { archivesUpdatedAt: Date.now() } : {})
          });
        }
      );
      return;
    }

    if (menuId.startsWith(CONTEXT_MENU_SEND_PREFIX)) {
      const targetToolId = menuId.slice(CONTEXT_MENU_SEND_PREFIX.length) as ToolId;
      const res = await dispatchPromptToTool(targetToolId, selected, false);
      flashActionBadge(res.ok ? '✓' : '!', res.ok ? '#34a853' : '#ea4335');
      if (!res.ok) {
        await chrome.storage.local.set({
          draftPrompt: selected,
          draftUpdatedAt: Date.now(),
          lastBackgroundToast: { message: res.message, isError: true, at: Date.now() }
        });
      }
    }
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'open-all-tools') {
      await openAllEnabledTools();
      return;
    }
    const toolId = COMMAND_TO_TOOL[command];
    if (!toolId) return;
    const tools = await getTools(true);
    const target = tools.find((t) => t.id === toolId);
    if (target) {
      await openOrFocusTool(target);
    }
  });

  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    const syncMatched = detectMediaDownloadSync(item);
    const needTabCheck = !syncMatched && mayBeFlowSignedDownload(item);
    if (!syncMatched && !needTabCheck) return false;

    (async () => {
      try {
        let toolId = syncMatched;
        if (!toolId && needTabCheck) {
          const [[activeTab], allTabs] = await Promise.all([
            chrome.tabs.query({ active: true, lastFocusedWindow: true }),
            chrome.tabs.query({})
          ]);
          toolId = inferMediaToolFromTabs(item, activeTab, allTabs);
        }
        if (!toolId) {
          suggest();
          return;
        }

        const { currentProject, autoOrganizeDownloads } = await chrome.storage.local.get([
          'currentProject',
          'autoOrganizeDownloads'
        ]);
        if (autoOrganizeDownloads === false) {
          suggest();
          return;
        }
        const projectName =
          typeof currentProject === 'string' && currentProject.trim()
            ? currentProject.trim()
            : '默认项目';
        await savePendingDownload(item.id, { project: projectName, toolId });
        suggest({
          filename: buildDownloadSubpath(projectName, toolId, item.filename),
          conflictAction: 'uniquify'
        });
      } catch {
        suggest();
      }
    })();

    return true;
  });

  chrome.downloads.onChanged.addListener((delta) => {
    if (delta.state?.current === 'interrupted') {
      void takePendingDownload(delta.id);
      return;
    }
    if (delta.state?.current !== 'complete') return;

    (async () => {
      try {
        const tracked = await takePendingDownload(delta.id);
        const [item] = await chrome.downloads.search({ id: delta.id });
        if (!item?.filename) return;
        const fromPath = extractProjectFromDownloadPath(item.filename);
        if (!tracked && !fromPath) return;

        const project = tracked?.project || fromPath || '默认项目';
        const fallbackFilename = item.filename.replace(/\\/g, '/').split('/').pop() || 'media';
        chrome.runtime.sendNativeMessage(
          NATIVE_HOST_NAME,
          {
            action: 'SYNC_MEDIA_FILE',
            payload: { sourcePath: item.filename, project }
          },
          (resp: NativeActionResult<{ filename?: string }> | undefined) => {
            const err = chrome.runtime.lastError;
            const ok = !err && Boolean(resp?.ok);
            const filename = resp?.data?.filename || fallbackFilename;
            const message = err
              ? `归集失败（${err.message}）`
              : resp?.message || (ok ? `已归集 ${filename}` : '素材归集失败');
            const event: MediaSyncEvent = {
              ok,
              project,
              filename,
              message,
              at: Date.now()
            };
            flashActionBadge(ok ? '✓' : '!', ok ? '#34a853' : '#ea4335');
            chrome.storage.local.set({
              mediaUpdatedAt: Date.now(),
              lastMediaSync: event
            });
          }
        );
      } catch {
        // 忽略后台下载查询或原生通道未绑定时的错误
      }
    })();
  });

  syncRemoteRules();
  chrome.alarms.create('sync-rules', { periodInMinutes: 360 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'sync-rules') {
      void syncRemoteRules();
    } else if (alarm.name === 'clear-action-badge') {
      chrome.action.setBadgeText({ text: '' }).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener((msg: ExtensionMessage, _sender, sendResponse) => {
    if (msg.type === 'SWITCH_TOOL') {
      getTools(true).then((tools) => {
        const target = tools.find((t) => t.id === msg.payload.toolId);
        if (target) openOrFocusTool(target);
      });
      return false;
    }

    if (msg.type === 'OPEN_ALL_TOOLS') {
      openAllEnabledTools().then(sendResponse);
      return true;
    }

    if (msg.type === 'OPEN_CHROME_URL') {
      if (!ALLOWED_CHROME_URLS.has(msg.payload.url)) {
        sendResponse({ ok: false, message: '不支持打开该内部地址' } satisfies ActionResult);
        return false;
      }
      chrome.tabs
        .create({ url: msg.payload.url, active: true })
        .then(() => sendResponse({ ok: true, message: '已打开浏览器设置页' } satisfies ActionResult))
        .catch((err) =>
          sendResponse({ ok: false, message: `打开失败: ${String(err)}` } satisfies ActionResult)
        );
      return true;
    }

    if (msg.type === 'UPDATE_QUOTA') {
      enqueueStorageOp(async () => {
        const res = await chrome.storage.local.get(['quotas', 'creditHistory']);
        const quotas = (res.quotas as Record<string, QuotaState> | undefined) ?? {};
        const prev = quotas[msg.payload.toolId];
        const next = msg.payload.state;
        quotas[msg.payload.toolId] = next;

        const updates: Record<string, unknown> = { quotas };

        if (
          prev?.numericValue !== undefined &&
          next.numericValue !== undefined &&
          prev.numericValue !== next.numericValue
        ) {
          const history = (res.creditHistory as CreditHistoryEntry[] | undefined) ?? [];
          const entry: CreditHistoryEntry = {
            timestamp: Date.now(),
            toolId: msg.payload.toolId,
            before: prev.numericValue,
            after: next.numericValue,
            delta: next.numericValue - prev.numericValue
          };
          updates.creditHistory = [entry, ...history].slice(0, 30);
        }

        await chrome.storage.local.set(updates);
        scheduleNativeSnapshotSync();
      });
      return false;
    }

    if (msg.type === 'INCREMENT_USAGE') {
      enqueueStorageOp(async () => {
        const res = await chrome.storage.local.get('usage');
        const usage = (res.usage as Record<string, UsageStats> | undefined) ?? {};
        usage[msg.payload.toolId] = recordDailyUsage(usage[msg.payload.toolId]);
        await chrome.storage.local.set({ usage });
        scheduleNativeSnapshotSync();
      });
      return false;
    }

    if (msg.type === 'REFRESH_QUOTA') {
      (async () => {
        const tools = await getTools(true);
        const target = tools.find((t) => t.id === msg.payload.toolId);
        if (!target) {
          sendResponse({ ok: false, message: '未找到目标工具配置' });
          return;
        }
        const tab = await findExistingToolTab(target);
        if (!tab?.id) {
          sendResponse({ ok: false, message: `请先打开 ${target.name} 页面后再刷新` });
          return;
        }
        const resp = await sendTabMessageWithHeal<ActionResult>(
          tab.id,
          { type: 'SCRAPE_QUOTA_NOW' },
          3,
          300
        );
        sendResponse(
          resp
            ? resp.ok
              ? { ok: true, message: `${target.name} 状态已同步：${resp.message}` }
              : resp
            : { ok: false, message: '页面暂未响应，请确认页面已加载完成' }
        );
      })();
      return true;
    }

    if (msg.type === 'REFRESH_ALL_QUOTAS') {
      (async () => {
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
          sendResponse({
            ok: false,
            message: '当前没有已打开的积分工具页面（请先打开 Flow / Flow Music）'
          } satisfies ActionResult);
          return;
        }
        sendResponse({
          ok: synced > 0,
          message:
            synced > 0
              ? `已同步 ${synced}/${openMatched} 个已打开工具的实时额度`
              : '已打开的工具页面暂未响应，请确认页面加载完成'
        } satisfies ActionResult);
      })();
      return true;
    }

    if (msg.type === 'DIAGNOSE_ACTIVE_TAB') {
      (async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const manifest = chrome.runtime.getManifest();
        const extensionVersion = manifest.version_name || manifest.version || '未知';
        const url = tab?.url || '';
        const title = tab?.title || '';
        const tools = await getTools(true);
        const matched = matchToolByUrl(tools, url);

        if (!tab?.id || !url) {
          const emptyReport: PageCompatibilityReport = {
            url: '',
            title: '',
            extensionVersion,
            matchedToolId: null,
            matchedToolName: null,
            contentScriptAlive: false,
            promptInputSelector: '',
            bestInputSummary: null,
            submitButtonSummary: null,
            quotaSummary: null,
            diagnosis: '未检测到当前激活的浏览器标签页',
            candidates: [],
            checkedAt: Date.now()
          };
          sendResponse({ ok: false, message: emptyReport.diagnosis, data: emptyReport });
          return;
        }

        const isRestricted =
          !url.startsWith('https://') || url.startsWith('https://accounts.google.com');
        if (isRestricted) {
          const restrictedReport: PageCompatibilityReport = {
            url,
            title,
            extensionVersion,
            matchedToolId: matched?.id ?? null,
            matchedToolName: matched?.name ?? null,
            contentScriptAlive: false,
            promptInputSelector: matched?.promptInputSelector || '',
            bestInputSummary: null,
            submitButtonSummary: null,
            quotaSummary: null,
            diagnosis: url.startsWith('https://accounts.google.com')
              ? '当前停留在 Google 登录页，请先完成账号登录后再检测'
              : '当前页面为浏览器内部页或非 HTTPS 工具页，无法注入内容脚本',
            candidates: [],
            checkedAt: Date.now()
          };
          sendResponse({
            ok: false,
            message: restrictedReport.diagnosis,
            data: restrictedReport
          });
          return;
        }

        const resp = await sendTabMessageWithHeal<NativeActionResult<PageCompatibilityReport>>(
          tab.id,
          { type: 'INSPECT_PAGE_COMPAT' },
          4,
          300
        );
        if (resp?.ok && resp.data) {
          sendResponse(resp);
          return;
        }

        const deadReport: PageCompatibilityReport = {
          url,
          title,
          extensionVersion,
          matchedToolId: matched?.id ?? null,
          matchedToolName: matched?.name ?? null,
          contentScriptAlive: false,
          promptInputSelector: matched?.promptInputSelector || '',
          bestInputSummary: null,
          submitButtonSummary: null,
          quotaSummary: null,
          diagnosis:
            resp?.message ||
            '当前标签页内容脚本未响应，建议先点击上方「重载扩展」或按 ⌘+R 刷新网页后重试',
          candidates: [],
          checkedAt: Date.now()
        };
        sendResponse({ ok: false, message: deadReport.diagnosis, data: deadReport });
      })();
      return true;
    }

    if (msg.type === 'GRAB_LATEST_RESPONSE' || msg.type === 'GRAB_PAGE_SELECTION') {
      (async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          sendResponse({ ok: false, message: '未找到当前激活标签页' });
          return;
        }
        const extractType =
          msg.type === 'GRAB_LATEST_RESPONSE' ? 'EXTRACT_LATEST_RESPONSE' : 'EXTRACT_SELECTION';
        const resp = await sendTabMessageWithHeal<ActionResult>(
          tab.id,
          { type: extractType },
          3,
          300
        );
        if (!resp?.ok || !resp.message) {
          sendResponse({
            ok: false,
            message: resp?.message || '当前页面暂不支持提取或内容为空'
          });
          return;
        }
        await chrome.storage.local.set({
          draftPrompt: resp.message,
          draftUpdatedAt: Date.now()
        });
        sendResponse({ ok: true, message: resp.message });
      })();
      return true;
    }

    if (msg.type === 'SYNC_RULES_NOW') {
      syncRemoteRules(msg.payload?.url).then(sendResponse);
      return true;
    }

    if (msg.type === 'DISPATCH_PROMPT') {
      dispatchPromptToTool(
        msg.payload.targetToolId,
        msg.payload.text,
        Boolean(msg.payload.autoSubmit)
      ).then(sendResponse);
      return true;
    }

    if (msg.type === 'NATIVE_ARCHIVE') {
      forwardNativeMessage({ action: 'ARCHIVE_TEXT', payload: msg.payload }, sendResponse);
      return true;
    }

    if (msg.type === 'NATIVE_LIST_ARCHIVES') {
      forwardNativeMessage(
        { action: 'LIST_ARCHIVES', payload: msg.payload ?? {} },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_READ_ARCHIVE') {
      forwardNativeMessage({ action: 'READ_ARCHIVE', payload: msg.payload }, sendResponse);
      return true;
    }

    if (msg.type === 'NATIVE_DELETE_ARCHIVE') {
      forwardNativeMessage({ action: 'DELETE_ARCHIVE', payload: msg.payload }, sendResponse);
      return true;
    }

    if (msg.type === 'NATIVE_OPEN_ARCHIVE_DIR') {
      forwardNativeMessage(
        { action: 'OPEN_ARCHIVE_DIR', payload: msg.payload ?? {} },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_GET_STORAGE_STATUS') {
      forwardNativeMessage({ action: 'GET_STORAGE_STATUS', payload: {} }, sendResponse);
      return true;
    }

    if (msg.type === 'NATIVE_SET_STORAGE_SETTINGS') {
      forwardNativeMessage(
        { action: 'SET_STORAGE_SETTINGS', payload: msg.payload },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_LIST_PROJECT_MEDIA') {
      forwardNativeMessage(
        { action: 'LIST_PROJECT_MEDIA', payload: msg.payload },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_COMPOSE_VIDEO') {
      forwardNativeMessage(
        { action: 'COMPOSE_PROJECT_VIDEO', payload: msg.payload },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_OPEN_ARCHIVE_FILE') {
      forwardNativeMessage({ action: 'OPEN_ARCHIVE_FILE', payload: msg.payload }, sendResponse);
      return true;
    }

    if (msg.type === 'NATIVE_REVEAL_ARCHIVE_FILE') {
      forwardNativeMessage(
        { action: 'REVEAL_ARCHIVE_FILE', payload: msg.payload },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_DELETE_MEDIA') {
      forwardNativeMessage({ action: 'DELETE_MEDIA_FILE', payload: msg.payload }, sendResponse);
      return true;
    }

    if (msg.type === 'NATIVE_SCAN_RECENT_DOWNLOADS') {
      forwardNativeMessage(
        { action: 'SCAN_RECENT_DOWNLOADS', payload: msg.payload ?? {} },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_IMPORT_DOWNLOAD') {
      forwardNativeMessage(
        { action: 'IMPORT_DOWNLOAD_FILE', payload: msg.payload },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_EXPORT_COLAB_NOTEBOOK') {
      forwardNativeMessage(
        { action: 'EXPORT_COLAB_NOTEBOOK', payload: msg.payload ?? {} },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'NATIVE_COMPOSE_IMAGE_VIDEO') {
      forwardNativeMessage(
        { action: 'COMPOSE_IMAGE_VIDEO', payload: msg.payload },
        sendResponse
      );
      return true;
    }

    if (msg.type === 'OPEN_TOOL_URL') {
      (async () => {
        const rawUrl = msg.payload?.url?.trim() || '';
        let parsed: URL;
        try {
          parsed = new URL(rawUrl);
        } catch {
          sendResponse({ ok: false, message: '无效的工具地址' } satisfies ActionResult);
          return;
        }
        if (parsed.protocol !== 'https:') {
          sendResponse({ ok: false, message: '仅支持打开 HTTPS 工具地址' } satisfies ActionResult);
          return;
        }
        const tools = await getTools(false);
        const matched = matchToolByUrl(tools, parsed.href);
        if (!matched && !parsed.href.startsWith('https://aistudio.google.com/')) {
          sendResponse({ ok: false, message: '该网址不在已配置工具白名单中' } satisfies ActionResult);
          return;
        }
        const tabs = await chrome.tabs.query({});
        const existing = tabs.find(
          (t) => t.id !== undefined && t.url?.startsWith(parsed.href)
        );
        if (existing?.id) {
          if (existing.windowId !== undefined) {
            await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
          }
          await chrome.tabs.update(existing.id, { active: true });
        } else {
          await chrome.tabs.create({ url: parsed.href, active: true });
        }
        sendResponse({ ok: true, message: '已打开目标页面' } satisfies ActionResult);
      })();
      return true;
    }

    return false;
  });
});
