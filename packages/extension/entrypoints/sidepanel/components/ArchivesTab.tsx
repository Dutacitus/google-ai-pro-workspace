import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveFileEntry,
  ComposeImageVideoPayload,
  ComposeVideoPayload,
  CreditHistoryEntry,
  formatBytes,
  formatDuration,
  ProjectMediaEntry,
  RecentDownloadCandidate,
  StorageStatus,
  ToolConfig
} from '@workspace/shared';

interface ArchivesTabProps {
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
  onRefreshArchives: () => void;
  onRefreshMedia: () => void;
  onComposeVideo: (payload: ComposeVideoPayload) => void;
  onComposeImageVideo: (payload: ComposeImageVideoPayload) => void;
  onOpenVoiceoverTool: () => void;
  onOpenArchiveFile: (project: string, filename: string) => void;
  onRevealArchiveFile: (project: string, filename: string) => void;
  onHideMedia: (project: string, filename: string) => void;
  onRestoreHiddenMedia: (project: string, filename?: string) => void;
  onScanRecentDownloads: () => void;
  onImportDownload: (sourcePath: string, moveFile: boolean) => void;
  onOpenColabComposer: () => void;
  onReadArchive: (entry: ArchiveFileEntry) => void;
  onDeleteArchive: (entry: ArchiveFileEntry) => void;
  onOpenArchiveDir: (project?: string) => void;
  onLoadPreviewToDraft: (content: string) => void;
}

type TransitionOption = NonNullable<ComposeVideoPayload['transition']>;
type AspectRatioOption = NonNullable<ComposeVideoPayload['aspectRatio']>;
type ComposeMode = 'video' | 'image';

const isLikelyVoiceover = (filename: string) =>
  filename.startsWith('aistudio-') || filename.startsWith('notebooklm-');

function syncNameListOrder(prev: string[], currentNames: string[]): string[] {
  const currentSet = new Set(currentNames);
  const kept = prev.filter((name) => currentSet.has(name));
  const keptSet = new Set(kept);
  const added = currentNames.filter((name) => !keptSet.has(name));
  return [...kept, ...added];
}

function syncNameSelection(
  prevSelected: Set<string>,
  currentNames: string[],
  prevKnown: Set<string>
): Set<string> {
  const next = new Set<string>();
  for (const name of currentNames) {
    if (prevSelected.has(name) || !prevKnown.has(name)) {
      next.add(name);
    }
  }
  return next;
}

