// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActionResult, ArchiveFileEntry, ExtensionMessage, StorageStatus } from '@workspace/shared';
import { useArchives } from './useArchives';

afterEach(() => {
  vi.restoreAllMocks();
});

const SAMPLE_ENTRY: ArchiveFileEntry = {
  project: '默认项目',
  filename: 'shot-notes.md',
  path: '/tmp/archives/默认项目/shot-notes.md',
  updatedAt: 1700000000,
  sizeBytes: 256
};

const OTHER_ENTRY: ArchiveFileEntry = {
  project: '默认项目',
  filename: 'bgm-ideas.md',
  path: '/tmp/archives/默认项目/bgm-ideas.md',
  updatedAt: 1700000100,
  sizeBytes: 128
};

const SAMPLE_STATUS: StorageStatus = {
  detectedMount: '/Volumes/GoogleDrive',
  driveRunning: true,
  syncEnabled: true,
  moveDownloads: false,
  activeDir: '/tmp/archives',
  ffmpegAvailable: true
};

function setupHook(overrides?: {
  draft?: string;
  sendExtMessage?: <T extends ActionResult = ActionResult>(
    msg: ExtensionMessage,
    timeoutMs?: number
  ) => Promise<T>;
  onStorageSynced?: () => void;
}) {
  const isWorkingRef = { current: false };
  const setIsWorking = vi.fn((working: boolean) => {
    isWorkingRef.current = working;
  });
  const showToast = vi.fn();
  const sendExtMessage =
    overrides?.sendExtMessage ??
    (vi.fn(async (msg: ExtensionMessage) => {
      if (msg.type === 'NATIVE_LIST_ARCHIVES') {
        return {
          ok: true,
          message: 'ok',
          data: { projects: ['默认项目', '短片B'], files: [SAMPLE_ENTRY, OTHER_ENTRY] }
        } as ActionResult;
      }
      if (msg.type === 'NATIVE_READ_ARCHIVE') {
        return {
          ok: true,
          message: 'ok',
          data: { content: '# 第一镜分镜脚本' }
        } as ActionResult;
      }
      if (msg.type === 'NATIVE_GET_STORAGE_STATUS' || msg.type === 'NATIVE_SET_STORAGE_SETTINGS') {
        return {
          ok: true,
          message: '存储设置已更新',
          data: SAMPLE_STATUS
        } as ActionResult;
      }
      return { ok: true, message: '操作成功' } as ActionResult;
    }) as <T extends ActionResult = ActionResult>(msg: ExtensionMessage) => Promise<T>);

  const hook = renderHook(
    ({ draft }) =>
      useArchives({
        currentProject: '默认项目',
        draft,
        activeToolId: 'gemini',
        isWorking: isWorkingRef.current,
        isWorkingRef,
        setIsWorking,
        sendExtMessage,
        showToast,
        onStorageSynced: overrides?.onStorageSynced
      }),
    { initialProps: { draft: overrides?.draft ?? '夜雨霓虹镜头描述' } }
  );

  return { ...hook, isWorkingRef, setIsWorking, showToast, sendExtMessage };
}

