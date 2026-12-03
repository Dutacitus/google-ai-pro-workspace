import { useCallback, useState } from 'react';
import {
  ActionResult,
  ArchiveFileEntry,
  buildDefaultArchiveFilename,
  ExtensionMessage,
  NativeActionResult,
  StorageStatus,
  ToolId
} from '@workspace/shared';

interface UseArchivesOptions {
  currentProject: string;
  draft: string;
  activeToolId: ToolId | null;
  isWorking: boolean;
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
    if (!draft.trim() || isWorking) return;
    setIsWorking(true);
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
    setIsWorking(false);
    if (res.ok) {
      setArchiveTitle('');
      void refreshArchivesQuietly();
    }
    showToast(res.message, !res.ok);
  }, [
    activeToolId,
    archiveTitle,
    currentProject,
    draft,
    isWorking,
    refreshArchivesQuietly,
    sendExtMessage,
    setIsWorking,
    showToast
  ]);

  const handleRefreshArchives = useCallback(async () => {
    setIsWorking(true);
    const res = await refreshArchivesQuietly();
    setIsWorking(false);
    if (!res.ok) {
      showToast(res.message, true);
      return;
    }
    showToast(`已加载 ${res.data?.files?.length ?? 0} 个归档文件`);
  }, [refreshArchivesQuietly, setIsWorking, showToast]);

  const handleReadArchive = useCallback(
    async (entry: ArchiveFileEntry) => {
      setIsWorking(true);
      const res = await sendExtMessage<NativeActionResult<{ content: string }>>({
        type: 'NATIVE_READ_ARCHIVE',
        payload: { project: entry.project, filename: entry.filename }
      });
      setIsWorking(false);
      if (!res.ok || !res.data) {
        showToast(res.message, true);
        return;
      }
      setPreviewTarget(entry);
      setPreviewText(res.data.content);
    },
    [sendExtMessage, setIsWorking, showToast]
  );

  const handleDeleteArchive = useCallback(
    async (entry: ArchiveFileEntry) => {
      setIsWorking(true);
      const res = await sendExtMessage({
        type: 'NATIVE_DELETE_ARCHIVE',
        payload: { project: entry.project, filename: entry.filename }
      });
      setIsWorking(false);
      if (!res.ok) {
        showToast(res.message, true);
        return;
      }
      setPreviewTarget((prev) => {
        if (prev?.project === entry.project && prev?.filename === entry.filename) {
          setPreviewText('');
          return null;
        }
        return prev;
      });
      setArchiveFiles((prev) =>
        prev.filter((f) => !(f.project === entry.project && f.filename === entry.filename))
      );
      showToast(res.message);
    },
    [sendExtMessage, setIsWorking, showToast]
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
      setIsWorking(true);
      const res = await sendExtMessage<NativeActionResult<StorageStatus>>({
        type: 'NATIVE_SET_STORAGE_SETTINGS',
        payload: { syncEnabled, moveDownloads }
      });
      setIsWorking(false);
      if (res.ok && res.data) {
        setStorageStatus(res.data);
        void refreshArchivesQuietly();
        onStorageSynced?.();
      }
      showToast(res.message, !res.ok);
    },
    [onStorageSynced, refreshArchivesQuietly, sendExtMessage, setIsWorking, showToast]
  );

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
    handleUpdateStorageSettings
  };
}
