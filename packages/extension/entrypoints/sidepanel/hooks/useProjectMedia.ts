import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionResult,
  ComposeImageVideoPayload,
  ComposeProgressEvent,
  ComposeVideoPayload,
  ExtensionMessage,
  hideProjectMedia,
  MediaSyncEvent,
  NativeActionResult,
  partitionVisibleProjectMedia,
  ProcessAudioPayload,
  ProjectMediaEntry,
  ReadMediaChunkResult,
  RecentDownloadCandidate,
  restoreProjectMedia,
  sanitizeHiddenMediaByProject,
  ToolId,
  ColabComposePlan,
  ColabHandoffResult
} from '@workspace/shared';
import { DRIVE_COPY_TIMEOUT_MS } from '../lib/ext-message';

/** 需略大于原生宿主的 FFmpeg 超时上限（合成按时长放宽至 4 小时，音频处理通常远小于该值） */
const COMPOSE_RESPONSE_TIMEOUT_MS = 4 * 60 * 60 * 1000 + 60_000;
const AUDIO_RESPONSE_TIMEOUT_MS = 30 * 60 * 1000;

export interface AudioPreviewState {
  project: string;
  filename: string;
  url: string;
  mimeType: string;
  loading: boolean;
}

interface UseProjectMediaOptions {
  currentProject: string;
  currentProjectRef: React.MutableRefObject<string>;
  mountTimeRef: React.MutableRefObject<number>;
  sendExtMessage: <T extends ActionResult = ActionResult>(
    msg: ExtensionMessage,
    timeoutMs?: number
  ) => Promise<T>;
  refreshArchivesQuietly: () => Promise<unknown>;
  setIsWorking: (working: boolean) => void;
  setActiveTab: (tab: 'workspace' | 'storyboard' | 'archives' | 'settings') => void;
  switchTool: (toolId: ToolId) => void;
  showToast: (msg: string, isError?: boolean, action?: { label: string; onClick: () => void }) => void;
}

