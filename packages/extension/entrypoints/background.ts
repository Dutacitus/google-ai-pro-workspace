import {
  ActionResult,
  applyCustomTools,
  CreditHistoryEntry,
  CustomToolsState,
  ExtensionMessage,
  matchToolByUrl,
  mergeToolConfigs,
  NativeActionResult,
  PageCompatibilityReport,
  QuotaState,
  recordDailyUsage,
  RemoteRulesConfig,
  ToolConfig,
  ToolId,
  UsageStats
} from '@workspace/shared';
import { syncRemoteRulesWithDeps } from '../adapters/remote-rules-sync';
import { registerContextMenuClickHandler, setupContextMenu } from '../background/context-menus';
import { registerDownloadListeners } from '../background/download-tracker';
import {
  cancelActiveCompose,
  forwardNativeMessage,
  NATIVE_HOST_NAME,
  startStreamingCompose
} from '../background/native-bridge';
import {
  dispatchPromptToTool,
  findExistingToolTab,
  maybeInjectCustomToolTab,
  openOrFocusTool,
  reinstateOpenToolTabs,
  sendTabMessageWithHeal
} from '../background/prompt-dispatcher';
import {
  createQuotaSnapshotSyncer,
  QUOTA_SYNC_ALARM_NAME,
  SnapshotSyncResponse
} from '../background/quota-sync';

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

const quotaSyncer = createQuotaSnapshotSyncer({
  storageLocalGet: (keys) => chrome.storage.local.get(keys),
  storageLocalSet: (items) => chrome.storage.local.set(items),
  storageSessionGet: (keys) => chrome.storage.session?.get(keys),
  storageSessionSet: (items) => chrome.storage.session?.set(items),
  storageSessionRemove: (keys) => chrome.storage.session?.remove(keys),
  createAlarm: (name, info) => chrome.alarms?.create?.(name, info),
  clearAlarm: (name) => {
    void chrome.alarms?.clear?.(name);
  },
  sendNative: (payload, cb) => {
    chrome.runtime.sendNativeMessage(
      NATIVE_HOST_NAME,
      payload,
      (resp: SnapshotSyncResponse | undefined) => {
        cb(resp, chrome.runtime.lastError?.message);
      }
    );
  },
  enqueueStorageOp
});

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

export default defineBackground(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  void setupContextMenu(getTools);
  void quotaSyncer.flushPendingIfNeeded();

  chrome.runtime.onInstalled.addListener(() => {
    void setupContextMenu(getTools);
    void reinstateOpenToolTabs(getTools);
  });
  chrome.runtime.onStartup?.addListener?.(() => {
    void reinstateOpenToolTabs(getTools);
    void quotaSyncer.flushPendingIfNeeded();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.remoteRules || changes.customToolsState) {
      void setupContextMenu(getTools);
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url?.startsWith('https://')) {
      void maybeInjectCustomToolTab(tabId, tab.url, getTools);
    }
  });

  registerContextMenuClickHandler(
    (toolId, text, autoSubmit = false) =>
      dispatchPromptToTool(toolId, text, autoSubmit, getTools, enqueueStorageOp),
    flashActionBadge
  );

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

  registerDownloadListeners(flashActionBadge);

  void syncRemoteRules();
  chrome.alarms.create('sync-rules', { periodInMinutes: 360 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'sync-rules') {
      void syncRemoteRules();
    } else if (alarm.name === 'clear-action-badge') {
      chrome.action.setBadgeText({ text: '' }).catch(() => {});
    } else if (alarm.name === QUOTA_SYNC_ALARM_NAME) {
      void quotaSyncer.flushPendingIfNeeded();
    }
  });

  chrome.runtime.onMessage.addListener((msg: ExtensionMessage, _sender, sendResponse) => {
    if (msg.type === 'SWITCH_TOOL') {
      getTools(true).then((tools) => {
        const target = tools.find((t) => t.id === msg.payload.toolId);
        if (target) void openOrFocusTool(target);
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
        quotaSyncer.scheduleSync();
      });
      return false;
    }

    if (msg.type === 'INCREMENT_USAGE') {
      enqueueStorageOp(async () => {
        const res = await chrome.storage.local.get('usage');
        const usage = (res.usage as Record<string, UsageStats> | undefined) ?? {};
        usage[msg.payload.toolId] = recordDailyUsage(usage[msg.payload.toolId]);
        await chrome.storage.local.set({ usage });
        quotaSyncer.scheduleSync();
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
        Boolean(msg.payload.autoSubmit),
        getTools,
        enqueueStorageOp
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
      if (msg.payload.streamProgress) {
        startStreamingCompose(
          'COMPOSE_PROJECT_VIDEO',
          msg.payload as unknown as Record<string, unknown>,
          sendResponse
        );
      } else {
        forwardNativeMessage(
          { action: 'COMPOSE_PROJECT_VIDEO', payload: msg.payload },
          sendResponse
        );
      }
      return true;
    }

    if (msg.type === 'NATIVE_COMPOSE_IMAGE_VIDEO') {
      if (msg.payload.streamProgress) {
        startStreamingCompose(
          'COMPOSE_IMAGE_VIDEO',
          msg.payload as unknown as Record<string, unknown>,
          sendResponse
        );
      } else {
        forwardNativeMessage(
          { action: 'COMPOSE_IMAGE_VIDEO', payload: msg.payload },
          sendResponse
        );
      }
      return true;
    }

    if (msg.type === 'NATIVE_CANCEL_COMPOSE') {
      sendResponse(cancelActiveCompose());
      return false;
    }

    if (msg.type === 'NATIVE_READ_MEDIA_CHUNK') {
      forwardNativeMessage({ action: 'READ_MEDIA_CHUNK', payload: msg.payload }, sendResponse);
      return true;
    }

    if (msg.type === 'NATIVE_PROCESS_AUDIO') {
      forwardNativeMessage({ action: 'PROCESS_AUDIO', payload: msg.payload }, sendResponse);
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
