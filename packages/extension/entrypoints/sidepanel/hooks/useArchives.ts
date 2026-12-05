import { useCallback, useRef, useState } from 'react';
import {
  ActionResult,
  ArchiveFileEntry,
  buildDefaultArchiveFilename,
  ExtensionMessage,
  NativeActionResult,
  StorageStatus,
  ToolId
} from '@workspace/shared';
import { DRIVE_COPY_TIMEOUT_MS } from '../lib/ext-message';

interface UseArchivesOptions {
  currentProject: string;
  draft: string;
  activeToolId: ToolId | null;
  isWorking: boolean;
  isWorkingRef?: React.MutableRefObject<boolean>;
  setIsWorking: (working: boolean) => void;
  sendExtMessage: <T extends ActionResult = ActionResult>(
    msg: ExtensionMessage,
    timeoutMs?: number
  ) => Promise<T>;
  showToast: (msg: string, isError?: boolean, action?: { label: string; onClick: () => void }) => void;
  onStorageSynced?: () => void;
}

export function useArchives({
  currentProject,
  draft,
  activeToolId,
  isWorking,
  isWorkingRef,
  setIsWorking,
  sendExtMessage,
  showToast,
  onStorageSynced
}: UseArchivesOptions) {
  const [archiveProjects, setArchiveProjects] = useState<string[]>([]);
  const [archiveFiles, setArchiveFiles] = useState<ArchiveFileEntry[]>([]);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [previewTarget, setPreviewTarget] = useState<ArchiveFileEntry | null>(null);
  const [previewText, setPreviewText] = useState('');
  const [archiveTitle, setArchiveTitle] = useState('');

  const internalWorkingRef = useRef(isWorking);
  internalWorkingRef.current = isWorking;
  const workingRef = isWorkingRef ?? internalWorkingRef;

  const previewTargetRef = useRef<ArchiveFileEntry | null>(previewTarget);
  previewTargetRef.current = previewTarget;

  const refreshArchivesQuietly = useCallback(async () => {
    const res = await sendExtMessage<
      NativeActionResult<{ projects: string[]; files: ArchiveFileEntry[] }>
    >({
      type: 'NATIVE_LIST_ARCHIVES',
      payload: {}
    });
    if (res.ok && res.data) {
      setArchiveProjects(res.data.projects ?? []);
      setArchiveFiles(res.data.files ?? []);
    }
    return res;
  }, [sendExtMessage]);

  const refreshStorageStatus = useCallback(async () => {
    const res = await sendExtMessage<NativeActionResult<StorageStatus>>({
      type: 'NATIVE_GET_STORAGE_STATUS'
    });
    if (res.ok && res.data) {
      setStorageStatus(res.data);
    }
    return res;
  }, [sendExtMessage]);

  const archiveLocally = useCallback(async () => {
    if (!draft.trim() || workingRef.current) return;
    workingRef.current = true;
    setIsWorking(true);
    try {
      const cleanTitle = archiveTitle.trim();
      const filename = cleanTitle
        ? cleanTitle.endsWith('.md') || cleanTitle.endsWith('.txt')
          ? cleanTitle
          : `${cleanTitle}.md`
        : buildDefaultArchiveFilename(draft, activeToolId);

      const res = await sendExtMessage({
        type: 'NATIVE_ARCHIVE',
        payload: { project: currentProject, filename, content: draft }
      });
      if (res.ok) {
        setArchiveTitle('');
        void refreshArchivesQuietly();
      }
      showToast(res.message, !res.ok);
    } finally {
      workingRef.current = false;
      setIsWorking(false);
    }
  }, [
    activeToolId,
    archiveTitle,
    currentProject,
    draft,
    refreshArchivesQuietly,
    sendExtMessage,
    setIsWorking,
    showToast,
    workingRef
  ]);

  const handleRefreshArchives = useCallback(async () => {
    if (workingRef.current) return;
    workingRef.current = true;
    setIsWorking(true);
    try {
      const res = await refreshArchivesQuietly();
      if (!res.ok) {
        showToast(res.message, true);
        return;
      }
      showToast(`已加载 ${res.data?.files?.length ?? 0} 个归档文件`);
    } finally {
      workingRef.current = false;
      setIsWorking(false);
    }
  }, [refreshArchivesQuietly, setIsWorking, showToast, workingRef]);

  const handleReadArchive = useCallback(
    async (entry: ArchiveFileEntry) => {
      if (workingRef.current) return;
      workingRef.current = true;
      setIsWorking(true);
      try {
        const res = await sendExtMessage<NativeActionResult<{ content: string }>>({
          type: 'NATIVE_READ_ARCHIVE',
          payload: { project: entry.project, filename: entry.filename }
        });
        if (!res.ok || !res.data) {
          showToast(res.message, true);
          return;
        }
        previewTargetRef.current = entry;
        setPreviewTarget(entry);
        setPreviewText(res.data.content);
      } finally {
        workingRef.current = false;
        setIsWorking(false);
      }
    },
    [sendExtMessage, setIsWorking, showToast, workingRef]
  );

  const handleDeleteArchive = useCallback(
    async (entry: ArchiveFileEntry) => {
      if (workingRef.current) return;
      workingRef.current = true;
      setIsWorking(true);
      try {
        const res = await sendExtMessage({
          type: 'NATIVE_DELETE_ARCHIVE',
          payload: { project: entry.project, filename: entry.filename }
        });
        if (!res.ok) {
          showToast(res.message, true);
          return;
        }
        const currentPreview = previewTargetRef.current;
        if (
          currentPreview?.project === entry.project &&
          currentPreview?.filename === entry.filename
        ) {
          previewTargetRef.current = null;
          setPreviewTarget(null);
          setPreviewText('');
        }
        setArchiveFiles((prev) =>
          prev.filter((f) => !(f.project === entry.project && f.filename === entry.filename))
        );
        showToast(res.message);
      } finally {
        workingRef.current = false;
        setIsWorking(false);
      }
    },
    [sendExtMessage, setIsWorking, showToast, workingRef]
  );

  const handleOpenArchiveDir = useCallback(
    async (project?: string) => {
      const res = await sendExtMessage({
        type: 'NATIVE_OPEN_ARCHIVE_DIR',
        payload: project ? { project } : {}
      });
      showToast(res.message, !res.ok);
    },
    [sendExtMessage, showToast]
  );

  const handleUpdateStorageSettings = useCallback(
    async (syncEnabled: boolean, moveDownloads: boolean) => {
      if (workingRef.current) return;
      workingRef.current = true;
      setIsWorking(true);
      try {
        const res = await sendExtMessage<NativeActionResult<StorageStatus>>({
          type: 'NATIVE_SET_STORAGE_SETTINGS',
          payload: { syncEnabled, moveDownloads }
        });
        if (res.ok && res.data) {
          setStorageStatus(res.data);
          void refreshArchivesQuietly();
          onStorageSynced?.();
        }
        showToast(res.message, !res.ok);
      } finally {
        workingRef.current = false;
        setIsWorking(false);
      }
    },
    [onStorageSynced, refreshArchivesQuietly, sendExtMessage, setIsWorking, showToast, workingRef]
  );

  const handleBackfillDrive = useCallback(async () => {
    if (workingRef.current) return;
    workingRef.current = true;
    setIsWorking(true);
    showToast('正在补传本地素材到云盘…');
    try {
      const res = await sendExtMessage(
        { type: 'NATIVE_BACKFILL_DRIVE', payload: {} },
        DRIVE_COPY_TIMEOUT_MS
      );
      if (res.ok) {
        void refreshArchivesQuietly();
        onStorageSynced?.();
      }
      showToast(res.message, !res.ok);
    } finally {
      workingRef.current = false;
      setIsWorking(false);
    }
  }, [onStorageSynced, refreshArchivesQuietly, sendExtMessage, setIsWorking, showToast, workingRef]);

  return {
    archiveProjects,
    archiveFiles,
    storageStatus,
    previewTarget,
    previewText,
    archiveTitle,
    setArchiveTitle,
    refreshArchivesQuietly,
    refreshStorageStatus,
    archiveLocally,
    handleRefreshArchives,
    handleReadArchive,
    handleDeleteArchive,
    handleOpenArchiveDir,
    handleUpdateStorageSettings,
    handleBackfillDrive
  };
}
