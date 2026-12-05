import { buildDownloadSubpath, MediaSyncEvent, NativeActionResult } from '@workspace/shared';
import {
  detectMediaDownloadSync,
  extractProjectFromDownloadPath,
  inferMediaToolFromTabs,
  mayBeFlowSignedDownload
} from '../adapters/download-matcher';
import { NATIVE_HOST_NAME } from './native-bridge';

interface PendingDownloadRecord {
  project: string;
  toolId: string;
  at: number;
}

const PENDING_DOWNLOAD_STORAGE_KEY = 'pendingMediaDownloads';
const PENDING_DOWNLOAD_TTL_MS = 2 * 60 * 60 * 1000;
const pendingMediaDownloads = new Map<number, PendingDownloadRecord>();
let pendingDlQueue: Promise<void> = Promise.resolve();

function enqueuePendingDlOp(task: () => Promise<void>): Promise<void> {
  const next = pendingDlQueue.then(task, task);
  pendingDlQueue = next.catch(() => {});
  return next;
}

function prunePendingDownloadsMap(
  raw: Record<string, PendingDownloadRecord> | undefined,
  now = Date.now()
): Record<string, PendingDownloadRecord> {
  const entries = Object.entries(raw ?? {})
    .filter(([, rec]) => rec && typeof rec.at === 'number' && now - rec.at < PENDING_DOWNLOAD_TTL_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, 100);
  return Object.fromEntries(entries);
}

async function savePendingDownload(
  downloadId: number,
  info: { project: string; toolId: string }
): Promise<void> {
  const record: PendingDownloadRecord = { ...info, at: Date.now() };
  pendingMediaDownloads.set(downloadId, record);
  await enqueuePendingDlOp(async () => {
    try {
      const res = await chrome.storage.session?.get(PENDING_DOWNLOAD_STORAGE_KEY);
      const map = prunePendingDownloadsMap(
        res?.[PENDING_DOWNLOAD_STORAGE_KEY] as Record<string, PendingDownloadRecord> | undefined
      );
      map[String(downloadId)] = record;
      await chrome.storage.session?.set({
        [PENDING_DOWNLOAD_STORAGE_KEY]: prunePendingDownloadsMap(map)
      });
    } catch {
      // 忽略旧环境不支持 session storage 的情况
    }
  });
}

async function takePendingDownload(downloadId: number): Promise<PendingDownloadRecord | undefined> {
  const fromMem = pendingMediaDownloads.get(downloadId);
  pendingMediaDownloads.delete(downloadId);
  let fromSession: PendingDownloadRecord | undefined;
  await enqueuePendingDlOp(async () => {
    try {
      const res = await chrome.storage.session?.get(PENDING_DOWNLOAD_STORAGE_KEY);
      const map = prunePendingDownloadsMap(
        res?.[PENDING_DOWNLOAD_STORAGE_KEY] as Record<string, PendingDownloadRecord> | undefined
      );
      fromSession = map[String(downloadId)];
      delete map[String(downloadId)];
      await chrome.storage.session?.set({ [PENDING_DOWNLOAD_STORAGE_KEY]: map });
    } catch {
      // 忽略异常
    }
  });
  return fromMem ?? fromSession;
}

export function registerDownloadListeners(
  flashActionBadge: (text: string, color: string) => void,
  linkToStoryboard?: (download: {
    project: string;
    toolId: string;
    filename: string;
  }) => Promise<string | undefined>
): void {
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    const syncMatched = detectMediaDownloadSync(item);
    const needTabCheck = !syncMatched && mayBeFlowSignedDownload(item);
    if (!syncMatched && !needTabCheck) return false;

    (async () => {
      try {
        let toolId = syncMatched;
        if (!toolId && needTabCheck) {
          const [[activeTab], allTabs] = await Promise.all([
            chrome.tabs.query({ active: true, lastFocusedWindow: true }),
            chrome.tabs.query({})
          ]);
          toolId = inferMediaToolFromTabs(item, activeTab, allTabs);
        }
        if (!toolId) {
          suggest();
          return;
        }

        const { currentProject, autoOrganizeDownloads } = await chrome.storage.local.get([
          'currentProject',
          'autoOrganizeDownloads'
        ]);
        if (autoOrganizeDownloads === false) {
          suggest();
          return;
        }
        const projectName =
          typeof currentProject === 'string' && currentProject.trim()
            ? currentProject.trim()
            : '默认项目';
        await savePendingDownload(item.id, { project: projectName, toolId });
        suggest({
          filename: buildDownloadSubpath(projectName, toolId, item.filename),
          conflictAction: 'uniquify'
        });
      } catch {
        suggest();
      }
    })();

    return true;
  });

  chrome.downloads.onChanged.addListener((delta) => {
    if (delta.state?.current === 'interrupted') {
      void takePendingDownload(delta.id);
      return;
    }
    if (delta.state?.current !== 'complete') return;

    (async () => {
      try {
        const tracked = await takePendingDownload(delta.id);
        const [item] = await chrome.downloads.search({ id: delta.id });
        if (!item?.filename) return;
        const fromPath = extractProjectFromDownloadPath(item.filename);
        if (!tracked && !fromPath) return;

        const project = tracked?.project || fromPath || '默认项目';
        const fallbackFilename = item.filename.replace(/\\/g, '/').split('/').pop() || 'media';
        chrome.runtime.sendNativeMessage(
          NATIVE_HOST_NAME,
          {
            action: 'SYNC_MEDIA_FILE',
            payload: { sourcePath: item.filename, project }
          },
          async (resp: NativeActionResult<{ filename?: string }> | undefined) => {
            const err = chrome.runtime.lastError;
            const ok = !err && Boolean(resp?.ok);
            const filename = resp?.data?.filename || fallbackFilename;
            const message = err
              ? `归集失败（${err.message}）`
              : resp?.message || (ok ? `已归集 ${filename}` : '素材归集失败');
            const linkedItem =
              ok && tracked
                ? await linkToStoryboard?.({ project, toolId: tracked.toolId, filename }).catch(
                    () => undefined
                  )
                : undefined;
            const event: MediaSyncEvent = {
              ...(linkedItem ? { linkedItem } : {}),
              ok,
              project,
              filename,
              message,
              at: Date.now()
            };
            flashActionBadge(ok ? '✓' : '!', ok ? '#34a853' : '#ea4335');
            chrome.storage.local.set({
              mediaUpdatedAt: Date.now(),
              lastMediaSync: event
            });
          }
        );
      } catch {
        // 忽略后台下载查询或原生通道未绑定时的错误
      }
    })();
  });
}
