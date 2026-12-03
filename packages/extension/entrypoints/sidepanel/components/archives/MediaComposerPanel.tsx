import { useEffect, useMemo, useRef, useState } from 'react';
import {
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
import type { AudioPreviewState } from '../../hooks/useProjectMedia';
import { AudioToolsSection } from './AudioToolsSection';
import { ComposeTimelinePreview } from './ComposeTimelinePreview';
import {
  AspectRatioOption,
  buildImageTimelineSummary,
  buildVideoTimelineSummary,
  BUILTIN_COMPOSE_PRESETS,
  ComposeExportPreset,
  ComposeMode,
  formatMediaDetails,
  isLikelyVoiceover,
  moveNameInList,
  sanitizeCustomComposePresets,
  syncNameListOrder,
  syncNameSelection,
  toggleNameInSet,
  TransitionOption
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
  onImportDownload
}: MediaComposerPanelProps) {
  const [showImportDrawer, setShowImportDrawer] = useState(false);
  const [showExtraMedia, setShowExtraMedia] = useState(false);
  const [showHiddenMedia, setShowHiddenMedia] = useState(false);
  const [showSubtitleDrawer, setShowSubtitleDrawer] = useState(false);

  const [composeMode, setComposeMode] = useState<ComposeMode>('video');
  const [orderedVideoNames, setOrderedVideoNames] = useState<string[]>([]);
  const [selectedVideos, setSelectedVideos] = useState<Set<string>>(() => new Set());
  const [orderedImageNames, setOrderedImageNames] = useState<string[]>([]);
  const [selectedImages, setSelectedImages] = useState<Set<string>>(() => new Set());
  const [secondsPerImageMode, setSecondsPerImageMode] = useState<'auto' | '3' | '5' | '8'>('auto');

  const [selectedVoiceover, setSelectedVoiceover] = useState<string>('');
  const [selectedAudio, setSelectedAudio] = useState<string>('');
  const [bgmVolumePct, setBgmVolumePct] = useState(45);
  const [transition, setTransition] = useState<TransitionOption>('fade');
  const [crossfadeSec, setCrossfadeSec] = useState<number>(0.6);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('original');
  const [subtitleText, setSubtitleText] = useState('');
  const [customPresets, setCustomPresets] = useState<ComposeExportPreset[]>([]);
  const [showSavePreset, setShowSavePreset] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState('');

  useEffect(() => {
    try {
      chrome?.storage?.local?.get?.('composeExportPresets', (res) => {
        if (res?.composeExportPresets) {
          setCustomPresets(sanitizeCustomComposePresets(res.composeExportPresets));
        }
      });
    } catch {
      // 忽略测试环境无 chrome.storage 的情况
    }
    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName?: string
    ) => {
      if (areaName && areaName !== 'local') return;
      if ('composeExportPresets' in changes) {
        setCustomPresets(sanitizeCustomComposePresets(changes.composeExportPresets?.newValue));
      }
    };
    try {
      chrome?.storage?.onChanged?.addListener?.(onStorageChange);
    } catch {
      // 忽略测试环境无 chrome.storage.onChanged 的情况
    }
    return () => {
      try {
        chrome?.storage?.onChanged?.removeListener?.(onStorageChange);
      } catch {
        // 忽略清理期间受限情况
      }
    };
  }, []);

  const knownVideosRef = useRef<Set<string>>(new Set());
  const knownImagesRef = useRef<Set<string>>(new Set());
  const knownAudiosRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    knownVideosRef.current = new Set();
    knownImagesRef.current = new Set();
    knownAudiosRef.current = new Set();
    setOrderedVideoNames([]);
    setSelectedVideos(new Set());
    setOrderedImageNames([]);
    setSelectedImages(new Set());
    setSelectedVoiceover('');
    setSelectedAudio('');
    setSubtitleText('');
    setShowSubtitleDrawer(false);
    setShowHiddenMedia(false);
    setShowImportDrawer(false);
  }, [currentProject]);

  const rawVideos = useMemo(
    () => media.filter((m) => m.kind === 'video' && !m.isOutput),
    [media]
  );
  const videoMetaMap = useMemo(() => {
    const map = new Map<string, ProjectMediaEntry>();
    for (const v of rawVideos) map.set(v.filename, v);
    return map;
  }, [rawVideos]);

  const audios = useMemo(() => media.filter((m) => m.kind === 'audio'), [media]);
  const images = useMemo(() => media.filter((m) => m.kind === 'image'), [media]);
  const imageMetaMap = useMemo(() => {
    const map = new Map<string, ProjectMediaEntry>();
    for (const img of images) map.set(img.filename, img);
    return map;
  }, [images]);
  const outputs = useMemo(
    () =>
      media
        .filter((m) => m.kind === 'video' && m.isOutput)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [media]
  );

  useEffect(() => {
    const rawNames = rawVideos.map((v) => v.filename);
    const rawSet = new Set(rawNames);
    const prevKnown = knownVideosRef.current;
    setOrderedVideoNames((prev) => syncNameListOrder(prev, rawNames));
    setSelectedVideos((prev) => syncNameSelection(prev, rawNames, prevKnown));
    knownVideosRef.current = rawSet;
  }, [rawVideos]);

  useEffect(() => {
    const rawNames = images.map((img) => img.filename);
    const rawSet = new Set(rawNames);
    const prevKnown = knownImagesRef.current;
    setOrderedImageNames((prev) => syncNameListOrder(prev, rawNames));
    setSelectedImages((prev) => syncNameSelection(prev, rawNames, prevKnown));
    knownImagesRef.current = rawSet;
  }, [images]);

  useEffect(() => {
    if (rawVideos.length === 0 && images.length > 0) {
      setComposeMode('image');
    } else if (rawVideos.length > 0 && images.length === 0) {
      setComposeMode('video');
    }
  }, [rawVideos.length, images.length]);

  useEffect(() => {
    const audioNames = new Set(audios.map((a) => a.filename));
    const prevKnown = knownAudiosRef.current;

    setSelectedVoiceover((prev) => {
      if (prev && audioNames.has(prev)) return prev;
      const firstVoiceover = audios.find((a) => isLikelyVoiceover(a.filename));
      return firstVoiceover?.filename ?? '';
    });

    setSelectedAudio((prev) => {
      if (prev && audioNames.has(prev)) return prev;
      const newBgm = audios.find(
        (a) => !prevKnown.has(a.filename) && !isLikelyVoiceover(a.filename)
      );
      if (newBgm) return newBgm.filename;
      const firstBgm = audios.find((a) => !isLikelyVoiceover(a.filename));
      return firstBgm?.filename ?? '';
    });

    knownAudiosRef.current = audioNames;
  }, [audios]);

  const selectedOrderedVideos = orderedVideoNames.filter((name) => selectedVideos.has(name));
  const selectedTotalBytes = selectedOrderedVideos.reduce(
    (sum, name) => sum + (videoMetaMap.get(name)?.sizeBytes ?? 0),
    0
  );
  const allVideosSelected =
    orderedVideoNames.length > 0 && selectedOrderedVideos.length === orderedVideoNames.length;

  const selectedOrderedImages = orderedImageNames.filter((name) => selectedImages.has(name));
  const selectedImageBytes = selectedOrderedImages.reduce(
    (sum, name) => sum + (imageMetaMap.get(name)?.sizeBytes ?? 0),
    0
  );
  const allImagesSelected =
    orderedImageNames.length > 0 && selectedOrderedImages.length === orderedImageNames.length;

  const selectedVoiceoverDur = useMemo(
    () => audios.find((a) => a.filename === selectedVoiceover)?.durationSec,
    [audios, selectedVoiceover]
  );
  const selectedBgmDur = useMemo(
    () => audios.find((a) => a.filename === selectedAudio)?.durationSec,
    [audios, selectedAudio]
  );
  const fallbackAudioSec =
    (selectedVoiceoverDur && selectedVoiceoverDur > 0 ? selectedVoiceoverDur : undefined) ??
    (selectedBgmDur && selectedBgmDur > 0 ? selectedBgmDur : undefined);

  const timelineSummary = useMemo(() => {
    if (composeMode === 'video' && orderedVideoNames.length > 0) {
      return buildVideoTimelineSummary(
        selectedOrderedVideos,
        videoMetaMap,
        transition,
        crossfadeSec,
        selectedVoiceoverDur,
        selectedBgmDur
      );
    }
    return buildImageTimelineSummary(
      selectedOrderedImages,
      secondsPerImageMode,
      transition,
      crossfadeSec,
      selectedVoiceoverDur,
      selectedBgmDur
    );
  }, [
    composeMode,
    crossfadeSec,
    orderedVideoNames.length,
    secondsPerImageMode,
    selectedBgmDur,
    selectedOrderedImages,
    selectedOrderedVideos,
    selectedVoiceoverDur,
    transition,
    videoMetaMap
  ]);

  const allComposePresets = useMemo(
    () => [...BUILTIN_COMPOSE_PRESETS, ...customPresets],
    [customPresets]
  );

  const applyExportPreset = (preset: ComposeExportPreset) => {
    setAspectRatio(preset.aspectRatio);
    setTransition(preset.transition);
    setCrossfadeSec(preset.crossfadeSec);
    setBgmVolumePct(preset.bgmVolumePct);
  };

  const persistCustomPresets = (next: ComposeExportPreset[]) => {
    setCustomPresets(next);
    try {
      chrome?.storage?.local?.set?.({ composeExportPresets: next });
    } catch {
      // 忽略受限环境写入
    }
  };

  const handleSaveCustomPreset = () => {
    const clean = presetNameDraft.trim().slice(0, 30);
    if (!clean) return;
    const entry: ComposeExportPreset = {
      id: `custom-preset-${Date.now()}`,
      name: clean,
      aspectRatio,
      transition,
      crossfadeSec,
      bgmVolumePct,
      isCustom: true
    };
    const next = [entry, ...customPresets.filter((p) => p.name !== clean)].slice(0, 12);
    persistCustomPresets(next);
    setPresetNameDraft('');
    setShowSavePreset(false);
  };

  const handleDeleteCustomPreset = (id: string) => {
    persistCustomPresets(customPresets.filter((p) => p.id !== id));
  };

  const latestOutputFilename =
    lastComposedOutput?.project === currentProject
      ? lastComposedOutput.filename
      : outputs[0]?.filename ?? null;

  const renderSortableComposerRows = (
    names: string[],
    selectedSet: Set<string>,
    metaMap: Map<string, ProjectMediaEntry>,
    setOrder: React.Dispatch<React.SetStateAction<string[]>>,
    setSelected: React.Dispatch<React.SetStateAction<Set<string>>>,
    previewTitle: string
  ) => (
    <div style={{ maxHeight: 150, overflowY: 'auto', marginBottom: 7 }}>
      {names.map((name, idx) => {
        const entry = metaMap.get(name);
        return (
          <div key={name} className="media-composer-row">
            <label>
              <input
                type="checkbox"
                checked={selectedSet.has(name)}
                onChange={() => setSelected((prev) => toggleNameInSet(prev, name))}
              />
              <span className="media-composer-name" title={name}>
                {idx + 1}. {name}
              </span>
              {entry && (
                <span style={{ fontSize: 9, color: 'var(--text-dim)', flexShrink: 0 }}>
                  {formatMediaDetails(entry)}
                </span>
              )}
            </label>
            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
              <button
                type="button"
                aria-label={`${previewTitle} ${name}`}
                onClick={() => onOpenArchiveFile(currentProject, name)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title={previewTitle}
              >
                ▶
              </button>
              <button
                type="button"
                aria-label={`在访达中定位 ${name}`}
                onClick={() => onRevealArchiveFile(currentProject, name)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="在访达中定位"
              >
                📂
              </button>
              <button
                type="button"
                aria-label={`上移素材 ${name}`}
                disabled={idx === 0}
                onClick={() => setOrder((prev) => moveNameInList(prev, name, -1))}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`下移素材 ${name}`}
                disabled={idx === names.length - 1}
                onClick={() => setOrder((prev) => moveNameInList(prev, name, 1))}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                ↓
              </button>
              <button
                type="button"
                aria-label={`从当前列表移出 ${name}`}
                onClick={() => onHideMedia(currentProject, name)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="从当前列表移出（保留本地原文件）"
              >
                ×
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  const showLiveProgress = isComposing || Boolean(composeProgress?.active);
  const progressPct = Math.min(100, Math.max(0, composeProgress?.percent ?? 0));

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

      {showImportDrawer && (
        <div className="import-drawer">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 5,
              fontSize: 11,
              color: 'var(--text-muted)'
            }}
          >
            <span>最近下载的可导入素材 ({recentDownloads.length})</span>
            <button
              type="button"
              disabled={isWorking}
              onClick={onScanRecentDownloads}
              className="sp-btn sp-btn-ghost sp-btn-icon"
            >
              重新扫描
            </button>
          </div>
          {recentDownloads.length === 0 ? (
            <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>
              下载目录近 72 小时暂无未归集的视频 / 音频 / 图片文件。
            </div>
          ) : (
            <div style={{ maxHeight: 110, overflowY: 'auto' }}>
              {recentDownloads.map((item) => (
                <div key={item.path} className="media-composer-row">
                  <span className="media-composer-name" style={{ flex: 1 }} title={item.path}>
                    {item.kind === 'audio' ? '🎵 ' : item.kind === 'image' ? '🖼 ' : '🎬 '}
                    {item.filename} ({formatBytes(item.sizeBytes)})
                  </span>
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => onImportDownload(item.path, false)}
                    className="sp-btn sp-btn-green sp-btn-icon"
                  >
                    导入
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {orderedVideoNames.length > 0 && orderedImageNames.length > 0 && (
        <div style={{ display: 'flex', gap: 5, marginBottom: 7 }}>
          <button
            type="button"
            onClick={() => setComposeMode('video')}
            className={`sp-btn ${composeMode === 'video' ? 'sp-btn-primary' : 'sp-btn-ghost'}`}
            style={{ flex: 1, fontSize: 11, padding: '4px 6px' }}
          >
            🎬 视频拼接 ({orderedVideoNames.length})
          </button>
          <button
            type="button"
            onClick={() => setComposeMode('image')}
            className={`sp-btn ${composeMode === 'image' ? 'sp-btn-primary' : 'sp-btn-ghost'}`}
            style={{ flex: 1, fontSize: 11, padding: '4px 6px' }}
          >
            🖼 图文/播客成片 ({orderedImageNames.length})
          </button>
        </div>
      )}

      {orderedVideoNames.length === 0 && orderedImageNames.length === 0 ? (
        <div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.45, marginBottom: 6 }}>
          {hiddenMedia.length > 0
            ? '当前合成列表已清空（本地原文件均已保留），可在下方「已移出列表的素材」随时恢复。'
            : '当前项目暂无视频或图片素材。在 Flow / Whisk 生成并下载，或到 AI Studio / NotebookLM 生成音频后，素材会自动归集到这里。'}
        </div>
      ) : (
        <div>
          {composeMode === 'video' && orderedVideoNames.length > 0 ? (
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
                  onClick={() =>
                    setSelectedVideos(allVideosSelected ? new Set() : new Set(orderedVideoNames))
                  }
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                >
                  {allVideosSelected ? '全不选' : '全选'}
                </button>
                <span>
                  已选 {selectedOrderedVideos.length}/{orderedVideoNames.length} 段 ·{' '}
                  {timelineSummary !== null
                    ? `约 ${formatDuration(timelineSummary.totalDurationSec)} · `
                    : ''}
                  {formatBytes(selectedTotalBytes)}
                </span>
              </div>

              {renderSortableComposerRows(
                orderedVideoNames,
                selectedVideos,
                videoMetaMap,
                setOrderedVideoNames,
                setSelectedVideos,
                '播放预览'
              )}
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
                  onClick={() =>
                    setSelectedImages(allImagesSelected ? new Set() : new Set(orderedImageNames))
                  }
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                >
                  {allImagesSelected ? '全不选' : '全选'}
                </button>
                <span>
                  已选 {selectedOrderedImages.length}/{orderedImageNames.length} 张图片 ·{' '}
                  {formatBytes(selectedImageBytes)}
                </span>
              </div>

              {renderSortableComposerRows(
                orderedImageNames,
                selectedImages,
                imageMetaMap,
                setOrderedImageNames,
                setSelectedImages,
                '预览图片'
              )}
            </>
          )}

          {/* 旁白轨 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>旁白：</span>
            <select
              className="sp-select"
              value={selectedVoiceover}
              onChange={(e) => setSelectedVoiceover(e.target.value)}
              style={{ flex: 1, padding: '4px 6px', fontSize: 11 }}
            >
              <option value="">无旁白</option>
              {audios.map((a) => (
                <option key={a.filename} value={a.filename}>
                  {a.filename} ({formatMediaDetails(a)})
                </option>
              ))}
            </select>
            {selectedVoiceover && onLoadAudioPreview && (
              <button
                type="button"
                aria-label={`页内试听旁白 ${selectedVoiceover}`}
                onClick={() => onLoadAudioPreview(currentProject, selectedVoiceover)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="扩展内试听所选旁白"
              >
                🎧
              </button>
            )}
            {selectedVoiceover && (
              <button
                type="button"
                aria-label={`用系统播放器打开旁白 ${selectedVoiceover}`}
                onClick={() => onOpenArchiveFile(currentProject, selectedVoiceover)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="用本机默认播放器试听"
              >
                ▶
              </button>
            )}
            <button
              type="button"
              onClick={onOpenVoiceoverTool}
              className="sp-btn sp-btn-icon"
              title="打开 Google AI Studio 免费语音合成页面，下载音频后自动归集至此"
            >
              🎙 免费配音
            </button>
          </div>

          {/* 配乐选择 + 试听 + 音量滑块 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>配乐：</span>
            <select
              className="sp-select"
              value={selectedAudio}
              onChange={(e) => setSelectedAudio(e.target.value)}
              style={{ flex: 1, padding: '4px 6px', fontSize: 11 }}
            >
              <option value="">无配乐</option>
              {audios.map((a) => (
                <option key={a.filename} value={a.filename}>
                  {a.filename} ({formatMediaDetails(a)})
                </option>
              ))}
            </select>
            {selectedAudio && onLoadAudioPreview && (
              <button
                type="button"
                aria-label={`页内试听配乐 ${selectedAudio}`}
                onClick={() => onLoadAudioPreview(currentProject, selectedAudio)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="扩展内试听所选配乐"
              >
                🎧
              </button>
            )}
            {selectedAudio && (
              <button
                type="button"
                aria-label={`用系统播放器打开配乐 ${selectedAudio}`}
                onClick={() => onOpenArchiveFile(currentProject, selectedAudio)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="用本机默认播放器试听"
              >
                ▶
              </button>
            )}
          </div>

          {selectedAudio && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                marginBottom: 7,
                fontSize: 10,
                color: 'var(--text-dim)'
              }}
            >
              <span style={{ flexShrink: 0 }}>
                {selectedVoiceover ? '背景配乐音量' : '配乐音量'}：{bgmVolumePct}%
              </span>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={bgmVolumePct}
                onChange={(e) => setBgmVolumePct(Number(e.target.value))}
                style={{ flex: 1 }}
              />
            </div>
          )}

          <AudioToolsSection
            currentProject={currentProject}
            audios={audios}
            audioPreview={audioPreview}
            isProcessingAudio={isProcessingAudio}
            onLoadAudioPreview={onLoadAudioPreview}
            onCloseAudioPreview={onCloseAudioPreview}
            onProcessAudio={onProcessAudio}
          />

          {/* 导出预设条（一键切换比例、转场与混音音量） */}
          <div className="compose-preset-row" aria-label="导出预设">
            {allComposePresets.map((preset) => {
              const isActive =
                aspectRatio === preset.aspectRatio &&
                transition === preset.transition &&
                (preset.transition === 'none' || Math.abs(crossfadeSec - preset.crossfadeSec) < 0.05) &&
                bgmVolumePct === preset.bgmVolumePct;
              return (
                <span
                  key={preset.id}
                  className={`compose-preset-chip${isActive ? ' is-active' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => applyExportPreset(preset)}
                    className="compose-preset-apply"
                    title={`套用：${preset.aspectRatio} · ${preset.transition} · 音量 ${preset.bgmVolumePct}%`}
                  >
                    {preset.name}
                  </button>
                  {preset.isCustom && (
                    <button
                      type="button"
                      aria-label={`删除导出预设 ${preset.name}`}
                      onClick={() => handleDeleteCustomPreset(preset.id)}
                      className="compose-preset-del"
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            })}
            <button
              type="button"
              onClick={() => setShowSavePreset((v) => !v)}
              className="sp-btn sp-btn-ghost sp-btn-icon"
              title="将当前画幅、转场与音量参数保存为常用导出预设"
            >
              {showSavePreset ? '收起' : '+ 存为预设'}
            </button>
          </div>

          {showSavePreset && (
            <div style={{ display: 'flex', gap: 5, marginBottom: 6 }}>
              <input
                className="sp-input"
                aria-label="导出预设名称"
                value={presetNameDraft}
                onChange={(e) => setPresetNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveCustomPreset();
                  if (e.key === 'Escape') {
                    setShowSavePreset(false);
                    setPresetNameDraft('');
                  }
                }}
                placeholder="输入预设名称（如：抖音竖屏口播）"
                style={{ flex: 1, padding: '4px 6px', fontSize: 11 }}
              />
              <button type="button" onClick={handleSaveCustomPreset} className="sp-btn sp-btn-solid">
                保存
              </button>
            </div>
          )}

          {/* 转场 + 转场时长 + 画幅比 + 可选单图时长 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 6 }}>
            <select
              className="sp-select"
              value={transition}
              onChange={(e) => setTransition(e.target.value as TransitionOption)}
              title="片段间转场效果"
              style={{ flex: 1, minWidth: 120, padding: '4px 6px', fontSize: 11 }}
            >
              <option value="fade">转场：柔和淡入淡出</option>
              <option value="fadeblack">转场：电影黑场过渡</option>
              <option value="dissolve">转场：叠化溶解</option>
              <option value="smoothleft">转场：丝滑平移推进</option>
              <option value="zoomin">转场：推镜缩放过渡</option>
              <option value="slideleft">转场：平滑左滑</option>
              <option value="wipeleft">转场：擦除切换</option>
              <option value="none">转场：硬切无转场</option>
            </select>
            {transition !== 'none' && (
              <select
                className="sp-select"
                value={String(crossfadeSec)}
                onChange={(e) => setCrossfadeSec(Number(e.target.value))}
                title="转场重叠时长（片段总长不足时自动降级避免报错）"
                style={{ width: 78, padding: '4px 6px', fontSize: 11 }}
              >
                <option value="0.4">0.4s 快切</option>
                <option value="0.6">0.6s 柔和</option>
                <option value="0.9">0.9s 慢溶</option>
              </select>
            )}
            <select
              className="sp-select"
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
              title="导出画幅比例"
              style={{ width: 92, padding: '4px 6px', fontSize: 11 }}
            >
              <option value="original">原比例</option>
              <option value="16:9">横屏 16:9</option>
              <option value="9:16">竖屏 9:16</option>
              <option value="1:1">方形 1:1</option>
            </select>
            {composeMode === 'image' && (
              <select
                className="sp-select"
                value={secondsPerImageMode}
                onChange={(e) =>
                  setSecondsPerImageMode(e.target.value as 'auto' | '3' | '5' | '8')
                }
                title="每张图片停留时长（选自动时优先按旁白/配乐总时长均分）"
                style={{ width: 92, padding: '4px 6px', fontSize: 11 }}
              >
                <option value="auto">时长:自动</option>
                <option value="3">3s/张</option>
                <option value="5">5s/张</option>
                <option value="8">8s/张</option>
              </select>
            )}
          </div>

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
            <div className="compose-progress-box" role="status" aria-live="polite">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 6,
                  marginBottom: 5,
                  fontSize: 11
                }}
              >
                <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                  {composeProgress?.message || '正在进行 FFmpeg 视频合成...'}
                </span>
                <span style={{ color: 'var(--text-dim)', fontSize: 10 }}>
                  {progressPct}%
                  {composeProgress?.elapsedSec !== undefined
                    ? ` · ${composeProgress.elapsedSec.toFixed(1)}s`
                    : ''}
                </span>
              </div>
              <div className="compose-progress-track">
                <div className="compose-progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
              {onCancelCompose && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                  <button
                    type="button"
                    onClick={onCancelCompose}
                    className="sp-btn sp-btn-danger sp-btn-icon"
                  >
                    取消合成
                  </button>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            {composeMode === 'video' && orderedVideoNames.length > 0 ? (
              <button
                type="button"
                disabled={
                  isComposing ||
                  isWorking ||
                  selectedOrderedVideos.length === 0 ||
                  storageStatus?.ffmpegAvailable === false
                }
                onClick={() =>
                  onComposeVideo({
                    project: currentProject,
                    videoFilenames: selectedOrderedVideos,
                    audioFilename: selectedAudio || undefined,
                    voiceoverFilename: selectedVoiceover || undefined,
                    subtitleText: subtitleText.trim() || undefined,
                    crossfadeSec: transition === 'none' ? 0 : crossfadeSec,
                    bgmVolume: bgmVolumePct / 100,
                    transition,
                    aspectRatio
                  })
                }
                className="sp-btn sp-btn-green"
                style={{ width: '100%', padding: '6px 10px' }}
              >
                {isComposing
                  ? `⏳ 正在合成成片 (${progressPct}%)...`
                  : `▶ 一键合成成片 (${selectedOrderedVideos.length} 段${
                      timelineSummary !== null
                        ? ` · 约 ${formatDuration(timelineSummary.totalDurationSec)}`
                        : ''
                    })`}
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  isComposing ||
                  isWorking ||
                  selectedOrderedImages.length === 0 ||
                  storageStatus?.ffmpegAvailable === false
                }
                onClick={() =>
                  onComposeImageVideo({
                    project: currentProject,
                    imageFilenames: selectedOrderedImages,
                    audioFilename: selectedAudio || undefined,
                    voiceoverFilename: selectedVoiceover || undefined,
                    subtitleText: subtitleText.trim() || undefined,
                    secondsPerImage:
                      secondsPerImageMode === 'auto' ? undefined : Number(secondsPerImageMode),
                    crossfadeSec: transition === 'none' ? 0 : crossfadeSec,
                    bgmVolume: bgmVolumePct / 100,
                    transition,
                    aspectRatio
                  })
                }
                className="sp-btn sp-btn-green"
                style={{ width: '100%', padding: '6px 10px' }}
              >
                {isComposing
                  ? `⏳ 正在合成图文成片 (${progressPct}%)...`
                  : `▶ 一键图文成片 (${selectedOrderedImages.length} 张图)`}
              </button>
            )}
          </div>

          {storageStatus?.ffmpegAvailable === false && (
            <div style={{ fontSize: 10, color: 'var(--amber)', marginTop: 6 }}>
              未检测到本机 ffmpeg，可使用右上角「Colab AI 剪辑」在云端完成合成。
            </div>
          )}
        </div>
      )}

      {/* 纯音频项目中也展示音频试听/裁剪工作室 */}
      {orderedVideoNames.length === 0 && orderedImageNames.length === 0 && audios.length > 0 && (
        <AudioToolsSection
          currentProject={currentProject}
          audios={audios}
          audioPreview={audioPreview}
          isProcessingAudio={isProcessingAudio}
          onLoadAudioPreview={onLoadAudioPreview}
          onCloseAudioPreview={onCloseAudioPreview}
          onProcessAudio={onProcessAudio}
        />
      )}

      {/* 成片记录 */}
      {outputs.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 8, paddingTop: 6 }}>
          <div className="media-section-title" style={{ marginTop: 0 }}>
            成片记录 ({outputs.length})
          </div>
          {outputs.slice(0, 5).map((out) => (
            <div key={out.filename} className="media-composer-row">
              <span className="media-composer-name" style={{ flex: 1 }} title={out.filename}>
                🎞 {out.filename} ({formatMediaDetails(out)})
              </span>
              <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => onOpenArchiveFile(currentProject, out.filename)}
                  className="sp-btn sp-btn-primary sp-btn-icon"
                >
                  播放
                </button>
                <button
                  type="button"
                  aria-label={`在访达中定位成片 ${out.filename}`}
                  onClick={() => onRevealArchiveFile(currentProject, out.filename)}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="在访达中定位"
                >
                  📂
                </button>
                <button
                  type="button"
                  aria-label={`从成片记录移出 ${out.filename}`}
                  onClick={() => onHideMedia(currentProject, out.filename)}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="从成片记录移出（保留本地原文件）"
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 其他图片/配乐素材折叠 */}
      {(images.length > 0 || audios.length > 0) && (
        <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 7, paddingTop: 6 }}>
          <button
            type="button"
            onClick={() => setShowExtraMedia((v) => !v)}
            className="sp-btn sp-btn-ghost sp-btn-icon"
            style={{ width: '100%', textAlign: 'left' }}
          >
            {showExtraMedia ? '▾ 收起' : '▸ 查看'}图片与配乐原素材（图片 {images.length} · 音频{' '}
            {audios.length}）
          </button>
          {showExtraMedia && (
            <div style={{ marginTop: 5, maxHeight: 110, overflowY: 'auto' }}>
              {[...images, ...audios].map((m) => (
                <div key={m.filename} className="media-composer-row">
                  <span className="media-composer-name" style={{ flex: 1 }} title={m.filename}>
                    {m.kind === 'audio' ? '🎵 ' : '🖼 '}
                    {m.filename} ({formatMediaDetails(m)})
                  </span>
                  <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                    {m.kind === 'audio' && onLoadAudioPreview && (
                      <button
                        type="button"
                        aria-label={`页内试听 ${m.filename}`}
                        onClick={() => onLoadAudioPreview(currentProject, m.filename)}
                        className="sp-btn sp-btn-ghost sp-btn-icon"
                        title="扩展内试听"
                      >
                        🎧
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`打开原素材 ${m.filename}`}
                      onClick={() => onOpenArchiveFile(currentProject, m.filename)}
                      className="sp-btn sp-btn-ghost sp-btn-icon"
                    >
                      ↗
                    </button>
                    <button
                      type="button"
                      aria-label={`在访达中定位 ${m.filename}`}
                      onClick={() => onRevealArchiveFile(currentProject, m.filename)}
                      className="sp-btn sp-btn-ghost sp-btn-icon"
                      title="在访达中定位"
                    >
                      📂
                    </button>
                    <button
                      type="button"
                      aria-label={`从当前列表移出 ${m.filename}`}
                      onClick={() => onHideMedia(currentProject, m.filename)}
                      className="sp-btn sp-btn-ghost sp-btn-icon"
                      title="从当前列表移出（保留本地原文件）"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 已移出列表但保留在本地磁盘的素材 */}
      {hiddenMedia.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 7, paddingTop: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <button
              type="button"
              onClick={() => setShowHiddenMedia((v) => !v)}
              className="sp-btn sp-btn-ghost sp-btn-icon"
              style={{ flex: 1, textAlign: 'left' }}
            >
              {showHiddenMedia ? '▾ 收起' : '▸ 查看'}已移出列表的素材（{hiddenMedia.length} · 均保留本地文件）
            </button>
            <button
              type="button"
              onClick={() => onRestoreHiddenMedia(currentProject)}
              className="sp-btn sp-btn-primary sp-btn-icon"
              title="将本项目全部已移出素材恢复回列表"
            >
              全部恢复
            </button>
          </div>
          {showHiddenMedia && (
            <div style={{ marginTop: 5, maxHeight: 120, overflowY: 'auto' }}>
              {hiddenMedia.map((m) => {
                const icon = m.isOutput
                  ? '🎞 '
                  : m.kind === 'audio'
                  ? '🎵 '
                  : m.kind === 'image'
                  ? '🖼 '
                  : '🎬 ';
                return (
                  <div key={m.filename} className="media-composer-row">
                    <span className="media-composer-name" style={{ flex: 1 }} title={m.filename}>
                      {icon}
                      {m.filename} ({formatMediaDetails(m)})
                    </span>
                    <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => onRestoreHiddenMedia(currentProject, m.filename)}
                        className="sp-btn sp-btn-primary sp-btn-icon"
                        title="恢复到当前项目列表"
                      >
                        恢复
                      </button>
                      <button
                        type="button"
                        aria-label={`在访达中定位已移出素材 ${m.filename}`}
                        onClick={() => onRevealArchiveFile(currentProject, m.filename)}
                        className="sp-btn sp-btn-ghost sp-btn-icon"
                        title="在访达中定位本地文件"
                      >
                        📂
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
