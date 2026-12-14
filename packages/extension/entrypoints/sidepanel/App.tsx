import { ToolId } from '@workspace/shared';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader } from './components/AppHeader';
import { ArchivesPane } from './components/panes/ArchivesPane';
import { SettingsPane } from './components/panes/SettingsPane';
import { StoryboardPane } from './components/panes/StoryboardPane';
import { TabBar } from './components/TabBar';
import { ToastBar } from './components/ToastBar';
import { WorkspaceTab } from './components/WorkspaceTab';
import { useArchives } from './hooks/useArchives';
import { useBatchQueueRunner } from './hooks/useBatchQueueRunner';
import { useDispatchText } from './hooks/useDispatchText';
import { useDraft } from './hooks/useDraft';
import { useProjectMedia } from './hooks/useProjectMedia';
import { useStoryboard } from './hooks/useStoryboard';
import { useTabsSync } from './hooks/useTabsSync';
import { useTemplateBriefs } from './hooks/useTemplateBriefs';
import { useToast } from './hooks/useToast';
import { useToolsAndBackup } from './hooks/useToolsAndBackup';
import { useWorkspaceActions } from './hooks/useWorkspaceActions';
import { useWorkspaceData } from './hooks/useWorkspaceData';
import { useWorkspacePreferences } from './hooks/useWorkspacePreferences';
import { useWorkspaceStorageSync } from './hooks/useWorkspaceStorageSync';
import { sendExtMessage, switchTool } from './lib/ext-message';
import { flowAspectReminder } from './lib/flow-aspect';
import type { TabKey } from './types';

const TAB_SUSPENSE_FALLBACK = (
  <div
    className="sp-card"
    style={{ fontSize: 11, color: 'var(--text-dim)', textAlign: 'center', padding: 16 }}
  >
    正在加载视图...
  </div>
);