describe('useArchives', () => {
  it('refreshes archives and archives local draft with extension normalization', async () => {
    const { result, sendExtMessage, showToast } = setupHook({ draft: '镜头草稿内容' });

    await act(async () => {
      await result.current.handleRefreshArchives();
    });
    expect(result.current.archiveProjects).toEqual(['默认项目', '短片B']);
    expect(result.current.archiveFiles).toHaveLength(2);
    expect(showToast).toHaveBeenCalledWith('已加载 2 个归档文件');

    act(() => {
      result.current.setArchiveTitle('scene-01');
    });
    await act(async () => {
      await result.current.archiveLocally();
    });
    expect(sendExtMessage).toHaveBeenCalledWith({
      type: 'NATIVE_ARCHIVE',
      payload: {
        project: '默认项目',
        filename: 'scene-01.md',
        content: '镜头草稿内容'
      }
    });
    expect(result.current.archiveTitle).toBe('');

    act(() => {
      result.current.setArchiveTitle('notes.txt');
    });
    await act(async () => {
      await result.current.archiveLocally();
    });
    expect(sendExtMessage).toHaveBeenCalledWith({
      type: 'NATIVE_ARCHIVE',
      payload: {
        project: '默认项目',
        filename: 'notes.txt',
        content: '镜头草稿内容'
      }
    });
  });

  it('reads an archive and clears previewTarget + previewText cleanly only when deleting the active preview', async () => {
    const { result } = setupHook();

    await act(async () => {
      await result.current.handleRefreshArchives();
    });
    await act(async () => {
      await result.current.handleReadArchive(SAMPLE_ENTRY);
    });
    expect(result.current.previewTarget).toEqual(SAMPLE_ENTRY);
    expect(result.current.previewText).toBe('# 第一镜分镜脚本');

    // Deleting a different file preserves the active preview
    await act(async () => {
      await result.current.handleDeleteArchive(OTHER_ENTRY);
    });
    expect(result.current.previewTarget).toEqual(SAMPLE_ENTRY);
    expect(result.current.previewText).toBe('# 第一镜分镜脚本');
    expect(result.current.archiveFiles).toEqual([SAMPLE_ENTRY]);

    // Deleting the open preview clears both previewTarget and previewText cleanly
    await act(async () => {
      await result.current.handleDeleteArchive(SAMPLE_ENTRY);
    });
    expect(result.current.previewTarget).toBeNull();
    expect(result.current.previewText).toBe('');
    expect(result.current.archiveFiles).toEqual([]);
  });

  it('prevents concurrent re-entrant operations via isWorkingRef and resets in finally on rejection', async () => {
    let rejectFirst!: (reason?: unknown) => void;
    let callCount = 0;
    const sendExtMessage = vi.fn((msg: ExtensionMessage) => {
      callCount += 1;
      if (msg.type === 'NATIVE_READ_ARCHIVE' && callCount === 1) {
        return new Promise<ActionResult>((_resolve, reject) => {
          rejectFirst = reject;
        });
      }
      return Promise.resolve({
        ok: true,
        message: 'ok',
        data: { content: 'recovered' }
      } as ActionResult);
    }) as <T extends ActionResult = ActionResult>(msg: ExtensionMessage) => Promise<T>;

    const { result, isWorkingRef, setIsWorking } = setupHook({ sendExtMessage });

    let firstPromise!: Promise<void>;
    act(() => {
      firstPromise = result.current.handleReadArchive(SAMPLE_ENTRY);
    });
    expect(isWorkingRef.current).toBe(true);

    // Concurrent calls should be ignored while in flight
    await act(async () => {
      await result.current.handleDeleteArchive(SAMPLE_ENTRY);
      await result.current.handleRefreshArchives();
    });
    expect(sendExtMessage).toHaveBeenCalledTimes(1);

    await expect(
      act(async () => {
        rejectFirst(new Error('IPC disconnected'));
        await firstPromise;
      })
    ).rejects.toThrow('IPC disconnected');

    // finally block always releases working state
    expect(isWorkingRef.current).toBe(false);
    expect(setIsWorking).toHaveBeenLastCalledWith(false);

    // Subsequent call works normally
    await act(async () => {
      await result.current.handleReadArchive(SAMPLE_ENTRY);
    });
    expect(result.current.previewText).toBe('recovered');
  });

  it('updates storage settings and triggers archive refresh + onStorageSynced callback', async () => {
    const onStorageSynced = vi.fn();
    const { result, sendExtMessage, showToast } = setupHook({ onStorageSynced });

    await act(async () => {
      await result.current.handleUpdateStorageSettings(true, false);
    });

    expect(sendExtMessage).toHaveBeenCalledWith({
      type: 'NATIVE_SET_STORAGE_SETTINGS',
      payload: { syncEnabled: true, moveDownloads: false }
    });
    expect(result.current.storageStatus).toEqual(SAMPLE_STATUS);
    expect(onStorageSynced).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith('存储设置已更新', false);
  });
});
