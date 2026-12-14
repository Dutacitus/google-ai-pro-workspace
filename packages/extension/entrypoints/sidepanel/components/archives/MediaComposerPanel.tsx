import { useEffect, useMemo, useState, type MutableRefObject } from 'react';
import {
  ClipTrimRange,
  ColabComposePlan,
  ComposeImageVideoPayload,
  ComposeProgressEvent,
  ComposeVideoPayload,
  formatBytes,
  formatDuration,
  ProcessAudioPayload,
  ProjectMediaEntry,
  RecentDownloadCandidate,
  StorageStatus
} from '@workspace/shared';
import type { AudioPreviewState, ContactSheetState } from '../../hooks/useProjectMedia';
import { AudioToolsSection } from './AudioToolsSection';
import { AudioTrackSelectors } from './composer/AudioTrackSelectors';
import { ComposeOptionsRow } from './composer/ComposeOptionsRow';
import { ComposePresetBar } from './composer/ComposePresetBar';
import { ComposeProgressBox } from './composer/ComposeProgressBox';
import { ComposeSubmitButton } from './composer/ComposeSubmitButton';
import { ContactSheetModal } from './composer/ContactSheetModal';
import { EmptySelectionHint } from './composer/EmptySelectionHint';
import { HiddenMediaList } from './composer/HiddenMediaList';
import { ImportDrawer } from './composer/ImportDrawer';
import { OutputRecords } from './composer/OutputRecords';
import { SortableMediaList } from './composer/SortableMediaList';
import { SourceAssetList } from './composer/SourceAssetList';
import { useColabPlanSync } from './composer/useColabPlanSync';
import { useComposePresets } from './composer/useComposePresets';
import { useComposerSelection } from './composer/useComposerSelection';
import { useComposeSettings } from './composer/useComposeSettings';
import { ComposeTimelinePreview } from './ComposeTimelinePreview';
import {
  buildComposeOptions,
  buildImageTimelineSummary,
  buildVideoTimelineSummary
} from './media-helpers';
import { SubtitleTimelineDrawer } from './SubtitleTimelineDrawer';

interface MediaComposerPanelProps {
  currentProject: string;
  draft: string;
  media: ProjectMediaEntry[];
  hiddenMedia: ProjectMediaEntry[];
  recentDownloads: RecentDownloadCandidate[];
  storageStatus: StorageStatus | null;
  lastComposedOutput: { project: string; filename: string; sizeBytes: number } | null;
  isWorking: boolean;
  isComposing: boolean;
  composeProgress?: ComposeProgressEvent | null;
  audioPreview?: AudioPreviewState | null;
  isProcessingAudio?: boolean;
  contactSheet?: ContactSheetState | null;
  onComposeVideo: (payload: ComposeVideoPayload) => void;
  onComposeImageVideo: (payload: ComposeImageVideoPayload) => void;
  onCancelCompose?: () => void;
  onGenerateContactSheet?: (
    project: string,
    filename: string,
    opts?: { cols?: number; rows?: number; editable?: boolean }
  ) => void;
  onCloseContactSheet?: () => void;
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
  /** 持续写入当前合成设置，供「Colab AI 剪辑」读取 */
  colabPlanRef?: MutableRefObject<ColabComposePlan | undefined>;
  /** 云盘可用且素材已载入时传入：设置变化后同步给 Colab */
  onSyncColabPlan?: (project: string, plan: ColabComposePlan) => void;
  showEmptySelectionHint?: boolean;
  onDismissEmptySelectionHint?: () => void;
}