function moveNameInList(list: string[], filename: string, delta: -1 | 1): string[] {
  const idx = list.indexOf(filename);
  const targetIdx = idx + delta;
  if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return list;
  const copy = [...list];
  [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
  return copy;
}

function toggleNameInSet(prev: Set<string>, filename: string): Set<string> {
  const next = new Set(prev);
  if (next.has(filename)) next.delete(filename);
  else next.add(filename);
  return next;
}

function formatMediaDetails(entry?: ProjectMediaEntry): string {
  if (!entry) return '';
  const parts: string[] = [];
  if (entry.durationSec && entry.durationSec > 0) {
    parts.push(formatDuration(entry.durationSec));
  } else if (entry.width && entry.height && entry.kind === 'image') {
    parts.push(`${entry.width}×${entry.height}`);
  }
  if (entry.kind === 'video' && entry.height && entry.height > 0) {
    parts.push(`${entry.height}p`);
  }
  parts.push(formatBytes(entry.sizeBytes));
  return parts.join(' · ');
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
  onRefreshArchives,
  onRefreshMedia,
  onComposeVideo,
  onComposeImageVideo,
  onOpenVoiceoverTool,
  onOpenArchiveFile,
  onRevealArchiveFile,
  onHideMedia,
  onRestoreHiddenMedia,
  onScanRecentDownloads,
  onImportDownload,
  onOpenColabComposer,
  onReadArchive,
  onDeleteArchive,
  onOpenArchiveDir,
  onLoadPreviewToDraft
}: ArchivesTabProps) {
  const [query, setQuery] = useState('');
  const [onlyCurrentProject, setOnlyCurrentProject] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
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

  const knownVideosRef = useRef<Set<string>>(new Set());
  const knownImagesRef = useRef<Set<string>>(new Set());
  const knownAudiosRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setConfirmDelete(false);
  }, [previewTarget?.project, previewTarget?.filename]);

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

  // 同步项目视频与图片顺序，仅对新加入的素材默认勾选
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

  // 自动在「无视频但有图片」时默认切到图文/播客成片模式
  useEffect(() => {
    if (rawVideos.length === 0 && images.length > 0) {
      setComposeMode('image');
    } else if (rawVideos.length > 0 && images.length === 0) {
      setComposeMode('video');
    }
  }, [rawVideos.length, images.length]);

  // 智能匹配旁白（AI Studio / NotebookLM）与配乐（Flow Music）默认选项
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

  const filteredFiles = files.filter((f) => {
    if (onlyCurrentProject && f.project !== currentProject) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return f.filename.toLowerCase().includes(q) || f.project.toLowerCase().includes(q);
  });

  const getToolName = (id: string) => tools.find((t) => t.id === id)?.name || id;

  const selectedOrderedVideos = orderedVideoNames.filter((name) => selectedVideos.has(name));
  const selectedTotalBytes = selectedOrderedVideos.reduce(
    (sum, name) => sum + (videoMetaMap.get(name)?.sizeBytes ?? 0),
    0
  );
  const allVideosSelected =
    orderedVideoNames.length > 0 && selectedOrderedVideos.length === orderedVideoNames.length;
  const allSelectedDurationsKnown =
    selectedOrderedVideos.length > 0 &&
    selectedOrderedVideos.every((n) => (videoMetaMap.get(n)?.durationSec ?? 0) > 0);
  const estimatedVideoDurationSec = allSelectedDurationsKnown
    ? Math.max(
        0,
        selectedOrderedVideos.reduce(
          (sum, n) => sum + (videoMetaMap.get(n)?.durationSec ?? 0),
          0
        ) -
          Math.max(0, selectedOrderedVideos.length - 1) * (transition === 'none' ? 0 : crossfadeSec)
      )
    : undefined;

  const selectedOrderedImages = orderedImageNames.filter((name) => selectedImages.has(name));
  const selectedImageBytes = selectedOrderedImages.reduce(
    (sum, name) => sum + (imageMetaMap.get(name)?.sizeBytes ?? 0),
    0
  );
  const allImagesSelected =
    orderedImageNames.length > 0 && selectedOrderedImages.length === orderedImageNames.length;

  const toggleAllVideos = () => {
    setSelectedVideos(allVideosSelected ? new Set() : new Set(orderedVideoNames));
  };

  const toggleAllImages = () => {
    setSelectedImages(allImagesSelected ? new Set() : new Set(orderedImageNames));
  };

  const latestOutputFilename =
    lastComposedOutput?.project === currentProject
      ? lastComposedOutput.filename
      : outputs[0]?.filename ?? null;

  const storagePill = storageStatus?.syncEnabled
    ? storageStatus.driveRunning
      ? { label: '☁ Google 云盘', cls: 'status-pill status-pill-ok' }
      : { label: '⚠ 云盘未运行·本地', cls: 'status-pill status-pill-warn' }
    : { label: '💾 本地目录', cls: 'status-pill status-pill-muted' };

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

  return (
    <div>
      {/* 顶部存储状态与 Colab 快捷栏 */}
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
            onClick={onOpenColabComposer}
            className="sp-btn sp-btn-primary"
            title={`生成已预填「${currentProject}」的剪辑 Notebook 并打开 Google Colab`}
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

      {/* 1. 本机一键视频合成 */}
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
          <div style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.45 }}>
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
                    onClick={toggleAllVideos}
                    className="sp-btn sp-btn-ghost sp-btn-icon"
                  >
                    {allVideosSelected ? '全不选' : '全选'}
                  </button>
                  <span>
                    已选 {selectedOrderedVideos.length}/{orderedVideoNames.length} 段 ·{' '}
                    {estimatedVideoDurationSec !== undefined
                      ? `约 ${formatDuration(estimatedVideoDurationSec)} · `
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
                    onClick={toggleAllImages}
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

            {/* 旁白轨（AI Studio 免费配音 / NotebookLM 播客） */}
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
              {selectedVoiceover && (
                <button
                  type="button"
                  onClick={() => onOpenArchiveFile(currentProject, selectedVoiceover)}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="试听所选旁白"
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
              {selectedAudio && (
                <button
                  type="button"
                  onClick={() => onOpenArchiveFile(currentProject, selectedAudio)}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="试听所选配乐"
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

            {/* 字幕烧录折叠抽屉 */}
            <div style={{ marginBottom: 7 }}>
              <button
                type="button"
                onClick={() => setShowSubtitleDrawer((v) => !v)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                style={{ padding: '2px 4px', fontSize: 11 }}
              >
                {showSubtitleDrawer ? '▾ 收起' : '▸ 添加'}字幕烧录（可选）
                {subtitleText.trim() ? ' · 已填内容 ✓' : ''}
              </button>
              {showSubtitleDrawer && (
                <div
                  style={{
                    marginTop: 5,
                    padding: 7,
                    borderRadius: 6,
                    background: 'var(--bg-soft)',
                    border: '1px solid var(--border-subtle)'
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 4,
                      marginBottom: 4,
                      fontSize: 10,
                      color: 'var(--text-dim)'
                    }}
                  >
                    <span>每行一句（自动均分时长）或粘贴 .srt</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        disabled={!draft.trim()}
                        onClick={() => setSubtitleText(draft.trim())}
                        className="sp-btn sp-btn-icon"
                      >
                        📥 载入草稿
                      </button>
                      {subtitleText && (
                        <button
                          type="button"
                          onClick={() => setSubtitleText('')}
                          className="sp-btn sp-btn-ghost sp-btn-icon"
                        >
                          清空
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    className="sp-textarea"
                    rows={3}
                    value={subtitleText}
                    onChange={(e) => setSubtitleText(e.target.value)}
                    placeholder="输入旁白文案（逐行显示）或粘贴标准 SRT 字幕..."
                    style={{ fontSize: 11, minHeight: 54 }}
                  />
                </div>
              )}
            </div>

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
                    ? '⏳ 正在合成成片，请稍候（不阻塞工作台操作）...'
                    : `▶ 一键合成成片 (${selectedOrderedVideos.length} 段${
                        estimatedVideoDurationSec !== undefined
                          ? ` · 约 ${formatDuration(estimatedVideoDurationSec)}`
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
                    ? '⏳ 正在合成图文成片，请稍候...'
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

        {/* 已移出列表但保留在本地磁盘的素材，支持一键恢复 */}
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

      {/* 2. 文本归档浏览器 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginBottom: 12 }}>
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
            文本归档
          </span>
          <button
            type="button"
            onClick={() => setOnlyCurrentProject((v) => !v)}
            className={`sp-btn ${onlyCurrentProject ? 'sp-btn-primary' : 'sp-btn-ghost'}`}
            title="切换查看全部项目或仅当前项目"
          >
            {onlyCurrentProject ? `仅「${currentProject}」` : '全部项目'}
          </button>
        </div>

        <input
          className="sp-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索历史归档文件名或项目名..."
          style={{ marginBottom: 8, fontSize: 11 }}
        />

        {filteredFiles.length === 0 ? (
          <div className="sp-card" style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5 }}>
            暂无匹配文本归档（在工作台点击「一键归档」自动保存到当前项目目录）。
          </div>
        ) : (
          <div style={{ maxHeight: 170, overflowY: 'auto' }}>
            {filteredFiles.map((f) => {
              const selected =
                previewTarget?.filename === f.filename && previewTarget?.project === f.project;
              return (
                <div
                  key={`${f.project}/${f.filename}`}
                  onClick={() => onReadArchive(f)}
                  className="sp-card"
                  style={{
                    background: selected ? 'var(--accent-bg)' : undefined,
                    borderColor: selected ? 'var(--accent)' : undefined,
                    padding: '7px 9px',
                    marginBottom: 6,
                    cursor: 'pointer'
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: 12,
                      fontWeight: 600
                    }}
                  >
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {f.filename}
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--green)', flexShrink: 0 }}>
                      {f.project || '根目录'}
                    </span>
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 2 }}>
                    {formatBytes(f.sizeBytes)} · {new Date(f.updatedAt * 1000).toLocaleString()}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {previewTarget && (
          <div
            className="sp-card"
            style={{ marginTop: 8, borderColor: 'var(--accent)' }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 5,
                marginBottom: 6
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--accent)',
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                {previewTarget.filename}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => onLoadPreviewToDraft(previewText)}
                  className="sp-btn sp-btn-green"
                >
                  载入中转站
                </button>
                <button
                  type="button"
                  aria-label={`在访达中定位归档 ${previewTarget.filename}`}
                  onClick={() => onRevealArchiveFile(previewTarget.project, previewTarget.filename)}
                  className="sp-btn"
                  title="在访达中定位此文件"
                >
                  📂
                </button>
                {confirmDelete ? (
                  <>
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => {
                        onDeleteArchive(previewTarget);
                        setConfirmDelete(false);
                      }}
                      className="sp-btn sp-btn-danger-solid"
                    >
                      确认删
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="sp-btn sp-btn-ghost"
                    >
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="sp-btn sp-btn-danger"
                  >
                    删除
                  </button>
                )}
              </div>
            </div>
            <pre
              style={{
                margin: 0,
                fontSize: 11,
                color: 'var(--text)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                maxHeight: 130,
                overflowY: 'auto',
                fontFamily: 'inherit',
                lineHeight: 1.45
              }}
            >
              {previewText}
            </pre>
          </div>
        )}
      </div>

      {/* 3. 积分消耗明细 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <div style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, marginBottom: 6 }}>
          积分变动记录 ({creditHistory.length})
        </div>
        {creditHistory.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
            当 Flow / Flow Music 积分余额发生变化时，将自动记录每次消耗明细。
          </div>
        ) : (
          creditHistory.slice(0, 10).map((item, i) => (
            <div
              key={`${item.timestamp}-${i}`}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 11,
                padding: '5px 0',
                borderBottom: '1px solid #252628',
                color: 'var(--text-muted)'
              }}
            >
              <span>
                {new Date(item.timestamp).toLocaleTimeString()} · {getToolName(item.toolId)}
              </span>
              <span style={{ color: item.delta < 0 ? 'var(--red)' : 'var(--green)' }}>
                {item.before} → {item.after} ({item.delta > 0 ? `+${item.delta}` : item.delta})
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}