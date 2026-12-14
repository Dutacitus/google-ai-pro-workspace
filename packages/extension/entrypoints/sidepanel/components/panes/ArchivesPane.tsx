import { lazy } from 'react';
import { CreditHistoryEntry, ToolConfig } from '@workspace/shared';
import type { useArchives } from '../../hooks/useArchives';
import type { useProjectMedia } from '../../hooks/useProjectMedia';

const LazyArchivesTab = lazy(() =>
  import('../ArchivesTab').then((m) => ({
    default: m.ArchivesTab
  }))
);

interface ArchivesPaneProps {
  currentProject: string;
  draft: string;
  tools: ToolConfig[];
  creditHistory: CreditHistoryEntry[];
  isWorking: boolean;
  archiveHook: ReturnType<typeof useArchives>;
  mediaHook: ReturnType<typeof useProjectMedia>;
  onLoadPreviewToDraft: (content: string) => void;
}

export function ArchivesPane({
  currentProject,
  draft,
  tools,
  creditHistory,
  isWorking,
  archiveHook,
  mediaHook,
  onLoadPreviewToDraft
}: ArchivesPaneProps) {
  return (
    <LazyArchivesTab
      currentProject={currentProject}
      draft={draft}
      files={archiveHook.archiveFiles}
      media={mediaHook.visibleProjectMedia}
      hiddenMedia={mediaHook.hiddenProjectMedia}
      recentDownloads={mediaHook.recentDownloads}
      storageStatus={archiveHook.storageStatus}
      lastComposedOutput={mediaHook.lastComposedOutput}
      previewText={archiveHook.previewText}
      previewTarget={archiveHook.previewTarget}
      creditHistory={creditHistory}
      tools={tools}
      isWorking={isWorking}
      isComposing={mediaHook.isComposing}
      composeProgress={mediaHook.composeProgress}
      audioPreview={mediaHook.audioPreview}
      isProcessingAudio={mediaHook.isProcessingAudio}
      contactSheet={mediaHook.contactSheet}
      onRefreshArchives={archiveHook.handleRefreshArchives}
      onRefreshMedia={() => void mediaHook.refreshProjectMedia(currentProject)}
      onComposeVideo={mediaHook.handleComposeVideo}
      onComposeImageVideo={mediaHook.handleComposeImageVideo}
      onCancelCompose={() => void mediaHook.handleCancelCompose()}
      onGenerateContactSheet={(proj, filename, opts) =>
        void mediaHook.handleGenerateContactSheet(proj, filename, opts)
      }
      onCloseContactSheet={mediaHook.handleCloseContactSheet}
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
      onSyncColabPlan={
        mediaHook.mediaProject === currentProject ? mediaHook.handleSaveColabPlan : undefined
      }
      colabNotice={mediaHook.colabNotice}
      onDismissColabNotice={mediaHook.dismissColabNotice}
      onReadArchive={archiveHook.handleReadArchive}
      onDeleteArchive={archiveHook.handleDeleteArchive}
      onOpenArchiveDir={archiveHook.handleOpenArchiveDir}
      onLoadPreviewToDraft={onLoadPreviewToDraft}
    />
  );
}