export function MediaComposerPanel({
  currentProject,
  draft,
  media,
  hiddenMedia,
  recentDownloads,
  storageStatus,
  lastComposedOutput,
  isWorking,
  isComposing,
  composeProgress,
  audioPreview,
  isProcessingAudio = false,
  contactSheet,
  onComposeVideo,
  onComposeImageVideo,
  onCancelCompose,
  onGenerateContactSheet,
  onCloseContactSheet,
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
  colabPlanRef,
  onSyncColabPlan,
  showEmptySelectionHint = false,
  onDismissEmptySelectionHint
}: MediaComposerPanelProps) {
  const [showImportDrawer, setShowImportDrawer] = useState(false);
  const [showSubtitleDrawer, setShowSubtitleDrawer] = useState(false);

  const {
    videos,
    slides,
    tracks,
    images,
    audios,
    outputs,
    composeMode,
    setComposeMode,
    subtitleText,
    setSubtitleText,
    clipTrims,
    setClipTrim,
    mutedVideos,
    toggleClipMute
  } = useComposerSelection(media, currentProject);
  const settings = useComposeSettings();
  const presets = useComposePresets();
  const { selectedVoiceover, selectedAudio, selectedVoiceoverDur, selectedBgmDur } = tracks;

  useEffect(() => {
    setShowSubtitleDrawer(false);
    setShowImportDrawer(false);
  }, [currentProject]);

  const fallbackAudioSec =
    (selectedVoiceoverDur && selectedVoiceoverDur > 0 ? selectedVoiceoverDur : undefined) ??
    (selectedBgmDur && selectedBgmDur > 0 ? selectedBgmDur : undefined);

  const { transition, crossfadeSec, secondsPerImageMode } = settings;
  const timelineSummary = useMemo(() => {
    if (composeMode === 'video' && videos.orderedNames.length > 0) {
      return buildVideoTimelineSummary(
        videos.selectedOrdered,
        videos.metaMap,
        transition,
        crossfadeSec,
        selectedVoiceoverDur,
        selectedBgmDur,
        clipTrims
      );
    }
    return buildImageTimelineSummary(
      slides.selectedOrdered,
      secondsPerImageMode,
      transition,
      crossfadeSec,
      selectedVoiceoverDur,
      selectedBgmDur
    );
  }, [
    clipTrims,
    composeMode,
    crossfadeSec,
    secondsPerImageMode,
    selectedBgmDur,
    selectedVoiceoverDur,
    slides.selectedOrdered,
    transition,
    videos.metaMap,
    videos.orderedNames.length,
    videos.selectedOrdered
  ]);

  const activeClipTrims = useMemo(() => {
    const out: Record<string, ClipTrimRange> = {};
    for (const name of videos.selectedOrdered) {
      if (clipTrims[name]) out[name] = clipTrims[name];
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }, [clipTrims, videos.selectedOrdered]);

  const activeMutedVideos = useMemo(() => {
    const out = videos.selectedOrdered.filter((name) => mutedVideos.has(name));
    return out.length > 0 ? out : undefined;
  }, [mutedVideos, videos.selectedOrdered]);

  // 项目里还没有任何视频时不带计划，笔记本按云盘目录内容合成（或引导上传）
  const hasProjectVideo = [...media, ...hiddenMedia].some(
    (m) => m.kind === 'video' && !m.isOutput
  );
  const colabPlan: ColabComposePlan | undefined = hasProjectVideo
    ? {
        videoFilenames: videos.selectedOrdered,
        ...(activeClipTrims ? { clipTrims: activeClipTrims } : {}),
        ...(activeMutedVideos ? { mutedVideos: activeMutedVideos } : {}),
        ...buildComposeOptions({
          ...settings,
          audioFilename: selectedAudio,
          voiceoverFilename: selectedVoiceover,
          subtitleText
        })
      }
    : undefined;
  useEffect(() => {
    if (!colabPlanRef) return;
    colabPlanRef.current = colabPlan;
    return () => {
      colabPlanRef.current = undefined;
    };
  });
  useColabPlanSync(currentProject, colabPlan, onSyncColabPlan);

  const hiddenVideoNames = hiddenMedia
    .filter((m) => m.kind === 'video' && !m.isOutput)
    .map((m) => m.filename);
  const nothingSelected = hasProjectVideo && videos.selectedOrdered.length === 0;
  useEffect(() => {
    if (showEmptySelectionHint && !nothingSelected) onDismissEmptySelectionHint?.();
  }, [showEmptySelectionHint, nothingSelected, onDismissEmptySelectionHint]);

  const latestOutputFilename =
    lastComposedOutput?.project === currentProject
      ? lastComposedOutput.filename
      : outputs[0]?.filename ?? null;

  const showLiveProgress = isComposing || Boolean(composeProgress?.active);
  const progressPct = Math.min(100, Math.max(0, composeProgress?.percent ?? 0));
  const hasVisuals = videos.orderedNames.length > 0 || slides.orderedNames.length > 0;

  const audioTools = (
    <AudioToolsSection
      currentProject={currentProject}
      audios={audios}
      audioPreview={audioPreview}
      isProcessingAudio={isProcessingAudio}
      onLoadAudioPreview={onLoadAudioPreview}
      onCloseAudioPreview={onCloseAudioPreview}
      onProcessAudio={onProcessAudio}
    />
  );

  return (
    <div className="sp-card" style={{ marginBottom: 11 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 5,
          marginBottom: 7
        }}
      >
        <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
          本机一键视频合成 · {currentProject}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            disabled={isWorking}
            onClick={() => {
              const next = !showImportDrawer;
              setShowImportDrawer(next);
              if (next) onScanRecentDownloads();
            }}
            className={`sp-btn sp-btn-icon ${showImportDrawer ? 'sp-btn-primary' : ''}`}
            title="扫描浏览器「下载」目录近 72 小时的媒体文件并导入当前项目"
          >
            + 从下载导入
          </button>
          {latestOutputFilename && (
            <button
              type="button"
              onClick={() => onOpenArchiveFile(currentProject, latestOutputFilename)}
              className="sp-btn sp-btn-primary sp-btn-icon"
              title={`播放最新成片：${latestOutputFilename}`}
            >
              ▶ 播放成片
            </button>
          )}
        </div>
      </div>

      {showEmptySelectionHint && nothingSelected && (
        <EmptySelectionHint
          hiddenVideoCount={hiddenVideoNames.length}
          visibleVideoCount={videos.orderedNames.length}
          onSelectAll={videos.toggleAll}
          onRestoreAll={() => {
            videos.reselect(hiddenVideoNames);
            onRestoreHiddenMedia(currentProject);
          }}
          onDismiss={() => onDismissEmptySelectionHint?.()}
        />
      )}

      {showImportDrawer && (
        <ImportDrawer
          recentDownloads={recentDownloads}
          isWorking={isWorking}
          onScanRecentDownloads={onScanRecentDownloads}
          onImportDownload={onImportDownload}
        />
      )}

      {videos.orderedNames.length > 0 && slides.orderedNames.length > 0 && (
        <div style={{ display: 'flex', gap: 5, marginBottom: 7 }}>
          <button
            type="button"
            onClick={() => setComposeMode('video')}
            className={`sp-btn ${composeMode === 'video' ? 'sp-btn-primary' : 'sp-btn-ghost'}`}
            style={{ flex: 1, fontSize: 11, padding: '4px 6px' }}
          >
            🎬 视频拼接 ({videos.orderedNames.length})
          </button>
          <button
            type="button"
            onClick={() => setComposeMode('image')}
            className={`sp-btn ${composeMode === 'image' ? 'sp-btn-primary' : 'sp-btn-ghost'}`}
            style={{ flex: 1, fontSize: 11, padding: '4px 6px' }}
          >
            🖼 图文/播客成片 ({slides.orderedNames.length})
          </button>
        </div>
      )}

      {videos.orderedNames.length === 0 && slides.orderedNames.length === 0 ? (
        <div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.45, marginBottom: 6 }}>
          {hiddenMedia.length > 0
            ? '当前合成列表已清空（本地原文件均已保留），可在下方「已移出列表的素材」随时恢复。'
            : '当前项目暂无视频或图片素材。在 Flow / Whisk 生成并下载，或到 AI Studio / Gemini Notebook 生成音频后，素材会自动归集到这里。'}
        </div>
      ) : (
        <div>
          {composeMode === 'video' && videos.orderedNames.length > 0 ? (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 10,
                  color: 'var(--text-dim)',
                  marginBottom: 5
                }}
              >
                <button
                  type="button"
                  onClick={videos.toggleAll}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                >
                  {videos.allSelected ? '全不选' : '全选'}
                </button>
                <span>
                  已选 {videos.selectedOrdered.length}/{videos.orderedNames.length} 段 ·{' '}
                  {timelineSummary !== null
                    ? `约 ${formatDuration(timelineSummary.totalDurationSec)} · `
                    : ''}
                  {formatBytes(videos.selectedBytes)}
                </span>
              </div>

              <SortableMediaList
                currentProject={currentProject}
                names={videos.orderedNames}
                selectedSet={videos.selected}
                metaMap={videos.metaMap}
                setOrder={videos.setOrderedNames}
                setSelected={videos.setSelected}
                previewTitle="播放预览"
                isWorking={isWorking}
                clipTrims={clipTrims}
                mutedVideos={mutedVideos}
                onToggleMute={toggleClipMute}
                onInspectFrames={
                  onGenerateContactSheet
                    ? (filename) =>
                        onGenerateContactSheet(currentProject, filename, {
                          cols: 4,
                          rows: 3,
                          editable: true
                        })
                    : undefined
                }
                onOpenArchiveFile={onOpenArchiveFile}
                onRevealArchiveFile={onRevealArchiveFile}
                onHideMedia={onHideMedia}
              />
            </>
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 10,
                  color: 'var(--text-dim)',
                  marginBottom: 5
                }}
              >
                <button
                  type="button"
                  onClick={slides.toggleAll}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                >
                  {slides.allSelected ? '全不选' : '全选'}
                </button>
                <span>
                  已选 {slides.selectedOrdered.length}/{slides.orderedNames.length} 张图片 ·{' '}
                  {formatBytes(slides.selectedBytes)}
                </span>
              </div>

              <SortableMediaList
                currentProject={currentProject}
                names={slides.orderedNames}
                selectedSet={slides.selected}
                metaMap={slides.metaMap}
                setOrder={slides.setOrderedNames}
                setSelected={slides.setSelected}
                previewTitle="预览图片"
                onOpenArchiveFile={onOpenArchiveFile}
                onRevealArchiveFile={onRevealArchiveFile}
                onHideMedia={onHideMedia}
              />
            </>
          )}

          <AudioTrackSelectors
            currentProject={currentProject}
            audios={audios}
            selectedVoiceover={selectedVoiceover}
            setSelectedVoiceover={tracks.setSelectedVoiceover}
            selectedAudio={selectedAudio}
            setSelectedAudio={tracks.setSelectedAudio}
            bgmVolumePct={settings.bgmVolumePct}
            setBgmVolumePct={settings.setBgmVolumePct}
            onLoadAudioPreview={onLoadAudioPreview}
            onOpenArchiveFile={onOpenArchiveFile}
            onOpenVoiceoverTool={onOpenVoiceoverTool}
          />

          {audioTools}

          <ComposePresetBar settings={settings} presets={presets} />

          <ComposeOptionsRow composeMode={composeMode} settings={settings} />

          {/* 分段时间轴预览 */}
          <ComposeTimelinePreview
            timeline={timelineSummary}
            mode={composeMode}
            hasVoiceover={Boolean(selectedVoiceover)}
            hasBgm={Boolean(selectedAudio)}
          />

          {/* 字幕烧录与多段校对抽屉 */}
          <SubtitleTimelineDrawer
            open={showSubtitleDrawer}
            onToggleOpen={() => setShowSubtitleDrawer((v) => !v)}
            subtitleText={subtitleText}
            onChangeSubtitleText={setSubtitleText}
            draft={draft}
            estimatedTotalSec={timelineSummary?.totalDurationSec ?? fallbackAudioSec ?? 12}
          />

          {showLiveProgress && (
            <ComposeProgressBox
              composeProgress={composeProgress}
              progressPct={progressPct}
              onCancelCompose={onCancelCompose}
            />
          )}

          <ComposeSubmitButton
            currentProject={currentProject}
            composeMode={
              composeMode === 'video' && videos.orderedNames.length > 0 ? 'video' : 'image'
            }
            videoNames={videos.selectedOrdered}
            imageNames={slides.selectedOrdered}
            voiceoverFilename={selectedVoiceover}
            audioFilename={selectedAudio}
            subtitleText={subtitleText}
            settings={settings}
            clipTrims={activeClipTrims}
            mutedVideos={activeMutedVideos}
            totalDurationSec={timelineSummary?.totalDurationSec}
            progressPct={progressPct}
            isComposing={isComposing}
            disabled={isWorking || storageStatus?.ffmpegAvailable === false}
            onComposeVideo={onComposeVideo}
            onComposeImageVideo={onComposeImageVideo}
          />

          {storageStatus?.ffmpegAvailable === false && (
            <div style={{ fontSize: 10, color: 'var(--amber)', marginTop: 6 }}>
              未检测到本机 ffmpeg，可使用右上角「Colab AI 剪辑」在云端完成合成。
            </div>
          )}
        </div>
      )}

      {/* 纯音频项目中也展示音频试听/裁剪工作室 */}
      {!hasVisuals && audios.length > 0 && audioTools}

      {contactSheet && contactSheet.project === currentProject && onCloseContactSheet && (
        <ContactSheetModal
          sheet={contactSheet}
          currentTrim={clipTrims[contactSheet.filename]}
          onUpdateTrim={setClipTrim}
          onOpenArchiveFile={onOpenArchiveFile}
          onClose={onCloseContactSheet}
        />
      )}

      <OutputRecords
        currentProject={currentProject}
        outputs={outputs}
        isWorking={isWorking}
        onInspectOutputFrames={
          onGenerateContactSheet
            ? (proj, filename) =>
                onGenerateContactSheet(proj, filename, { cols: 3, rows: 3, editable: false })
            : undefined
        }
        onOpenArchiveFile={onOpenArchiveFile}
        onRevealArchiveFile={onRevealArchiveFile}
        onHideMedia={onHideMedia}
      />

      <SourceAssetList
        currentProject={currentProject}
        images={images}
        audios={audios}
        onLoadAudioPreview={onLoadAudioPreview}
        onOpenArchiveFile={onOpenArchiveFile}
        onRevealArchiveFile={onRevealArchiveFile}
        onHideMedia={onHideMedia}
      />

      <HiddenMediaList
        currentProject={currentProject}
        hiddenMedia={hiddenMedia}
        onRestoreHiddenMedia={onRestoreHiddenMedia}
        onRevealArchiveFile={onRevealArchiveFile}
      />
    </div>
  );
}
