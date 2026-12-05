import { MutableRefObject, useEffect, useRef } from 'react';
import {
  CreditHistoryEntry,
  CustomToolsState,
  QueueTargetTool,
  QuotaState,
  QuotaSyncStatus,
  RecentPromptEntry,
  RemoteRulesConfig,
  sanitizeComposeExportPresets,
  StoryboardItem,
  ToolId,
  UsageStats
} from '@workspace/shared';
import { COMPOSER_MEMORY_KEY, hydrateComposerMemory } from '../lib/composer-memory';
import { isTabKey, TabKey } from '../types';
import type { WorkspaceData } from './useWorkspaceData';
import type { WorkspacePreferences } from './useWorkspacePreferences';

const HYDRATE_KEYS = [
  'quotas',
  'quotaSyncStatus',
  'usage',
  'creditHistory',
  'recentPrompts',
  'lastDispatchedToolId',
  'remoteRules',
  'customToolsState',
  'composeExportPresets',
  'draftPrompt',
  'currentProject',
  'storyboardItems',
  'storyboardByProject',
  'queueTargetByProject',
  'hiddenMediaByProject',
  COMPOSER_MEMORY_KEY,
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
];

interface BackgroundToastPayload {
  message: string;
  isError: boolean;
  at: number;
}

interface WorkspaceStorageSyncOptions {
  data: WorkspaceData;
  preferences: WorkspacePreferences;
  mountTimeRef: MutableRefObject<number>;
  setDraft: (value: string) => void;
  setRemoteUrl: (value: string) => void;
  setActiveTab: (tab: TabKey) => void;
  showToast: (msg: string, isError?: boolean) => void;
  hydrateProject: (project: string) => void;
  hydrateStoryboard: (
    byProject: Record<string, StoryboardItem[]> | undefined,
    legacyItems: StoryboardItem[] | undefined,
    project: string,
    queueTargetByProject: Record<string, QueueTargetTool> | undefined
  ) => void;
  hydrateHiddenMedia: (raw: unknown) => void;
  hydrateTemplates: (stored: Record<string, unknown>, project: string) => void;
  refreshArchivesQuietly: () => Promise<unknown>;
  refreshStorageStatus: () => Promise<unknown>;
}

/** 首次载入与后续变更共用的字段映射；只应用类型有效的值 */
function applyStoredValues(
  values: Record<string, unknown>,
  { data, preferences, setDraft, setRemoteUrl, setActiveTab }: WorkspaceStorageSyncOptions
) {
  if (values.quotas) data.setQuotas(values.quotas as Partial<Record<ToolId, QuotaState>>);
  if (values.usage) data.setUsage(values.usage as Record<string, UsageStats>);
  if (Array.isArray(values.creditHistory)) {
    data.setCreditHistory(values.creditHistory as CreditHistoryEntry[]);
  }
  if (Array.isArray(values.recentPrompts)) {
    data.setRecentPrompts(values.recentPrompts as RecentPromptEntry[]);
  }
  if (typeof values.lastDispatchedToolId === 'string') {
    data.setLastDispatchedToolId(values.lastDispatchedToolId as ToolId);
  }
  // 以下三项在键被删除时也需要复位，因此按键是否存在判断
  if ('quotaSyncStatus' in values) {
    data.setQuotaSyncStatus((values.quotaSyncStatus as QuotaSyncStatus | undefined) ?? null);
  }
  if ('remoteRules' in values) {
    data.setRemoteRules(values.remoteRules as RemoteRulesConfig | undefined);
  }
  if ('composeExportPresets' in values) {
    data.setComposeExportPresets(sanitizeComposeExportPresets(values.composeExportPresets));
  }
  if (values.customToolsState) {
    data.setCustomToolsState(values.customToolsState as CustomToolsState);
  }
  if (typeof values.draftPrompt === 'string') setDraft(values.draftPrompt);
  if (typeof values.remoteRulesUrl === 'string') setRemoteUrl(values.remoteRulesUrl);
  if (typeof values.lowCreditThreshold === 'number') {
    preferences.setLowCreditThreshold(values.lowCreditThreshold);
  }
  if (typeof values.autoOrganizeDownloads === 'boolean') {
    preferences.setAutoOrganizeDownloads(values.autoOrganizeDownloads);
  }
  if (typeof values.autoSubmitOnDispatch === 'boolean') {
    preferences.setAutoSubmitOnDispatch(values.autoSubmitOnDispatch);
  }
  if (typeof values.floatingDockEnabled === 'boolean') {
    preferences.setFloatingDockEnabled(values.floatingDockEnabled);
  }
  if (
    values.themeMode === 'system' ||
    values.themeMode === 'dark' ||
    values.themeMode === 'light'
  ) {
    preferences.setThemeMode(values.themeMode);
  }
  if (values.directPromptLang === 'zh' || values.directPromptLang === 'en') {
    preferences.setDirectPromptLang(values.directPromptLang);
  }
  if (isTabKey(values.pendingSidepanelTab)) {
    setActiveTab(values.pendingSidepanelTab);
    chrome.storage.local.remove('pendingSidepanelTab');
  }
}

export function useWorkspaceStorageSync(options: WorkspaceStorageSyncOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const { refreshArchivesQuietly, refreshStorageStatus } = options;

  useEffect(() => {
    chrome.storage.local.get(HYDRATE_KEYS, (res) => {
      const current = optionsRef.current;
      applyStoredValues(res, current);

      const project =
        typeof res.currentProject === 'string' && res.currentProject.trim()
          ? res.currentProject.trim()
          : '默认项目';
      current.hydrateProject(project);
      current.hydrateStoryboard(
        res.storyboardByProject as Record<string, StoryboardItem[]> | undefined,
        res.storyboardItems as StoryboardItem[] | undefined,
        project,
        res.queueTargetByProject as Record<string, QueueTargetTool> | undefined
      );
      current.hydrateHiddenMedia(res.hiddenMediaByProject);
      // 只在启动时读取：之后以本页内存为准，避免自身写入的回声打断输入
      hydrateComposerMemory(res[COMPOSER_MEMORY_KEY]);
      current.hydrateTemplates(res as Record<string, unknown>, project);
    });

    void refreshArchivesQuietly();
    void refreshStorageStatus();

    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName?: string
    ) => {
      if (areaName && areaName !== 'local') return;
      const current = optionsRef.current;
      if (changes.archivesUpdatedAt) void refreshArchivesQuietly();
      const toast = changes.lastBackgroundToast?.newValue as BackgroundToastPayload | undefined;
      if (toast && toast.at > current.mountTimeRef.current) {
        current.showToast(toast.message, toast.isError);
      }
      applyStoredValues(
        Object.fromEntries(Object.entries(changes).map(([key, c]) => [key, c.newValue])),
        current
      );
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => chrome.storage.onChanged.removeListener(onStorageChange);
  }, [refreshArchivesQuietly, refreshStorageStatus]);
}
