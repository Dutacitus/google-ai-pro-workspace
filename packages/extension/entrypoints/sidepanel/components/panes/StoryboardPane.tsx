import { lazy } from 'react';
import { ToolConfig } from '@workspace/shared';
import type { BatchQueueRunnerController } from '../../hooks/useBatchQueueRunner';
import type { DispatchTextTo } from '../../hooks/useDispatchText';
import type { useStoryboard } from '../../hooks/useStoryboard';
import type { useTemplateBriefs } from '../../hooks/useTemplateBriefs';
import type { WorkspacePreferences } from '../../hooks/useWorkspacePreferences';

const LazyStoryboardTemplatesTab = lazy(() =>
  import('../StoryboardTemplatesTab').then((m) => ({
    default: m.StoryboardTemplatesTab
  }))
);

interface StoryboardPaneProps {
  draft: string;
  tools: ToolConfig[];
  isWorking: boolean;
  focusSearchToken: number;
  preferences: WorkspacePreferences;
  templateHook: ReturnType<typeof useTemplateBriefs>;
  storyboardHook: ReturnType<typeof useStoryboard>;
  batchRunner?: BatchQueueRunnerController;
  dispatchTextTo: DispatchTextTo;
  onGrabAndSplit: () => void;
  showToast: (msg: string, isError?: boolean) => void;
}

export function StoryboardPane({
  draft,
  tools,
  isWorking,
  focusSearchToken,
  preferences,
  templateHook,
  storyboardHook,
  batchRunner,
  dispatchTextTo,
  onGrabAndSplit,
  showToast
}: StoryboardPaneProps) {
  return (
    <LazyStoryboardTemplatesTab
      draft={draft}
      templateBrief={templateHook.templateBrief}
      briefPresets={templateHook.briefPresets}
      pinnedTemplateIds={templateHook.pinnedTemplateIds}
      storyboardItems={storyboardHook.storyboardItems}
      queueTargetTool={storyboardHook.queueTargetTool}
      directPromptLang={preferences.directPromptLang}
      focusSearchToken={focusSearchToken}
      templates={templateHook.templates}
      isLoadingTemplates={templateHook.isLoadingTemplates}
      tools={tools}
      autoSubmitOnDispatch={preferences.autoSubmitOnDispatch}
      isWorking={isWorking}
      batchRunner={batchRunner}
      onPullStoryboardInbox={() => void storyboardHook.pullStoryboardInbox(false)}
      onDirectPromptLangChange={preferences.saveDirectPromptLang}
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
      onToggleStoryboardKind={storyboardHook.handleToggleStoryboardKind}
      onCycleStoryboardRepeat={storyboardHook.handleCycleStoryboardRepeat}
      onUnlinkStoryboardDownload={storyboardHook.handleUnlinkStoryboardDownload}
      onGrabAndSplit={onGrabAndSplit}
      onDispatchTextTo={dispatchTextTo}
      onApplyTemplateToDraft={templateHook.handleApplyTemplateToDraft}
      onAddTemplate={templateHook.handleAddTemplate}
      onUpdateTemplate={templateHook.handleUpdateTemplate}
      onDeleteTemplate={templateHook.handleDeleteTemplate}
      onResetDefaultTemplates={templateHook.handleResetDefaultTemplates}
    />
  );
}
