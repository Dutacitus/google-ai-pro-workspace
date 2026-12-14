import { lazy } from 'react';
import { ToolConfig } from '@workspace/shared';
import type { useArchives } from '../../hooks/useArchives';
import type { useToolsAndBackup } from '../../hooks/useToolsAndBackup';
import type { WorkspacePreferences } from '../../hooks/useWorkspacePreferences';
import type { ChromeInternalUrl } from '../../types';

const LazySettingsTab = lazy(() =>
  import('../SettingsTab').then((m) => ({
    default: m.SettingsTab
  }))
);

interface SettingsPaneProps {
  allTools: ToolConfig[];
  extensionVersion: string;
  isWorking: boolean;
  preferences: WorkspacePreferences;
  toolsHook: ReturnType<typeof useToolsAndBackup>;
  archiveHook: ReturnType<typeof useArchives>;
  onOpenChromeUrl: (url: ChromeInternalUrl) => void;
  onReloadExtension: () => void;
  showToast: (msg: string, isError?: boolean) => void;
}

export function SettingsPane({
  allTools,
  extensionVersion,
  isWorking,
  preferences,
  toolsHook,
  archiveHook,
  onOpenChromeUrl,
  onReloadExtension,
  showToast
}: SettingsPaneProps) {
  return (
    <LazySettingsTab
      allTools={allTools}
      extensionVersion={extensionVersion}
      compatReport={toolsHook.compatReport}
      nativeDoctorReport={toolsHook.nativeDoctorReport}
      lowCreditThreshold={preferences.lowCreditThreshold}
      autoOrganizeDownloads={preferences.autoOrganizeDownloads}
      autoSubmitOnDispatch={preferences.autoSubmitOnDispatch}
      floatingDockEnabled={preferences.floatingDockEnabled}
      themeMode={preferences.themeMode}
      directPromptLang={preferences.directPromptLang}
      remoteUrl={toolsHook.remoteUrl}
      storageStatus={archiveHook.storageStatus}
      isWorking={isWorking}
      onThresholdChange={preferences.saveLowCreditThreshold}
      onAutoOrganizeChange={preferences.saveAutoOrganizeDownloads}
      onAutoSubmitChange={preferences.saveAutoSubmitOnDispatch}
      onFloatingDockChange={preferences.saveFloatingDockEnabled}
      onThemeModeChange={preferences.saveThemeMode}
      onDirectPromptLangChange={preferences.saveDirectPromptLang}
      onToggleToolVisibility={toolsHook.handleToggleToolVisibility}
      onMoveTool={toolsHook.handleMoveTool}
      onAddCustomTool={toolsHook.handleAddCustomTool}
      onDeleteCustomTool={toolsHook.handleDeleteCustomTool}
      onRemoteUrlChange={toolsHook.setRemoteUrl}
      onSyncRules={toolsHook.syncRules}
      onUpdateStorageSettings={archiveHook.handleUpdateStorageSettings}
      onRefreshStorageStatus={() => void archiveHook.refreshStorageStatus()}
      onBackfillDrive={() => void archiveHook.handleBackfillDrive()}
      onOpenChromeUrl={onOpenChromeUrl}
      onDiagnoseActiveTab={toolsHook.handleDiagnoseActiveTab}
      onRunFullDoctor={() => void toolsHook.handleRunFullDoctor()}
      onReloadExtension={onReloadExtension}
      onCopyCompatReport={toolsHook.handleCopyCompatReport}
      onCopySanitizedDoctorPack={() => void toolsHook.handleCopySanitizedDoctorPack()}
      onExportBackup={toolsHook.handleExportBackup}
      onImportBackup={toolsHook.handleImportBackup}
      onImportRejected={(reason) => showToast(reason, true)}
      pendingImportedRulesUrl={toolsHook.pendingImportedRulesUrl}
      onConfirmImportedRulesUrl={() => void toolsHook.confirmImportedRulesUrl()}
      onDismissImportedRulesUrl={toolsHook.dismissImportedRulesUrl}
    />
  );
}