function readExtensionVersion(): string {
  try {
    const m = chrome.runtime?.getManifest?.();
    return m?.version_name || m?.version || '3.0.0';
  } catch {
    return '3.0.0';
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('workspace');
  const [currentProject, setCurrentProject] = useState('默认项目');
  const [focusSearchToken, setFocusSearchToken] = useState(0);
  const [isWorking, setIsWorking] = useState(false);
  const extensionVersion = useMemo(readExtensionVersion, []);

  const mountTimeRef = useRef(Date.now());
  const projectRef = useRef(currentProject);
  projectRef.current = currentProject;
  const isWorkingRef = useRef(isWorking);
  isWorkingRef.current = isWorking;
  // 以下回调来自后续创建的 hook，用 ref 打破初始化顺序依赖
  const markStoryboardDoneRef = useRef<(id: string, toolId: ToolId) => void>(() => {});
  const flowReminderRef = useRef<() => string>(() => '');
  const diagnoseActiveTabRef = useRef<() => Promise<void>>(async () => {});
  const refreshProjectMediaRef = useRef<(project: string) => Promise<unknown>>(async () => {});

  const { toast, toastIsError, toastAction, showToast, dismissToast } = useToast();
  const data = useWorkspaceData();
  const preferences = useWorkspacePreferences();
  const draftHook = useDraft(showToast);
  const { draft, setDraft } = draftHook;
  const { activeToolId, openToolIds } = useTabsSync(data.allTools);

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

  const dispatchTextTo = useDispatchText({
    autoSubmitOnDispatch: preferences.autoSubmitOnDispatch,
    isWorkingRef,
    setIsWorking,
    showToast,
    onDiagnose: () => {
      setActiveTab('settings');
      void diagnoseActiveTabRef.current();
    },
    onStoryboardDispatched: (id, toolId) => markStoryboardDoneRef.current(id, toolId),
    describeFollowUp: (toolId) => (toolId === 'flow' ? flowReminderRef.current() : undefined)
  });

  const archiveHook = useArchives({
    currentProject,
    draft,
    activeToolId,
    isWorking,
    isWorkingRef,
    setIsWorking,
    sendExtMessage,
    showToast,
    onStorageSynced: () => {
      void refreshProjectMediaRef.current(projectRef.current);
    }
  });

  const knownProjects = useMemo(
    () =>
      Array.from(
        new Set(['默认项目', currentProject, ...archiveHook.archiveProjects].filter(Boolean))
      ),
    [currentProject, archiveHook.archiveProjects]
  );

  const templateHook = useTemplateBriefs({
    currentProject,
    currentProjectRef: projectRef,
    directPromptLang: preferences.directPromptLang,
    setDraft,
    setActiveTab,
    dispatchTextTo,
    showToast
  });
  flowReminderRef.current = () => flowAspectReminder(templateHook.templateBriefRef.current);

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
  const pullInboxRef = storyboardHook.pullStoryboardInbox;

  const batchRunner = useBatchQueueRunner({
    storyboardItems: storyboardHook.storyboardItems,
    queueTargetTool: storyboardHook.queueTargetTool,
    dispatchTextTo,
    showToast
  });

  useEffect(() => {
    void pullInboxRef(true);
    const onFocus = () => {
      void pullInboxRef(true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [pullInboxRef]);

  const mediaHook = useProjectMedia({
    currentProject,
    currentProjectRef: projectRef,
    mountTimeRef,
    sendExtMessage,
    refreshArchivesQuietly: archiveHook.refreshArchivesQuietly,
    setIsWorking,
    setActiveTab,
    switchTool,
    showToast
  });
  refreshProjectMediaRef.current = mediaHook.refreshProjectMedia;

  const toolsHook = useToolsAndBackup({
    ...preferences,
    extensionVersion,
    currentProject,
    allTools: data.allTools,
    customToolsState: data.customToolsState,
    setCustomToolsState: data.setCustomToolsState,
    composeExportPresets: data.composeExportPresets,
    setComposeExportPresets: data.setComposeExportPresets,
    hiddenMediaByProject: mediaHook.hiddenMediaByProject,
    applyRestoredHiddenMedia: mediaHook.applyRestoredHiddenMedia,
    getExportTemplateState: templateHook.getExportTemplateState,
    applyBackupTemplateUpdates: templateHook.applyBackupTemplateUpdates,
    isWorkingRef,
    setIsWorking,
    sendExtMessage,
    showToast
  });
  diagnoseActiveTabRef.current = toolsHook.handleDiagnoseActiveTab;

  useWorkspaceStorageSync({
    data,
    preferences,
    mountTimeRef,
    setDraft,
    setRemoteUrl: toolsHook.setRemoteUrl,
    setActiveTab,
    showToast,
    hydrateProject: (project) => {
      setCurrentProject(project);
      projectRef.current = project;
    },
    hydrateStoryboard: storyboardHook.hydrateStoryboard,
    hydrateHiddenMedia: mediaHook.hydrateHiddenMedia,
    hydrateTemplates: templateHook.hydrateTemplatesAndBriefs,
    refreshArchivesQuietly: archiveHook.refreshArchivesQuietly,
    refreshStorageStatus: archiveHook.refreshStorageStatus
  });

  const actions = useWorkspaceActions({
    draft,
    setDraft,
    isWorking,
    setIsWorking,
    setActiveTab,
    applyStoryboardParts: storyboardHook.applyStoryboardParts,
    showToast
  });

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

  const handleSelectTab = (tab: TabKey) => {
    setActiveTab(tab);
    if (tab === 'storyboard') {
      void storyboardHook.pullStoryboardInbox(true);
    } else if (tab === 'archives') {
      if (archiveHook.archiveFiles.length === 0) void archiveHook.handleRefreshArchives();
      void mediaHook.refreshProjectMedia(currentProject);
    }
  };

  const pendingStoryboardCount = useMemo(
    () => storyboardHook.storyboardItems.filter((s) => !s.done).length,
    [storyboardHook.storyboardItems]
  );

  return (
    <div className="sp-root">
      <AppHeader
        extensionVersion={extensionVersion}
        currentProject={currentProject}
        knownProjects={knownProjects}
        isWorking={isWorking}
        onProjectChange={handleProjectChange}
        onProjectCreated={(project) => {
          handleProjectChange(project);
          showToast(`已切换至项目：${project}`);
        }}
        onOpenAllTools={actions.openAllTools}
      />

      <TabBar
        activeTab={activeTab}
        pendingStoryboardCount={pendingStoryboardCount}
        rawVideoCount={mediaHook.rawVideoCount}
        onSelect={handleSelectTab}
      />

      <ToastBar
        toast={toast}
        isError={toastIsError}
        action={toastAction}
        onDismiss={dismissToast}
      />

      {activeTab === 'workspace' && (
        <WorkspaceTab
          tools={data.enabledTools}
          quotas={data.quotas}
          quotaSyncStatus={data.quotaSyncStatus}
          usage={data.usage}
          creditHistory={data.creditHistory}
          recentPrompts={data.recentPrompts}
          storyboardItems={storyboardHook.storyboardItems}
          queueTargetTool={storyboardHook.queueTargetTool}
          rawVideoCount={mediaHook.rawVideoCount}
          audioCount={mediaHook.audioCount}
          outputCount={mediaHook.outputCount}
          activeToolId={activeToolId}
          lastDispatchedToolId={data.lastDispatchedToolId}
          openToolIds={openToolIds}
          lowCreditThreshold={preferences.lowCreditThreshold}
          autoSubmitOnDispatch={preferences.autoSubmitOnDispatch}
          draft={draft}
          archiveTitle={archiveHook.archiveTitle}
          isWorking={isWorking}
          onDraftChange={draftHook.handleDraftChange}
          onArchiveTitleChange={archiveHook.setArchiveTitle}
          onClearDraft={() => draftHook.clearDraft(archiveHook)}
          onSwitchTool={switchTool}
          onRefreshQuota={actions.refreshQuota}
          onRefreshAllQuotas={actions.refreshAllQuotas}
          onGrabLatestResponse={() => actions.grabFromActivePage('GRAB_LATEST_RESPONSE')}
          onGrabSelection={() => actions.grabFromActivePage('GRAB_PAGE_SELECTION')}
          onGrabAndSplit={actions.grabAndSplit}
          onCopyDraft={actions.copyDraft}
          onDispatchTo={(id, autoSubmit) => dispatchTextTo(id, draft, { autoSubmit })}
          onDispatchTextTo={dispatchTextTo}
          onToggleAutoSubmit={preferences.saveAutoSubmitOnDispatch}
          onArchiveLocally={archiveHook.archiveLocally}
          onSplitAndOpenStoryboard={() => storyboardHook.splitDraftIntoStoryboard(true, 'replace')}
          onOpenStoryboardTab={() => setActiveTab('storyboard')}
          onOpenArchivesTab={() => setActiveTab('archives')}
        />
      )}

      <Suspense fallback={TAB_SUSPENSE_FALLBACK}>
        {activeTab === 'storyboard' && (
          <StoryboardPane
            draft={draft}
            tools={data.enabledTools}
            isWorking={isWorking}
            focusSearchToken={focusSearchToken}
            preferences={preferences}
            templateHook={templateHook}
            storyboardHook={storyboardHook}
            batchRunner={batchRunner}
            dispatchTextTo={dispatchTextTo}
            onGrabAndSplit={actions.grabAndSplit}
            showToast={showToast}
          />
        )}

        {activeTab === 'archives' && (
          <ArchivesPane
            currentProject={currentProject}
            draft={draft}
            tools={data.allTools}
            creditHistory={data.creditHistory}
            isWorking={isWorking}
            archiveHook={archiveHook}
            mediaHook={mediaHook}
            onLoadPreviewToDraft={(content) => {
              draftHook.persistDraft(content);
              setActiveTab('workspace');
              showToast('已载入中转站');
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsPane
            allTools={data.allTools}
            extensionVersion={extensionVersion}
            isWorking={isWorking}
            preferences={preferences}
            toolsHook={toolsHook}
            archiveHook={archiveHook}
            onOpenChromeUrl={actions.openChromeUrl}
            onReloadExtension={actions.reloadExtension}
            showToast={showToast}
          />
        )}
      </Suspense>
    </div>
  );
}