export function useProjectMedia({
  currentProject,
  currentProjectRef,
  mountTimeRef,
  sendExtMessage,
  refreshArchivesQuietly,
  setIsWorking,
  setActiveTab,
  switchTool,
  showToast
}: UseProjectMediaOptions) {
  const [projectMedia, setProjectMedia] = useState<ProjectMediaEntry[]>([]);
  const [hiddenMediaByProject, setHiddenMediaByProject] = useState<Record<string, string[]>>({});
  const [recentDownloads, setRecentDownloads] = useState<RecentDownloadCandidate[]>([]);
  const [lastComposedOutput, setLastComposedOutput] = useState<{
    project: string;
    filename: string;
    sizeBytes: number;
  } | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [composeProgress, setComposeProgress] = useState<ComposeProgressEvent | null>(null);
  const [audioPreview, setAudioPreview] = useState<AudioPreviewState | null>(null);
  const [isProcessingAudio, setIsProcessingAudio] = useState(false);
  const [colabNotice, setColabNotice] = useState<{ project: string; message: string } | null>(null);

  const mediaReqSeqRef = useRef(0);
  const hiddenMediaByProjectRef = useRef(hiddenMediaByProject);
  hiddenMediaByProjectRef.current = hiddenMediaByProject;
  const audioPreviewRef = useRef<AudioPreviewState | null>(null);
  audioPreviewRef.current = audioPreview;
  const audioUrlRef = useRef<string | null>(null);
  const audioLoadSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const revokeActiveAudioUrl = useCallback(() => {
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      audioLoadSeqRef.current += 1;
      revokeActiveAudioUrl();
    };
  }, [revokeActiveAudioUrl]);

  const refreshProjectMedia = useCallback(
    async (projectName: string) => {
      const seq = ++mediaReqSeqRef.current;
      const res = await sendExtMessage<
        NativeActionResult<{ media: ProjectMediaEntry[]; activeDir: string }>
      >({
        type: 'NATIVE_LIST_PROJECT_MEDIA',
        payload: { project: projectName }
      });
      if (seq !== mediaReqSeqRef.current) return res;
      if (res.ok && res.data) {
        setProjectMedia(res.data.media ?? []);
      }
      return res;
    },
    [sendExtMessage]
  );

  const hydrateHiddenMedia = useCallback((raw: unknown) => {
    const clean = sanitizeHiddenMediaByProject(raw);
    hiddenMediaByProjectRef.current = clean;
    setHiddenMediaByProject(clean);
  }, []);

  const applyRestoredHiddenMedia = useCallback((next: Record<string, string[]>) => {
    const clean = sanitizeHiddenMediaByProject(next);
    hiddenMediaByProjectRef.current = clean;
    setHiddenMediaByProject(clean);
  }, []);

  const resetRecentDownloads = useCallback(() => {
    setRecentDownloads([]);
  }, []);

  useEffect(() => {
    audioLoadSeqRef.current += 1;
    revokeActiveAudioUrl();
    setAudioPreview(null);
    void refreshProjectMedia(currentProject);
  }, [currentProject, refreshProjectMedia, revokeActiveAudioUrl]);

  useEffect(() => {
    chrome.storage.local.get('composeProgress', (res) => {
      const ev = res.composeProgress as ComposeProgressEvent | undefined;
      if (ev && ev.active && Date.now() - ev.updatedAt < 120_000) {
        setComposeProgress(ev);
      }
    });

    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName?: string
    ) => {
      if (areaName && areaName !== 'local') return;
      if (changes.composeProgress) {
        setComposeProgress((changes.composeProgress.newValue as ComposeProgressEvent | null) ?? null);
      }
      if (changes.mediaUpdatedAt) {
        void refreshProjectMedia(currentProjectRef.current);
      }
      if (changes.lastMediaSync?.newValue) {
        const ev = changes.lastMediaSync.newValue as MediaSyncEvent;
        if (ev.at > mountTimeRef.current) {
          void refreshProjectMedia(currentProjectRef.current);
          if (ev.ok) {
            showToast(`已归集 ${ev.filename} →「${ev.project}」`, false, {
              label: '去合成 →',
              onClick: () => setActiveTab('archives')
            });
          } else {
            showToast(ev.message, true);
          }
        }
      }
      if (changes.hiddenMediaByProject) {
        const nextHidden = sanitizeHiddenMediaByProject(changes.hiddenMediaByProject.newValue);
        hiddenMediaByProjectRef.current = nextHidden;
        setHiddenMediaByProject(nextHidden);
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => chrome.storage.onChanged.removeListener(onStorageChange);
  }, [currentProjectRef, mountTimeRef, refreshProjectMedia, setActiveTab, showToast]);

  const { visible: visibleProjectMedia, hidden: hiddenProjectMedia } = useMemo(
    () => partitionVisibleProjectMedia(projectMedia, hiddenMediaByProject[currentProject]),
    [projectMedia, hiddenMediaByProject, currentProject]
  );

  const rawVideoCount = useMemo(
    () => visibleProjectMedia.filter((m) => m.kind === 'video' && !m.isOutput).length,
    [visibleProjectMedia]
  );

  const audioCount = useMemo(
    () => visibleProjectMedia.filter((m) => m.kind === 'audio').length,
    [visibleProjectMedia]
  );

  const outputCount = useMemo(
    () => visibleProjectMedia.filter((m) => m.kind === 'video' && m.isOutput).length,
    [visibleProjectMedia]
  );

  const handleOpenArchiveFile = useCallback(
    async (project: string, filename: string) => {
      const res = await sendExtMessage({
        type: 'NATIVE_OPEN_ARCHIVE_FILE',
        payload: { project, filename }
      });
      showToast(res.message, !res.ok);
    },
    [sendExtMessage, showToast]
  );

  const handleRevealArchiveFile = useCallback(
    async (project: string, filename: string) => {
      const res = await sendExtMessage({
        type: 'NATIVE_REVEAL_ARCHIVE_FILE',
        payload: { project, filename }
      });
      showToast(res.message, !res.ok);
    },
    [sendExtMessage, showToast]
  );

  const runComposePipeline = useCallback(
    async (msg: ExtensionMessage, project: string, progressLabel: string) => {
      if (isComposing) return;
      setIsComposing(true);
      showToast(progressLabel);
      const res = await sendExtMessage<
        NativeActionResult<{ filename: string; path: string; sizeBytes: number; project: string }>
      >(msg, COMPOSE_RESPONSE_TIMEOUT_MS);
      setIsComposing(false);
      setComposeProgress(null);
      if (!res.ok) {
        showToast(res.message, true);
        return;
      }
      if (res.data) {
        setLastComposedOutput({
          project: res.data.project,
          filename: res.data.filename,
          sizeBytes: res.data.sizeBytes
        });
      }
      void refreshProjectMedia(project);
      void refreshArchivesQuietly();
      const kb = Math.max(1, Math.round((res.data?.sizeBytes ?? 0) / 1024));
      showToast(
        `${res.message}（${kb} KB）`,
        false,
        res.data
          ? {
              label: '播放成片 ▶',
              onClick: () => void handleOpenArchiveFile(res.data!.project, res.data!.filename)
            }
          : undefined
      );
    },
    [
      isComposing,
      sendExtMessage,
      refreshProjectMedia,
      refreshArchivesQuietly,
      handleOpenArchiveFile,
      showToast
    ]
  );

  const handleComposeVideo = useCallback(
    async (payload: ComposeVideoPayload) => {
      await runComposePipeline(
        { type: 'NATIVE_COMPOSE_VIDEO', payload: { ...payload, streamProgress: true } },
        payload.project,
        '正在用本机 FFmpeg 合成视频，请稍候...'
      );
    },
    [runComposePipeline]
  );

  const handleComposeImageVideo = useCallback(
    async (payload: ComposeImageVideoPayload) => {
      await runComposePipeline(
        { type: 'NATIVE_COMPOSE_IMAGE_VIDEO', payload: { ...payload, streamProgress: true } },
        payload.project,
        '正在将图片与配音/配乐合成为视频，请稍候...'
      );
    },
    [runComposePipeline]
  );

  const handleCancelCompose = useCallback(async () => {
    const res = await sendExtMessage({ type: 'NATIVE_CANCEL_COMPOSE' });
    showToast(res.message, !res.ok);
  }, [sendExtMessage, showToast]);

  const handleCloseAudioPreview = useCallback(() => {
    audioLoadSeqRef.current += 1;
    revokeActiveAudioUrl();
    setAudioPreview(null);
  }, [revokeActiveAudioUrl]);

  const handleLoadAudioPreview = useCallback(
    async (project: string, filename: string) => {
      const current = audioPreviewRef.current;
      if (
        current &&
        !current.loading &&
        current.project === project &&
        current.filename === filename
      ) {
        handleCloseAudioPreview();
        return;
      }

      const seq = ++audioLoadSeqRef.current;
      revokeActiveAudioUrl();
      setAudioPreview({ project, filename, url: '', mimeType: '', loading: true });

      const chunks: BlobPart[] = [];
      let offsetBytes = 0;
      let mimeType = 'audio/mpeg';
      const maxChunks = 64;

      for (let i = 0; i < maxChunks; i++) {
        const res = await sendExtMessage<NativeActionResult<ReadMediaChunkResult>>({
          type: 'NATIVE_READ_MEDIA_CHUNK',
          payload: { project, filename, offsetBytes }
        });
        if (!mountedRef.current || seq !== audioLoadSeqRef.current) return;
        if (!res.ok || !res.data) {
          setAudioPreview(null);
          showToast(res.message || '加载音频预览失败', true);
          return;
        }
        mimeType = res.data.mimeType || mimeType;
        if (res.data.base64) {
          const binary = atob(res.data.base64);
          const bytes = new Uint8Array(binary.length);
          for (let j = 0; j < binary.length; j++) {
            bytes[j] = binary.charCodeAt(j);
          }
          chunks.push(bytes.buffer);
        }
        offsetBytes = res.data.offsetBytes + res.data.chunkLength;
        if (res.data.done || res.data.chunkLength === 0) break;
      }

      if (!mountedRef.current || seq !== audioLoadSeqRef.current) return;
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      revokeActiveAudioUrl();
      audioUrlRef.current = url;
      setAudioPreview({ project, filename, url, mimeType, loading: false });
    },
    [handleCloseAudioPreview, revokeActiveAudioUrl, sendExtMessage, showToast]
  );

  const handleProcessAudio = useCallback(
    async (payload: ProcessAudioPayload) => {
      if (isProcessingAudio) return;
      setIsProcessingAudio(true);
      showToast('正在裁剪/淡入淡出处理音频...');
      const res = await sendExtMessage<
        NativeActionResult<{ filename: string; sizeBytes: number; project: string }>
      >({ type: 'NATIVE_PROCESS_AUDIO', payload }, AUDIO_RESPONSE_TIMEOUT_MS);
      if (!mountedRef.current) return;
      setIsProcessingAudio(false);
      if (!res.ok) {
        showToast(res.message, true);
        return;
      }
      void refreshProjectMedia(payload.project);
      void refreshArchivesQuietly();
      const kb = Math.max(1, Math.round((res.data?.sizeBytes ?? 0) / 1024));
      showToast(`${res.message}（${kb} KB）`, false);
    },
    [isProcessingAudio, refreshArchivesQuietly, refreshProjectMedia, sendExtMessage, showToast]
  );

  const handleOpenVoiceoverTool = useCallback(async () => {
    const res = await sendExtMessage({
      type: 'OPEN_TOOL_URL',
      payload: {
        url: 'https://aistudio.google.com/generate-speech',
        toolId: 'aistudio'
      }
    });
    if (!res.ok) {
      showToast(res.message, true);
    }
  }, [sendExtMessage, showToast]);

  const handleRestoreHiddenMedia = useCallback(
    (project: string, filename?: string) => {
      const next = restoreProjectMedia(hiddenMediaByProjectRef.current, project, filename);
      hiddenMediaByProjectRef.current = next;
      setHiddenMediaByProject(next);
      chrome.storage.local.set({ hiddenMediaByProject: next });
      showToast(filename ? `已恢复到列表：${filename}` : '已恢复本项目的全部移出素材');
    },
    [showToast]
  );

  const handleHideMedia = useCallback(
    (project: string, filename: string) => {
      const next = hideProjectMedia(hiddenMediaByProjectRef.current, project, filename);
      hiddenMediaByProjectRef.current = next;
      setHiddenMediaByProject(next);
      chrome.storage.local.set({ hiddenMediaByProject: next });
      showToast(`已从列表移出「${filename}」（本地原文件已保留）`, false, {
        label: '撤销',
        onClick: () => handleRestoreHiddenMedia(project, filename)
      });
    },
    [handleRestoreHiddenMedia, showToast]
  );

  const handleScanRecentDownloads = useCallback(async () => {
    const proj = currentProjectRef.current;
    setIsWorking(true);
    const res = await sendExtMessage<NativeActionResult<{ items: RecentDownloadCandidate[] }>>({
      type: 'NATIVE_SCAN_RECENT_DOWNLOADS',
      payload: { project: proj }
    });
    setIsWorking(false);
    if (!res.ok) {
      showToast(res.message, true);
      return;
    }
    const items = res.data?.items ?? [];
    setRecentDownloads(items);
    if (items.length === 0) {
      showToast('下载目录近 72 小时无未导入的音视频/图片');
    }
  }, [currentProjectRef, sendExtMessage, setIsWorking, showToast]);

  const handleImportDownload = useCallback(
    async (sourcePath: string, moveFile = false) => {
      const proj = currentProjectRef.current;
      setIsWorking(true);
      const res = await sendExtMessage<NativeActionResult<{ filename?: string; path?: string }>>({
        type: 'NATIVE_IMPORT_DOWNLOAD',
        payload: { sourcePath, project: proj, moveFile }
      });
      setIsWorking(false);
      if (res.ok) {
        setRecentDownloads((prev) => prev.filter((d) => d.path !== sourcePath));
        const importedNames = new Set<string>();
        const baseName = sourcePath.replace(/\\/g, '/').split('/').pop()?.trim();
        if (baseName) importedNames.add(baseName);
        if (typeof res.data?.filename === 'string' && res.data.filename.trim()) {
          importedNames.add(res.data.filename.trim());
        }
        let nextHidden = hiddenMediaByProjectRef.current;
        for (const name of importedNames) {
          nextHidden = restoreProjectMedia(nextHidden, proj, name);
        }
        if (nextHidden !== hiddenMediaByProjectRef.current) {
          hiddenMediaByProjectRef.current = nextHidden;
          setHiddenMediaByProject(nextHidden);
          chrome.storage.local.set({ hiddenMediaByProject: nextHidden });
        }
        void refreshProjectMedia(proj);
      }
      showToast(res.message, !res.ok);
    },
    [currentProjectRef, refreshProjectMedia, sendExtMessage, setIsWorking, showToast]
  );

  const handleOpenColabComposer = useCallback(async (plan?: ColabComposePlan) => {
    const proj = currentProjectRef.current;
    setIsWorking(true);
    setColabNotice(null);
    showToast(`正在准备「${proj}」的 Colab 剪辑…`);
    const res = await sendExtMessage<NativeActionResult<ColabHandoffResult>>(
      {
        type: 'NATIVE_EXPORT_COLAB_NOTEBOOK',
        payload: {
          project: proj,
          plan,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
        }
      },
      DRIVE_COPY_TIMEOUT_MS
    );
    setIsWorking(false);
    switchTool('colab');
    if (!res.ok) {
      showToast(`已打开 Colab（导出模板失败：${res.message}）`, true);
      return;
    }
    // 下一步操作说明较长，常驻在素材页而不是几秒就消失的提示里
    const planIgnored = Boolean(plan) && !res.data?.planApplied;
    setColabNotice({
      project: proj,
      message: planIgnored
        ? `${res.message}。注意：桌面端版本较旧，笔记本没有带上工作台列表，请更新桌面端`
        : res.message
    });
    showToast('已打开 Colab，下一步见「素材/合成」页顶部说明');
    if (res.data?.driveReady === false) {
      const revealed = await sendExtMessage({
        type: 'NATIVE_REVEAL_ARCHIVE_FILE',
        payload: { filename: res.data.filename }
      });
      if (!revealed.ok) showToast(revealed.message, true);
    }
  }, [currentProjectRef, sendExtMessage, setIsWorking, showToast, switchTool]);

  const dismissColabNotice = useCallback(() => setColabNotice(null), []);

  return {
    hiddenMediaByProject,
    visibleProjectMedia,
    hiddenProjectMedia,
    rawVideoCount,
    audioCount,
    outputCount,
    recentDownloads,
    lastComposedOutput,
    isComposing,
    composeProgress,
    audioPreview,
    isProcessingAudio,
    refreshProjectMedia,
    hydrateHiddenMedia,
    applyRestoredHiddenMedia,
    resetRecentDownloads,
    handleComposeVideo,
    handleComposeImageVideo,
    handleCancelCompose,
    handleLoadAudioPreview,
    handleCloseAudioPreview,
    handleProcessAudio,
    handleOpenVoiceoverTool,
    handleOpenArchiveFile,
    handleRevealArchiveFile,
    handleHideMedia,
    handleRestoreHiddenMedia,
    handleScanRecentDownloads,
    handleImportDownload,
    colabNotice,
    handleOpenColabComposer,
    dismissColabNotice
  };
}
