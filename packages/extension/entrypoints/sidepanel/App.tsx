import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionResult,
  applyCustomTools,
  ArchiveFileEntry,
  buildDefaultArchiveFilename,
  CreditHistoryEntry,
  CustomToolsState,
  DirectPromptLang,
  ExtensionMessage,
  matchToolByUrl,
  mergeToolConfigs,
  NativeActionResult,
  PageCompatibilityReport,
  QueueTargetTool,
  QuotaState,
  QuotaSyncStatus,
  RecentPromptEntry,
  RemoteRulesConfig,
  sanitizeImportedBackup,
  splitStoryboardPrompts,
  StorageStatus,
  StoryboardItem,
  ThemeMode,
  ToolConfig,
  ToolId,
  UsageStats
} from '@workspace/shared';
import { WorkspaceTab } from './components/WorkspaceTab';
import { useProjectMedia } from './hooks/useProjectMedia';
import { useStoryboard } from './hooks/useStoryboard';
import { useTemplateBriefs } from './hooks/useTemplateBriefs';

const LazyStoryboardTemplatesTab = lazy(() =>
  import('./components/StoryboardTemplatesTab').then((m) => ({
    default: m.StoryboardTemplatesTab
  }))
);
const LazyArchivesTab = lazy(() =>
  import('./components/ArchivesTab').then((m) => ({
    default: m.ArchivesTab
  }))
);
const LazySettingsTab = lazy(() =>
  import('./components/SettingsTab').then((m) => ({
    default: m.SettingsTab
  }))
);

const TAB_SUSPENSE_FALLBACK = (
  <div
    className="sp-card"
    style={{ fontSize: 11, color: 'var(--text-dim)', textAlign: 'center', padding: 16 }}
  >
    正在加载视图...
  </div>
);

type TabKey = 'workspace' | 'storyboard' | 'archives' | 'settings';
type ChromeInternalUrl =
  | 'chrome://extensions/shortcuts'
  | 'chrome://downloads'
  | 'chrome://extensions';

const NEW_PROJECT_SENTINEL = '__NEW__';

interface BackgroundToastPayload {
  message: string;
  isError: boolean;
  at: number;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('workspace');

  const [remoteRules, setRemoteRules] = useState<RemoteRulesConfig | undefined>(undefined);
  const [customToolsState, setCustomToolsState] = useState<CustomToolsState>({});
  const [quotas, setQuotas] = useState<Partial<Record<ToolId, QuotaState>>>({});
  const [quotaSyncStatus, setQuotaSyncStatus] = useState<QuotaSyncStatus | null>(null);
  const [usage, setUsage] = useState<Record<string, UsageStats>>({});
  const [creditHistory, setCreditHistory] = useState<CreditHistoryEntry[]>([]);
  const [recentPrompts, setRecentPrompts] = useState<RecentPromptEntry[]>([]);
  const [lastDispatchedToolId, setLastDispatchedToolId] = useState<ToolId | null>(null);

  const [activeToolId, setActiveToolId] = useState<ToolId | null>(null);
  const [openToolIds, setOpenToolIds] = useState<Set<ToolId>>(() => new Set());

  const [draft, setDraft] = useState('');
  const [archiveTitle, setArchiveTitle] = useState('');
  const [currentProject, setCurrentProject] = useState('默认项目');
  const [showNewProjectBar, setShowNewProjectBar] = useState(false);
  const [newProjectDraft, setNewProjectDraft] = useState('');

  const [archiveProjects, setArchiveProjects] = useState<string[]>([]);
  const [archiveFiles, setArchiveFiles] = useState<ArchiveFileEntry[]>([]);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [previewTarget, setPreviewTarget] = useState<ArchiveFileEntry | null>(null);
  const [previewText, setPreviewText] = useState('');

  const [lowCreditThreshold, setLowCreditThreshold] = useState(200);
  const [autoOrganizeDownloads, setAutoOrganizeDownloads] = useState(true);
  const [autoSubmitOnDispatch, setAutoSubmitOnDispatch] = useState(false);
  const [floatingDockEnabled, setFloatingDockEnabled] = useState(true);
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [directPromptLang, setDirectPromptLang] = useState<DirectPromptLang>('zh');
  const [focusSearchToken, setFocusSearchToken] = useState(0);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [compatReport, setCompatReport] = useState<PageCompatibilityReport | null>(null);

  const extensionVersion = useMemo(() => {
    try {
      const m = chrome.runtime?.getManifest?.();
      return m?.version_name || m?.version || '3.0.0';
    } catch {
      return '3.0.0';
    }
  }, []);

  const [isWorking, setIsWorking] = useState(false);
  const [toast, setToast] = useState('');
  const [toastIsError, setToastIsError] = useState(false);
  const [toastAction, setToastAction] = useState<{ label: string; onClick: () => void } | null>(
    null
  );

  const mountTimeRef = useRef(Date.now());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftDirtyRef = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const projectRef = useRef(currentProject);
  projectRef.current = currentProject;
  const lastClearedRef = useRef<{ draft: string; archiveTitle: string } | null>(null);
  const markStoryboardDoneRef = useRef<(id: string) => void>(() => {});
  const autoSubmitRef = useRef(autoSubmitOnDispatch);
  autoSubmitRef.current = autoSubmitOnDispatch;
  const isWorkingRef = useRef(isWorking);
  isWorkingRef.current = isWorking;

  const allTools = useMemo<ToolConfig[]>(() => {
    return applyCustomTools(mergeToolConfigs(remoteRules), customToolsState);
  }, [remoteRules, customToolsState]);

  const enabledTools = useMemo(
    () => allTools.filter((t) => t.enabled !== false),
    [allTools]
  );

  const knownProjects = useMemo(
    () => Array.from(new Set(['默认项目', currentProject, ...archiveProjects].filter(Boolean))),
    [currentProject, archiveProjects]
  );

