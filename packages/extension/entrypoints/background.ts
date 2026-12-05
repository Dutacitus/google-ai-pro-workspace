import {
  ActionResult,
  applyCustomTools,
  CustomToolsState,
  matchToolByUrl,
  mergeToolConfigs,
  RemoteRulesConfig,
  ToolConfig,
  ToolId
} from '@workspace/shared';
import { syncRemoteRulesWithDeps } from '../adapters/remote-rules-sync';
import { registerContextMenuClickHandler, setupContextMenu } from '../background/context-menus';
import { registerDownloadListeners } from '../background/download-tracker';
import { createRuntimeMessageListener } from '../background/message-router';
import { NATIVE_HOST_NAME } from '../background/native-bridge';
import {
  dispatchPromptToTool,
  maybeInjectCustomToolTab,
  openOrFocusTool,
  reinstateOpenToolTabs
} from '../background/prompt-dispatcher';
import {
  createQuotaSnapshotSyncer,
  QUOTA_SYNC_ALARM_NAME,
  SnapshotSyncResponse
} from '../background/quota-sync';
import { createStoryboardDownloadLinker } from '../background/storyboard-link';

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

  const runCommand = async (command: string) => {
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
  };
  chrome.commands.onCommand.addListener((command) => {
    runCommand(command).catch(() => flashActionBadge('!', '#ea4335'));
  });

  registerDownloadListeners(flashActionBadge, createStoryboardDownloadLinker(enqueueStorageOp));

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

  chrome.runtime.onMessage.addListener(
    createRuntimeMessageListener({
      identity: { id: chrome.runtime.id, baseUrl: chrome.runtime.getURL('') },
      getTools,
      openAllEnabledTools,
      syncRemoteRules,
      enqueueStorageOp,
      scheduleQuotaSync: () => quotaSyncer.scheduleSync()
    })
  );
});
