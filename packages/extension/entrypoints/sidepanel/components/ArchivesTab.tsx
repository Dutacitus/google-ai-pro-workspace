import { useRef } from 'react';
import {
  ArchiveFileEntry,
  ColabComposePlan,
  ComposeImageVideoPayload,
  ComposeProgressEvent,
  ComposeVideoPayload,
  CreditHistoryEntry,
  ProcessAudioPayload,
  ProjectMediaEntry,
  RecentDownloadCandidate,
  StorageStatus,
  ToolConfig
} from '@workspace/shared';
import type { AudioPreviewState } from '../hooks/useProjectMedia';
import { ArchiveFilesSection } from './archives/ArchiveFilesSection';
import { MediaComposerPanel } from './archives/MediaComposerPanel';

export {
  formatMediaDetails,
  isLikelyVoiceover,
  moveNameInList,
  syncNameListOrder,
  syncNameSelection,
  toggleNameInSet
} from './archives/media-helpers';

export interface ArchivesTabProps {
  currentProject: string;
  draft: string;
  files: ArchiveFileEntry[];
  media: ProjectMediaEntry[];
  hiddenMedia: ProjectMediaEntry[];
  recentDownloads: RecentDownloadCandidate[];
  storageStatus: StorageStatus | null;
  lastComposedOutput: { project: string; filename: string; sizeBytes: number } | null;
  previewText: string;
  previewTarget: ArchiveFileEntry | null;
  creditHistory: CreditHistoryEntry[];
  tools: ToolConfig[];
  isWorking: boolean;
  isComposing?: boolean;
  composeProgress?: ComposeProgressEvent | null;
  audioPreview?: AudioPreviewState | null;
  isProcessingAudio?: boolean;
  onRefreshArchives: () => void;
  onRefreshMedia: () => void;
  onComposeVideo: (payload: ComposeVideoPayload) => void;
  onComposeImageVideo: (payload: ComposeImageVideoPayload) => void;
  onCancelCompose?: () => void;
  onLoadAudioPreview?: (project: string, filename: string) => void;
  onCloseAudioPreview?: () => void;
  onProcessAudio?: (payload: ProcessAudioPayload) => void;
  onOpenVoiceoverTool: () => void;
  onOpenArchiveFile: (project: string, filename: string) => void;
  onRevealArchiveFile: (project: string, filename: string) => void;
  onHideMedia: (project: string, filename: string) => void;
  onRestoreHiddenMedia: (project: string, filename?: string) => void;
  onScanRecentDownloads: () => void;
  onImportDownload: (sourcePath: string, moveFile: boolean) => void;
  onOpenColabComposer: (plan?: ColabComposePlan) => void;
  colabNotice?: { project: string; message: string } | null;
  onDismissColabNotice?: () => void;
  onReadArchive: (entry: ArchiveFileEntry) => void;
  onDeleteArchive: (entry: ArchiveFileEntry) => void;
  onOpenArchiveDir: (project?: string) => void;
  onLoadPreviewToDraft: (content: string) => void;
}

export function ArchivesTab({
  currentProject,
  draft,
  files,
  media,
  hiddenMedia,
  recentDownloads,
  storageStatus,
  lastComposedOutput,
  previewText,
  previewTarget,
  creditHistory,
  tools,
  isWorking,
  isComposing = false,
  composeProgress,
  audioPreview,
  isProcessingAudio = false,
  onRefreshArchives,
  onRefreshMedia,
  onComposeVideo,
  onComposeImageVideo,
  onCancelCompose,
  onLoadAudioPreview,
  onCloseAudioPreview,
  onProcessAudio,
  onOpenVoiceoverTool,
  onOpenArchiveFile,
  onRevealArchiveFile,
  onHideMedia,
  onRestoreHiddenMedia,
  onScanRecentDownloads,
  onImportDownload,
  onOpenColabComposer,
  colabNotice,
  onDismissColabNotice,
  onReadArchive,
  onDeleteArchive,
  onOpenArchiveDir,
  onLoadPreviewToDraft
}: ArchivesTabProps) {
  const colabPlanRef = useRef<ColabComposePlan | undefined>(undefined);
  const storagePill = storageStatus?.syncEnabled
    ? storageStatus.driveRunning
      ? { label: '☁ Google 云盘', cls: 'status-pill status-pill-ok' }
      : { label: '⚠ 云盘未运行·本地', cls: 'status-pill status-pill-warn' }
    : { label: '💾 本地目录', cls: 'status-pill status-pill-muted' };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 5,
          marginBottom: 8
        }}
      >
        <span className={storagePill.cls} title={storageStatus?.activeDir || ''}>
          {storagePill.label}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            onClick={() => onOpenArchiveDir(currentProject)}
            className="sp-btn"
            title="在访达中打开当前项目目录"
          >
            访达
          </button>
          <button
            type="button"
            onClick={() => onOpenColabComposer(colabPlanRef.current)}
            disabled={isWorking}
            className="sp-btn sp-btn-primary"
            title={`按当前勾选、顺序和配乐生成「${currentProject}」的剪辑 Notebook 并打开 Google Colab`}
          >
            Colab AI 剪辑
          </button>
          <button
            type="button"
            aria-label="刷新项目素材与文本归档"
            disabled={isWorking}
            onClick={() => {
              onRefreshArchives();
              onRefreshMedia();
            }}
            className="sp-btn"
            title="刷新项目素材与文本归档"
          >
            ↻
          </button>
        </div>
      </div>

      {colabNotice && colabNotice.project === currentProject && (
        <div
          role="status"
          className="sp-card"
          style={{ fontSize: 11, lineHeight: 1.5, marginBottom: 8, wordBreak: 'break-all' }}
        >
          <div>{colabNotice.message}</div>
          <button
            type="button"
            onClick={onDismissColabNotice}
            className="sp-btn sp-btn-ghost sp-btn-icon"
            style={{ marginTop: 4 }}
          >
            知道了
          </button>
        </div>
      )}

      <MediaComposerPanel
        currentProject={currentProject}
        draft={draft}
        media={media}
        hiddenMedia={hiddenMedia}
        recentDownloads={recentDownloads}
        storageStatus={storageStatus}
        lastComposedOutput={lastComposedOutput}
        isWorking={isWorking}
        isComposing={isComposing}
        composeProgress={composeProgress}
        audioPreview={audioPreview}
        isProcessingAudio={isProcessingAudio}
        onComposeVideo={onComposeVideo}
        onComposeImageVideo={onComposeImageVideo}
        onCancelCompose={onCancelCompose}
        onLoadAudioPreview={onLoadAudioPreview}
        onCloseAudioPreview={onCloseAudioPreview}
        onProcessAudio={onProcessAudio}
        onOpenVoiceoverTool={onOpenVoiceoverTool}
        onOpenArchiveFile={onOpenArchiveFile}
        onRevealArchiveFile={onRevealArchiveFile}
        onHideMedia={onHideMedia}
        onRestoreHiddenMedia={onRestoreHiddenMedia}
        onScanRecentDownloads={onScanRecentDownloads}
        onImportDownload={onImportDownload}
        colabPlanRef={colabPlanRef}
      />

      <ArchiveFilesSection
        currentProject={currentProject}
        files={files}
        previewText={previewText}
        previewTarget={previewTarget}
        creditHistory={creditHistory}
        tools={tools}
        isWorking={isWorking}
        onReadArchive={onReadArchive}
        onDeleteArchive={onDeleteArchive}
        onRevealArchiveFile={onRevealArchiveFile}
        onLoadPreviewToDraft={onLoadPreviewToDraft}
      />
    </div>
  );
}