  const showToast = useCallback(
    (msg: string, isError = false, action?: { label: string; onClick: () => void }) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast(msg);
      setToastIsError(isError);
      setToastAction(action ?? null);
      toastTimerRef.current = setTimeout(() => {
        setToast('');
        setToastAction(null);
        toastTimerRef.current = null;
      }, action ? 5800 : 3400);
    },
    []
  );

  const flushDraftNow = useCallback(() => {
    if (draftSaveTimerRef.current) {
      clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    if (!draftDirtyRef.current) return;
    draftDirtyRef.current = false;
    try {
      chrome.storage.local.set({ draftPrompt: draftRef.current });
    } catch {
      // 忽略退出期间存储写入失败
    }
  }, []);

  useEffect(() => {
    if (themeMode === 'system') {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = themeMode;
    }
  }, [themeMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveTab('storyboard');
        setFocusSearchToken((prev) => prev + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraftNow();
    };
    window.addEventListener('pagehide', flushDraftNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushDraftNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushDraftNow();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    };
  }, [flushDraftNow]);

  const sendExtMessage = useCallback(
    <T extends ActionResult = ActionResult>(
      msg: ExtensionMessage,
      timeoutMs = 25_000
    ): Promise<T> => {
      return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          resolve({
            ok: false,
            message: '操作响应超时，请稍后重试'
          } as T);
        }, timeoutMs);

        try {
          chrome.runtime.sendMessage(msg, (res: T | undefined) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (chrome.runtime.lastError) {
              resolve({
                ok: false,
                message: chrome.runtime.lastError.message || '扩展通信失败'
              } as T);
            } else {
              resolve(res ?? ({ ok: true, message: '已完成' } as T));
            }
          });
        } catch (err) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve({
              ok: false,
              message: err instanceof Error ? err.message : '扩展通信异常'
            } as T);
          }
        }
      });
    },
    []
  );

  const handleDiagnoseActiveTab = useCallback(async () => {
    if (isWorkingRef.current) return;
    setIsWorking(true);
    const res = await sendExtMessage<NativeActionResult<PageCompatibilityReport>>({
      type: 'DIAGNOSE_ACTIVE_TAB'
    });
    setIsWorking(false);
    if (res.data) {
      setCompatReport(res.data);
    }
    showToast(res.message, !res.ok);
  }, [sendExtMessage, showToast]);

  const dispatchTextTo = useCallback(
    async (
      targetToolId: ToolId,
      text: string,
      opts?: { markStoryboardId?: string; autoSubmit?: boolean }
    ) => {
      if (!text.trim() || isWorkingRef.current) return;
      const effectiveAutoSubmit = opts?.autoSubmit ?? autoSubmitRef.current;
      setIsWorking(true);
      showToast(effectiveAutoSubmit ? '正在跳转、填充并自动提交...' : '正在跳转并自动填充...');
      const res = await sendExtMessage({
        type: 'DISPATCH_PROMPT',
        payload: { targetToolId, text, autoSubmit: effectiveAutoSubmit }
      });
      setIsWorking(false);

      if (!res.ok) {
        let copied = false;
        try {
          await navigator.clipboard.writeText(text);
          copied = true;
        } catch {
          // 忽略剪贴板权限受限情况
        }
        const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
        const msg = copied
          ? `${res.message}（已自动复制，直接按 ${isMac ? '⌘+V' : 'Ctrl+V'} 粘贴）`
          : res.message;
        const canDiagnose =
          res.code === 'NO_INPUT_ON_PAGE' ||
          res.code === 'LOGIN_REQUIRED' ||
          res.code === 'TAB_NOT_READY';
        showToast(
          msg,
          true,
          canDiagnose
            ? {
                label: '页面诊断',
                onClick: () => {
                  setActiveTab('settings');
                  void handleDiagnoseActiveTab();
                }
              }
            : undefined
        );
        return;
      }

      showToast(res.message, false);

      if (opts?.markStoryboardId) {
        markStoryboardDoneRef.current(opts.markStoryboardId);
      }
    },
    [handleDiagnoseActiveTab, sendExtMessage, showToast]
  );

  const switchTool = useCallback((toolId: ToolId) => {
    chrome.runtime.sendMessage({
      type: 'SWITCH_TOOL',
      payload: { toolId }
    } satisfies ExtensionMessage);
  }, []);

  const refreshArchivesQuietly = useCallback(async () => {
    const res = await sendExtMessage<
      NativeActionResult<{ projects: string[]; files: ArchiveFileEntry[] }>
    >({
      type: 'NATIVE_LIST_ARCHIVES',
      payload: {}
    });
    if (res.ok && res.data) {
      setArchiveProjects(res.data.projects ?? []);
      setArchiveFiles(res.data.files ?? []);
    }
    return res;
  }, [sendExtMessage]);

  const refreshStorageStatus = useCallback(async () => {
    const res = await sendExtMessage<NativeActionResult<StorageStatus>>({
      type: 'NATIVE_GET_STORAGE_STATUS'
    });
    if (res.ok && res.data) {
      setStorageStatus(res.data);
    }
    return res;
  }, [sendExtMessage]);

  const templateHook = useTemplateBriefs({
    currentProject,
    currentProjectRef: projectRef,
    directPromptLang,
    setDraft,
    setActiveTab,
    dispatchTextTo,
    showToast
  });

  const storyboardHook = useStoryboard({
    currentProjectRef: projectRef,
    templateBriefRef: templateHook.templateBriefRef,
    draft,
    setDraft,
    setActiveTab,
    dispatchTextTo,
    showToast
  });
  markStoryboardDoneRef.current = storyboardHook.markStoryboardDone;

  const mediaHook = useProjectMedia({
    currentProject,
    currentProjectRef: projectRef,
    mountTimeRef,
    sendExtMessage,
    refreshArchivesQuietly,
    setIsWorking,
    setActiveTab,
    switchTool,
    showToast
  });

  const hydrateTemplatesRef = useRef(templateHook.hydrateTemplatesAndBriefs);
  hydrateTemplatesRef.current = templateHook.hydrateTemplatesAndBriefs;
  const hydrateStoryboardRef = useRef(storyboardHook.hydrateStoryboard);
  hydrateStoryboardRef.current = storyboardHook.hydrateStoryboard;
  const hydrateHiddenMediaRef = useRef(mediaHook.hydrateHiddenMedia);
  hydrateHiddenMediaRef.current = mediaHook.hydrateHiddenMedia;

  useEffect(() => {
    chrome.storage.local.get(
      [
        'quotas',
        'quotaSyncStatus',
        'usage',
        'creditHistory',
        'recentPrompts',
        'lastDispatchedToolId',
        'remoteRules',
        'customToolsState',
        'draftPrompt',
        'currentProject',
        'storyboardItems',
        'storyboardByProject',
        'queueTargetByProject',
        'hiddenMediaByProject',
        'promptTemplates',
        'templateTopic',
        'templateStyle',
        'templateBriefExtras',
        'briefByProject',
        'briefPresets',
        'pinnedTemplateIds',
        'lowCreditThreshold',
        'autoOrganizeDownloads',
        'autoSubmitOnDispatch',
        'floatingDockEnabled',
        'themeMode',
        'directPromptLang',
        'remoteRulesUrl',
        'pendingSidepanelTab'
      ],
      (res) => {
        if (res.quotas) setQuotas(res.quotas as Partial<Record<ToolId, QuotaState>>);
        if (res.quotaSyncStatus) setQuotaSyncStatus(res.quotaSyncStatus as QuotaSyncStatus);
        if (res.usage) setUsage(res.usage as Record<string, UsageStats>);
        if (Array.isArray(res.creditHistory)) {
          setCreditHistory(res.creditHistory as CreditHistoryEntry[]);
        }
        if (Array.isArray(res.recentPrompts)) {
          setRecentPrompts(res.recentPrompts as RecentPromptEntry[]);
        }
        if (typeof res.lastDispatchedToolId === 'string') {
          setLastDispatchedToolId(res.lastDispatchedToolId as ToolId);
        }
        if (res.remoteRules) setRemoteRules(res.remoteRules as RemoteRulesConfig);
        if (res.customToolsState) setCustomToolsState(res.customToolsState as CustomToolsState);
        if (typeof res.draftPrompt === 'string') setDraft(res.draftPrompt);

        const resolvedProject =
          typeof res.currentProject === 'string' && res.currentProject.trim()
            ? res.currentProject.trim()
            : '默认项目';
        setCurrentProject(resolvedProject);
        projectRef.current = resolvedProject;

        hydrateStoryboardRef.current(
          res.storyboardByProject as Record<string, StoryboardItem[]> | undefined,
          res.storyboardItems as StoryboardItem[] | undefined,
          resolvedProject,
          res.queueTargetByProject as Record<string, QueueTargetTool> | undefined
        );
        hydrateHiddenMediaRef.current(res.hiddenMediaByProject);
        hydrateTemplatesRef.current(res as Record<string, unknown>, resolvedProject);

        if (typeof res.lowCreditThreshold === 'number') {
          setLowCreditThreshold(res.lowCreditThreshold);
        }
        if (typeof res.autoOrganizeDownloads === 'boolean') {
          setAutoOrganizeDownloads(res.autoOrganizeDownloads);
        }
        if (typeof res.autoSubmitOnDispatch === 'boolean') {
          setAutoSubmitOnDispatch(res.autoSubmitOnDispatch);
        }
        if (typeof res.floatingDockEnabled === 'boolean') {
          setFloatingDockEnabled(res.floatingDockEnabled);
        }
        if (
          res.themeMode === 'system' ||
          res.themeMode === 'dark' ||
          res.themeMode === 'light'
        ) {
          setThemeMode(res.themeMode);
        }
        if (res.directPromptLang === 'zh' || res.directPromptLang === 'en') {
          setDirectPromptLang(res.directPromptLang);
        }
        if (typeof res.remoteRulesUrl === 'string') setRemoteUrl(res.remoteRulesUrl);
        if (
          res.pendingSidepanelTab === 'workspace' ||
          res.pendingSidepanelTab === 'storyboard' ||
          res.pendingSidepanelTab === 'archives' ||
          res.pendingSidepanelTab === 'settings'
        ) {
          setActiveTab(res.pendingSidepanelTab);
          chrome.storage.local.remove('pendingSidepanelTab');
        }
      }
    );

    void refreshArchivesQuietly();
    void refreshStorageStatus();

    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName?: string
    ) => {
      if (areaName && areaName !== 'local') return;
      if (changes.archivesUpdatedAt) {
        void refreshArchivesQuietly();
      }
      if (changes.lastBackgroundToast?.newValue) {
        const bt = changes.lastBackgroundToast.newValue as BackgroundToastPayload;
        if (bt.at > mountTimeRef.current) {
          showToast(bt.message, bt.isError);
        }
      }
      if (
        changes.pendingSidepanelTab?.newValue === 'workspace' ||
        changes.pendingSidepanelTab?.newValue === 'storyboard' ||
        changes.pendingSidepanelTab?.newValue === 'archives' ||
        changes.pendingSidepanelTab?.newValue === 'settings'
      ) {
        setActiveTab(changes.pendingSidepanelTab.newValue as TabKey);
        chrome.storage.local.remove('pendingSidepanelTab');
      }
      if (changes.quotas?.newValue) {
        setQuotas(changes.quotas.newValue as Partial<Record<ToolId, QuotaState>>);
      }
      if (changes.quotaSyncStatus) {
        setQuotaSyncStatus((changes.quotaSyncStatus.newValue as QuotaSyncStatus | undefined) ?? null);
      }
      if (changes.usage?.newValue) {
        setUsage(changes.usage.newValue as Record<string, UsageStats>);
      }
      if (Array.isArray(changes.creditHistory?.newValue)) {
        setCreditHistory(changes.creditHistory.newValue as CreditHistoryEntry[]);
      }
      if (Array.isArray(changes.recentPrompts?.newValue)) {
        setRecentPrompts(changes.recentPrompts.newValue as RecentPromptEntry[]);
      }
      if (typeof changes.lastDispatchedToolId?.newValue === 'string') {
        setLastDispatchedToolId(changes.lastDispatchedToolId.newValue as ToolId);
      }
      if (changes.remoteRules) {
        setRemoteRules(changes.remoteRules.newValue as RemoteRulesConfig | undefined);
      }
      if (changes.customToolsState?.newValue) {
        setCustomToolsState(changes.customToolsState.newValue as CustomToolsState);
      }
      if (
        typeof changes.draftPrompt?.newValue === 'string' &&
        changes.draftPrompt.newValue !== draftRef.current
      ) {
        setDraft(changes.draftPrompt.newValue);
      }
      if (typeof changes.remoteRulesUrl?.newValue === 'string') {
        setRemoteUrl(changes.remoteRulesUrl.newValue);
      }
      if (typeof changes.lowCreditThreshold?.newValue === 'number') {
        setLowCreditThreshold(changes.lowCreditThreshold.newValue);
      }
      if (typeof changes.autoOrganizeDownloads?.newValue === 'boolean') {
        setAutoOrganizeDownloads(changes.autoOrganizeDownloads.newValue);
      }
      if (typeof changes.autoSubmitOnDispatch?.newValue === 'boolean') {
        setAutoSubmitOnDispatch(changes.autoSubmitOnDispatch.newValue);
      }
      if (typeof changes.floatingDockEnabled?.newValue === 'boolean') {
        setFloatingDockEnabled(changes.floatingDockEnabled.newValue);
      }
      if (
        changes.themeMode?.newValue === 'system' ||
        changes.themeMode?.newValue === 'dark' ||
        changes.themeMode?.newValue === 'light'
      ) {
        setThemeMode(changes.themeMode.newValue);
      }
      if (
        changes.directPromptLang?.newValue === 'zh' ||
        changes.directPromptLang?.newValue === 'en'
      ) {
        setDirectPromptLang(changes.directPromptLang.newValue);
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => chrome.storage.onChanged.removeListener(onStorageChange);
  }, [refreshArchivesQuietly, refreshStorageStatus, showToast]);

  useEffect(() => {
    const syncTabs = async () => {
      const tabs = await chrome.tabs.query({});
      const currentTabs = await chrome.tabs.query({ currentWindow: true });
      const activeTabObj = currentTabs.find((t) => t.active);
      const activeMatched = matchToolByUrl(allTools, activeTabObj?.url);
      setActiveToolId(activeMatched?.id ?? null);

      const opened = new Set<ToolId>();
      for (const tab of tabs) {
        const matched = matchToolByUrl(allTools, tab.url);
        if (matched) opened.add(matched.id);
      }
      setOpenToolIds(opened);
    };

    const onUpdated = (_tabId: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (info.url || info.status === 'complete') {
        void syncTabs();
      }
    };

    void syncTabs();
    chrome.tabs.onActivated.addListener(syncTabs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(syncTabs);
    return () => {
      chrome.tabs.onActivated.removeListener(syncTabs);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(syncTabs);
    };
  }, [allTools]);

  const handleDraftChange = (value: string) => {
    setDraft(value);
    draftDirtyRef.current = true;
    if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = setTimeout(() => {
      draftDirtyRef.current = false;
      chrome.storage.local.set({ draftPrompt: value });
    }, 250);
  };

  const restoreClearedDraft = () => {
    const saved = lastClearedRef.current;
    if (!saved) return;
    if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    draftDirtyRef.current = false;
    setDraft(saved.draft);
    setArchiveTitle(saved.archiveTitle);
    chrome.storage.local.set({ draftPrompt: saved.draft });
    lastClearedRef.current = null;
  };

  const clearDraft = () => {
    if (draft.trim()) {
      lastClearedRef.current = { draft, archiveTitle };
      showToast('已清空草稿', false, {
        label: '撤销',
        onClick: restoreClearedDraft
      });
    }
    setDraft('');
    setArchiveTitle('');
    draftDirtyRef.current = false;
    if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    chrome.storage.local.set({ draftPrompt: '' });
  };

  const handleOpenAllTools = async () => {
    setIsWorking(true);
    const res = await sendExtMessage({ type: 'OPEN_ALL_TOOLS' });
    setIsWorking(false);
    showToast(res.message, !res.ok);
  };

  const refreshQuota = async (e: React.MouseEvent, toolId: ToolId) => {
    e.stopPropagation();
    const res = await sendExtMessage({ type: 'REFRESH_QUOTA', payload: { toolId } });
    showToast(res.message, !res.ok);
  };

  const handleRefreshAllQuotas = async () => {
    if (isWorking) return;
    setIsWorking(true);
    const res = await sendExtMessage({ type: 'REFRESH_ALL_QUOTAS' });
    setIsWorking(false);
    showToast(res.message, !res.ok);
  };

  const grabFromActivePage = async (type: 'GRAB_LATEST_RESPONSE' | 'GRAB_PAGE_SELECTION') => {
    setIsWorking(true);
    const res = await sendExtMessage({ type });
    setIsWorking(false);
    if (!res.ok) {
      showToast(res.message, true);
      return;
    }
    setDraft(res.message);
    showToast('已抓取到中转站');
  };

  const handleGrabAndSplit = async () => {
    if (isWorking) return;
    setIsWorking(true);
    const res = await sendExtMessage({ type: 'GRAB_LATEST_RESPONSE' });
    setIsWorking(false);
    if (!res.ok) {
      showToast(res.message, true);
      return;
    }
    setDraft(res.message);
    const parts = splitStoryboardPrompts(res.message);
    if (parts.length >= 2) {
      const items: StoryboardItem[] = parts.map((text, idx) => ({
        id: `sb-${Date.now()}-${idx}`,
        text,
        done: false
      }));
      storyboardHook.persistStoryboardForProject(currentProject, items);
      setActiveTab('storyboard');
      showToast(`已抓取并拆分为 ${items.length} 条分镜`);
    } else {
      showToast('已抓取回复到中转站（单段内容未拆队列）');
    }
  };

  const copyDraft = async () => {
    if (!draft.trim()) return;
    try {
      await navigator.clipboard.writeText(draft);
      showToast('已复制到剪贴板');
    } catch {
      showToast('剪贴板写入失败，请手动复制', true);
    }
  };

  const archiveLocally = async () => {
    if (!draft.trim() || isWorking) return;
    setIsWorking(true);
    const cleanTitle = archiveTitle.trim();
    const filename = cleanTitle
      ? cleanTitle.endsWith('.md') || cleanTitle.endsWith('.txt')
        ? cleanTitle
        : `${cleanTitle}.md`
      : buildDefaultArchiveFilename(draft, activeToolId);

    const res = await sendExtMessage({
      type: 'NATIVE_ARCHIVE',
      payload: { project: currentProject, filename, content: draft }
    });
    setIsWorking(false);
    if (res.ok) {
      setArchiveTitle('');
      void refreshArchivesQuietly();
    }
    showToast(res.message, !res.ok);
  };

  const handleProjectChange = (project: string) => {
    const clean = project.trim();
    if (!clean) return;
    const prev = projectRef.current;
    projectRef.current = clean;
    setCurrentProject(clean);
    mediaHook.resetRecentDownloads();
    storyboardHook.syncStoryboardForProjectSwitch(clean);
    templateHook.syncBriefOnProjectSwitch(prev, clean);
    chrome.storage.local.set({ currentProject: clean });
  };

  const handleCreateProjectConfirm = () => {
    const clean = newProjectDraft.trim();
    if (!clean) return;
    handleProjectChange(clean);
    setNewProjectDraft('');
    setShowNewProjectBar(false);
    showToast(`已切换至项目：${clean}`);
  };

  const handleRefreshArchives = async () => {
    setIsWorking(true);
    const res = await refreshArchivesQuietly();
    setIsWorking(false);
    if (!res.ok) {
      showToast(res.message, true);
      return;
    }
    showToast(`已加载 ${res.data?.files?.length ?? 0} 个归档文件`);
  };

  const handleReadArchive = async (entry: ArchiveFileEntry) => {
    setIsWorking(true);
    const res = await sendExtMessage<NativeActionResult<{ content: string }>>({
      type: 'NATIVE_READ_ARCHIVE',
      payload: { project: entry.project, filename: entry.filename }
    });
    setIsWorking(false);
    if (!res.ok || !res.data) {
      showToast(res.message, true);
      return;
    }
    setPreviewTarget(entry);
    setPreviewText(res.data.content);
  };

  const handleDeleteArchive = async (entry: ArchiveFileEntry) => {
    setIsWorking(true);
    const res = await sendExtMessage({
      type: 'NATIVE_DELETE_ARCHIVE',
      payload: { project: entry.project, filename: entry.filename }
    });
    setIsWorking(false);
    if (!res.ok) {
      showToast(res.message, true);
      return;
    }
    if (previewTarget?.project === entry.project && previewTarget?.filename === entry.filename) {
      setPreviewTarget(null);
      setPreviewText('');
    }
    setArchiveFiles((prev) =>
      prev.filter((f) => !(f.project === entry.project && f.filename === entry.filename))
    );
    showToast(res.message);
  };

  const handleOpenArchiveDir = async (project?: string) => {
    const res = await sendExtMessage({
      type: 'NATIVE_OPEN_ARCHIVE_DIR',
      payload: project ? { project } : {}
    });
    showToast(res.message, !res.ok);
  };

  const handleUpdateStorageSettings = async (syncEnabled: boolean, moveDownloads: boolean) => {
    setIsWorking(true);
    const res = await sendExtMessage<NativeActionResult<StorageStatus>>({
      type: 'NATIVE_SET_STORAGE_SETTINGS',
      payload: { syncEnabled, moveDownloads }
    });
    setIsWorking(false);
    if (res.ok && res.data) {
      setStorageStatus(res.data);
      void refreshArchivesQuietly();
      void mediaHook.refreshProjectMedia(currentProject);
    }
    showToast(res.message, !res.ok);
  };

  const updateCustomToolsState = (next: CustomToolsState) => {
    setCustomToolsState(next);
    chrome.storage.local.set({ customToolsState: next });
  };

  const handleToggleToolVisibility = (toolId: ToolId) => {
    const hidden = new Set(customToolsState.hiddenIds ?? []);
    if (hidden.has(toolId)) {
      hidden.delete(toolId);
    } else {
      hidden.add(toolId);
    }
    updateCustomToolsState({ ...customToolsState, hiddenIds: Array.from(hidden) });
  };

  const handleMoveTool = (toolId: ToolId, direction: -1 | 1) => {
    const currentOrder = allTools.map((t) => t.id);
    const idx = currentOrder.indexOf(toolId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= currentOrder.length) return;
    [currentOrder[idx], currentOrder[targetIdx]] = [currentOrder[targetIdx], currentOrder[idx]];
    updateCustomToolsState({ ...customToolsState, order: currentOrder });
  };

  const handleAddCustomTool = async (
    name: string,
    url: string,
    urlPrefixes?: string[],
    supportsPromptDispatch = true
  ) => {
    let normalizedUrl = url;
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`;
    }
    try {
      const parsed = new URL(normalizedUrl);
      const originPrefix = `${parsed.protocol}//${parsed.host}`;
      try {
        await chrome.permissions?.request?.({ origins: [`${originPrefix}/*`] });
      } catch {
        // 忽略权限请求弹窗被拒绝或当前环境不支持的情况
      }
      const newTool: ToolConfig = {
        id: `custom-${Date.now()}`,
        name,
        urlPrefixes: urlPrefixes?.length ? urlPrefixes : [originPrefix],
        defaultUrl: parsed.toString(),
        supportsPromptDispatch,
        isCustom: true,
        quotaRule: { fallbackText: '自定义在线' }
      };
      const nextCustom = [...(customToolsState.customTools ?? []), newTool];
      updateCustomToolsState({ ...customToolsState, customTools: nextCustom });
      showToast(`已添加工具：${name}`);
    } catch {
      showToast('网址格式无效，请检查后重试', true);
    }
  };

  const handleDeleteCustomTool = (toolId: ToolId) => {
    const nextCustom = (customToolsState.customTools ?? []).filter((t) => t.id !== toolId);
    const nextOrder = (customToolsState.order ?? []).filter((id) => id !== toolId);
    const nextHidden = (customToolsState.hiddenIds ?? []).filter((id) => id !== toolId);
    updateCustomToolsState({
      customTools: nextCustom,
      order: nextOrder,
      hiddenIds: nextHidden
    });
  };

  const syncRules = async () => {
    if (isWorking) return;
    setIsWorking(true);
    const res = await sendExtMessage({ type: 'SYNC_RULES_NOW', payload: { url: remoteUrl } });
    setIsWorking(false);
    showToast(res.message, !res.ok);
  };

  const handleOpenChromeUrl = async (url: ChromeInternalUrl) => {
    const res = await sendExtMessage({ type: 'OPEN_CHROME_URL', payload: { url } });
    if (!res.ok) showToast(res.message, true);
  };

  const handleReloadExtension = () => {
    try {
      chrome.runtime.reload();
    } catch (err) {
      showToast(`重载失败：${String(err)}`, true);
    }
  };

  const handleCopyCompatReport = async () => {
    if (!compatReport) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(compatReport, null, 2));
      showToast('已复制页面诊断报告 JSON');
    } catch {
      showToast('剪贴板写入失败，请手动复制', true);
    }
  };

  const handleExportBackup = () => {
    const templateState = templateHook.getExportTemplateState();
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      ...templateState,
      hiddenMediaByProject: mediaHook.hiddenMediaByProject,
      customToolsState,
      lowCreditThreshold,
      autoOrganizeDownloads,
      autoSubmitOnDispatch,
      floatingDockEnabled,
      themeMode,
      directPromptLang,
      remoteUrl
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `google-ai-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出工作台完整配置备份 JSON (v2)');
  };

  const handleImportBackup = (jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText) as unknown;
      const updates = sanitizeImportedBackup(parsed);
      if (!updates) {
        showToast('配置文件格式无效', true);
        return;
      }
      if (Object.keys(updates).length === 0) {
        showToast('备份文件中未包含可导入的有效配置项', true);
        return;
      }
      templateHook.applyBackupTemplateUpdates(updates);
      if (updates.hiddenMediaByProject) {
        mediaHook.applyRestoredHiddenMedia(updates.hiddenMediaByProject);
      }
      if (updates.customToolsState) setCustomToolsState(updates.customToolsState);
      if (typeof updates.lowCreditThreshold === 'number') {
        setLowCreditThreshold(updates.lowCreditThreshold);
      }
      if (typeof updates.autoOrganizeDownloads === 'boolean') {
        setAutoOrganizeDownloads(updates.autoOrganizeDownloads);
      }
      if (typeof updates.autoSubmitOnDispatch === 'boolean') {
        setAutoSubmitOnDispatch(updates.autoSubmitOnDispatch);
      }
      if (typeof updates.floatingDockEnabled === 'boolean') {
        setFloatingDockEnabled(updates.floatingDockEnabled);
      }
      if (updates.themeMode) {
        setThemeMode(updates.themeMode);
      }
      if (updates.directPromptLang) {
        setDirectPromptLang(updates.directPromptLang);
      }
      if (typeof updates.remoteRulesUrl === 'string') {
        setRemoteUrl(updates.remoteRulesUrl);
      }
      chrome.storage.local.set(updates);
      showToast('已恢复工作台配置备份');
    } catch {
      showToast('解析备份 JSON 失败，请检查文件是否损坏', true);
    }
  };

  const pendingStoryboardCount = useMemo(
    () => storyboardHook.storyboardItems.filter((s) => !s.done).length,
    [storyboardHook.storyboardItems]
  );

  return (
    <div className="sp-root">
      <div className="sp-header">
        <h2 className="sp-title" title={`当前扩展构建版本：${extensionVersion}`}>
          AI Pro 工作台
          <span
            style={{
              fontSize: 9,
              fontWeight: 400,
              color: 'var(--text-dim)',
              marginLeft: 5
            }}
          >
            {extensionVersion.replace(/^3\.0\.0\s*/, '') || `v${extensionVersion}`}
          </span>
        </h2>
        <div className="sp-header-controls">
          <select
            className="sp-project-select"
            aria-label="当前工作项目"
            title="当前项目（归档与下载自动按此目录分类）"
            value={currentProject}
            onChange={(e) => {
              const val = e.target.value;
              if (val === NEW_PROJECT_SENTINEL) {
                setShowNewProjectBar(true);
              } else {
                handleProjectChange(val);
              }
            }}
          >
            {knownProjects.map((proj) => (
              <option key={proj} value={proj}>
                {proj}
              </option>
            ))}
            <option value={NEW_PROJECT_SENTINEL}>+ 新建项目...</option>
          </select>
          <button
            type="button"
            aria-label="一键补开全部已启用工具"
            disabled={isWorking}
            onClick={handleOpenAllTools}
            title="一键补开所有已启用工具"
            className="sp-btn"
            style={{ color: 'var(--green)' }}
          >
            全开
          </button>
        </div>
      </div>

      {showNewProjectBar && (
        <div style={{ display: 'flex', gap: 5, marginBottom: 8 }}>
          <input
            className="sp-input"
            aria-label="新项目名称"
            autoFocus
            value={newProjectDraft}
            onChange={(e) => setNewProjectDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreateProjectConfirm();
              if (e.key === 'Escape') {
                setShowNewProjectBar(false);
                setNewProjectDraft('');
              }
            }}
            placeholder="输入新项目名称（如：短片A）"
            style={{ flex: 1, fontSize: 11, padding: '4px 7px' }}
          />
          <button type="button" onClick={handleCreateProjectConfirm} className="sp-btn sp-btn-solid">
            创建
          </button>
          <button
            type="button"
            onClick={() => {
              setShowNewProjectBar(false);
              setNewProjectDraft('');
            }}
            className="sp-btn sp-btn-ghost"
          >
            取消
          </button>
        </div>
      )}

      <div className="tab-bar" role="tablist" aria-label="工作台视图切换">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'workspace'}
          className={`tab-btn${activeTab === 'workspace' ? ' is-active' : ''}`}
          onClick={() => setActiveTab('workspace')}
        >
          工作台
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'storyboard'}
          className={`tab-btn${activeTab === 'storyboard' ? ' is-active' : ''}`}
          onClick={() => setActiveTab('storyboard')}
        >
          <span>分镜/模板</span>
          {pendingStoryboardCount > 0 && (
            <span className="tab-badge">{pendingStoryboardCount}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'archives'}
          className={`tab-btn${activeTab === 'archives' ? ' is-active' : ''}`}
          onClick={() => {
            setActiveTab('archives');
            if (archiveFiles.length === 0) void handleRefreshArchives();
            void mediaHook.refreshProjectMedia(currentProject);
          }}
        >
          <span>素材/合成</span>
          {mediaHook.rawVideoCount > 0 && (
            <span className="tab-badge">{mediaHook.rawVideoCount}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'settings'}
          className={`tab-btn${activeTab === 'settings' ? ' is-active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          设置
        </button>
      </div>

      {toast && (
        <div className={`toast-bar${toastIsError ? ' is-error' : ''}`}>
          <span>{toast}</span>
          {toastAction && (
            <button
              type="button"
              className="sp-btn sp-btn-primary sp-btn-icon"
              onClick={() => {
                toastAction.onClick();
                if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
                setToast('');
                setToastAction(null);
              }}
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}

      {activeTab === 'workspace' && (
        <WorkspaceTab
          tools={enabledTools}
          quotas={quotas}
          quotaSyncStatus={quotaSyncStatus}
          usage={usage}
          creditHistory={creditHistory}
          recentPrompts={recentPrompts}
          storyboardItems={storyboardHook.storyboardItems}
          queueTargetTool={storyboardHook.queueTargetTool}
          rawVideoCount={mediaHook.rawVideoCount}
          audioCount={mediaHook.audioCount}
          outputCount={mediaHook.outputCount}
          activeToolId={activeToolId}
          lastDispatchedToolId={lastDispatchedToolId}
          openToolIds={openToolIds}
          lowCreditThreshold={lowCreditThreshold}
          autoSubmitOnDispatch={autoSubmitOnDispatch}
          draft={draft}
          archiveTitle={archiveTitle}
          isWorking={isWorking}
          onDraftChange={handleDraftChange}
          onArchiveTitleChange={setArchiveTitle}
          onClearDraft={clearDraft}
          onSwitchTool={switchTool}
          onRefreshQuota={refreshQuota}
          onRefreshAllQuotas={handleRefreshAllQuotas}
          onGrabLatestResponse={() => grabFromActivePage('GRAB_LATEST_RESPONSE')}
          onGrabSelection={() => grabFromActivePage('GRAB_PAGE_SELECTION')}
          onGrabAndSplit={handleGrabAndSplit}
          onCopyDraft={copyDraft}
          onDispatchTo={(id, autoSubmit) => dispatchTextTo(id, draft, { autoSubmit })}
          onDispatchTextTo={dispatchTextTo}
          onToggleAutoSubmit={(v) => {
            setAutoSubmitOnDispatch(v);
            chrome.storage.local.set({ autoSubmitOnDispatch: v });
          }}
          onArchiveLocally={archiveLocally}
          onSplitAndOpenStoryboard={() => storyboardHook.splitDraftIntoStoryboard(true, 'replace')}
          onOpenStoryboardTab={() => setActiveTab('storyboard')}
          onOpenArchivesTab={() => setActiveTab('archives')}
        />
      )}

      {activeTab === 'storyboard' && (
        <Suspense fallback={TAB_SUSPENSE_FALLBACK}>
          <LazyStoryboardTemplatesTab
            draft={draft}
            templateBrief={templateHook.templateBrief}
            briefPresets={templateHook.briefPresets}
            pinnedTemplateIds={templateHook.pinnedTemplateIds}
            storyboardItems={storyboardHook.storyboardItems}
            queueTargetTool={storyboardHook.queueTargetTool}
            directPromptLang={directPromptLang}
            focusSearchToken={focusSearchToken}
            templates={templateHook.templates}
            tools={enabledTools}
            autoSubmitOnDispatch={autoSubmitOnDispatch}
            isWorking={isWorking}
            onDirectPromptLangChange={(lang) => {
              setDirectPromptLang(lang);
              chrome.storage.local.set({ directPromptLang: lang });
            }}
            onUpdateTemplateBrief={templateHook.handleUpdateTemplateBrief}
            onBriefBlur={templateHook.flushTemplateBriefNow}
            onResetBriefExtras={templateHook.handleResetBriefExtras}
            onSaveBriefPreset={templateHook.handleSaveBriefPreset}
            onApplyBriefPreset={templateHook.handleApplyBriefPreset}
            onDeleteBriefPreset={templateHook.handleDeleteBriefPreset}
            onTogglePinTemplate={templateHook.handleTogglePinTemplate}
            onCopyTemplateText={templateHook.handleCopyTemplateText}
            onTranslateBriefWithGemini={templateHook.handleTranslateBriefWithGemini}
            onExportTemplates={templateHook.handleExportTemplates}
            onImportTemplates={templateHook.handleImportTemplates}
            onWarnToast={(msg) => showToast(msg, true)}
            onQueueTargetToolChange={storyboardHook.setQueueTargetTool}
            onSplitFromDraft={(mode) => storyboardHook.splitDraftIntoStoryboard(false, mode)}
            onPolishQueueContinuity={storyboardHook.handlePolishQueueContinuity}
            onGenerateBridgeShot={storyboardHook.handleGenerateBridgeShot}
            onToggleStoryboardDone={storyboardHook.handleToggleStoryboardDone}
            onUpdateStoryboardItem={storyboardHook.handleUpdateStoryboardItem}
            onMoveStoryboardItem={storyboardHook.handleMoveStoryboardItem}
            onAddStoryboardItem={storyboardHook.handleAddStoryboardItem}
            onResetAllStoryboard={storyboardHook.handleResetAllStoryboard}
            onRemoveStoryboardItem={storyboardHook.handleRemoveStoryboardItem}
            onClearCompletedStoryboard={storyboardHook.handleClearCompletedStoryboard}
            onDispatchTextTo={dispatchTextTo}
            onApplyTemplateToDraft={templateHook.handleApplyTemplateToDraft}
            onAddTemplate={templateHook.handleAddTemplate}
            onUpdateTemplate={templateHook.handleUpdateTemplate}
            onDeleteTemplate={templateHook.handleDeleteTemplate}
            onResetDefaultTemplates={templateHook.handleResetDefaultTemplates}
          />
        </Suspense>
      )}

      {activeTab === 'archives' && (
        <Suspense fallback={TAB_SUSPENSE_FALLBACK}>
          <LazyArchivesTab
            currentProject={currentProject}
            draft={draft}
            files={archiveFiles}
            media={mediaHook.visibleProjectMedia}
            hiddenMedia={mediaHook.hiddenProjectMedia}
            recentDownloads={mediaHook.recentDownloads}
            storageStatus={storageStatus}
            lastComposedOutput={mediaHook.lastComposedOutput}
            previewText={previewText}
            previewTarget={previewTarget}
            creditHistory={creditHistory}
            tools={allTools}
            isWorking={isWorking}
            isComposing={mediaHook.isComposing}
            composeProgress={mediaHook.composeProgress}
            audioPreview={mediaHook.audioPreview}
            isProcessingAudio={mediaHook.isProcessingAudio}
            onRefreshArchives={handleRefreshArchives}
            onRefreshMedia={() => void mediaHook.refreshProjectMedia(currentProject)}
            onComposeVideo={mediaHook.handleComposeVideo}
            onComposeImageVideo={mediaHook.handleComposeImageVideo}
            onCancelCompose={() => void mediaHook.handleCancelCompose()}
            onLoadAudioPreview={(proj, filename) =>
              void mediaHook.handleLoadAudioPreview(proj, filename)
            }
            onCloseAudioPreview={mediaHook.handleCloseAudioPreview}
            onProcessAudio={(payload) => void mediaHook.handleProcessAudio(payload)}
            onOpenVoiceoverTool={mediaHook.handleOpenVoiceoverTool}
            onOpenArchiveFile={mediaHook.handleOpenArchiveFile}
            onRevealArchiveFile={mediaHook.handleRevealArchiveFile}
            onHideMedia={mediaHook.handleHideMedia}
            onRestoreHiddenMedia={mediaHook.handleRestoreHiddenMedia}
            onScanRecentDownloads={mediaHook.handleScanRecentDownloads}
            onImportDownload={mediaHook.handleImportDownload}
            onOpenColabComposer={mediaHook.handleOpenColabComposer}
            onReadArchive={handleReadArchive}
            onDeleteArchive={handleDeleteArchive}
            onOpenArchiveDir={handleOpenArchiveDir}
            onLoadPreviewToDraft={(content) => {
              setDraft(content);
              chrome.storage.local.set({ draftPrompt: content });
              setActiveTab('workspace');
              showToast('已载入中转站');
            }}
          />
        </Suspense>
      )}

      {activeTab === 'settings' && (
        <Suspense fallback={TAB_SUSPENSE_FALLBACK}>
          <LazySettingsTab
            allTools={allTools}
            extensionVersion={extensionVersion}
            compatReport={compatReport}
            lowCreditThreshold={lowCreditThreshold}
            autoOrganizeDownloads={autoOrganizeDownloads}
            autoSubmitOnDispatch={autoSubmitOnDispatch}
            floatingDockEnabled={floatingDockEnabled}
            themeMode={themeMode}
            directPromptLang={directPromptLang}
            remoteUrl={remoteUrl}
            storageStatus={storageStatus}
            isWorking={isWorking}
            onThresholdChange={(v) => {
              setLowCreditThreshold(v);
              chrome.storage.local.set({ lowCreditThreshold: v });
            }}
            onAutoOrganizeChange={(v) => {
              setAutoOrganizeDownloads(v);
              chrome.storage.local.set({ autoOrganizeDownloads: v });
            }}
            onAutoSubmitChange={(v) => {
              setAutoSubmitOnDispatch(v);
              chrome.storage.local.set({ autoSubmitOnDispatch: v });
            }}
            onFloatingDockChange={(v) => {
              setFloatingDockEnabled(v);
              chrome.storage.local.set({ floatingDockEnabled: v });
            }}
            onThemeModeChange={(mode) => {
              setThemeMode(mode);
              chrome.storage.local.set({ themeMode: mode });
            }}
            onDirectPromptLangChange={(lang) => {
              setDirectPromptLang(lang);
              chrome.storage.local.set({ directPromptLang: lang });
            }}
            onToggleToolVisibility={handleToggleToolVisibility}
            onMoveTool={handleMoveTool}
            onAddCustomTool={handleAddCustomTool}
            onDeleteCustomTool={handleDeleteCustomTool}
            onRemoteUrlChange={setRemoteUrl}
            onSyncRules={syncRules}
            onUpdateStorageSettings={handleUpdateStorageSettings}
            onRefreshStorageStatus={() => void refreshStorageStatus()}
            onOpenChromeUrl={handleOpenChromeUrl}
            onDiagnoseActiveTab={handleDiagnoseActiveTab}
            onReloadExtension={handleReloadExtension}
            onCopyCompatReport={handleCopyCompatReport}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
          />
        </Suspense>
      )}
    </div>
  );
}
