// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActionResult, ExtensionMessage } from '@workspace/shared';
import { useProjectMedia } from './useProjectMedia';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubChromeStorage() {
  const localStore: Record<string, unknown> = {};
  const listeners = new Set<
    (changes: Record<string, chrome.storage.StorageChange>, areaName?: string) => void
  >();
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn((_key: string, cb?: (res: Record<string, unknown>) => void) => {
          cb?.(localStore);
          return Promise.resolve(localStore);
        }),
        set: vi.fn((items: Record<string, unknown>) => {
          Object.assign(localStore, items);
        })
      },
      onChanged: {
        addListener: vi.fn((fn) => listeners.add(fn)),
        removeListener: vi.fn((fn) => listeners.delete(fn))
      }
    }
  });
  return { localStore };
}

describe('useProjectMedia', () => {
  it('streams audio preview chunks into a Blob URL, revokes on close, and hides/restores media', async () => {
    const { localStore } = stubChromeStorage();
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-audio-1');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const sendExtMessage = vi.fn(async (msg: ExtensionMessage) => {
      if (msg.type === 'NATIVE_LIST_PROJECT_MEDIA') {
        return {
          ok: true,
          message: 'ok',
          data: {
            activeDir: '/tmp/ws',
            media: [
              {
                filename: 'bgm.mp3',
                kind: 'audio',
                path: '/tmp/ws/bgm.mp3',
                sizeBytes: 3,
                updatedAt: 100,
                source: 'workspace'
              }
            ]
          }
        } as ActionResult;
      }
      if (msg.type === 'NATIVE_READ_MEDIA_CHUNK') {
        return {
          ok: true,
          message: 'ok',
          data: {
            mimeType: 'audio/mpeg',
            base64: btoa('abc'),
            offsetBytes: 0,
            chunkLength: 3,
            totalBytes: 3,
            done: true
          }
        } as ActionResult;
      }
      return { ok: true, message: 'ok' } as ActionResult;
    }) as <T extends ActionResult = ActionResult>(msg: ExtensionMessage) => Promise<T>;

    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useProjectMedia({
        currentProject: '默认项目',
        currentProjectRef: { current: '默认项目' },
        mountTimeRef: { current: Date.now() },
        sendExtMessage,
        refreshArchivesQuietly: vi.fn().mockResolvedValue({ ok: true }),
        setIsWorking: vi.fn(),
        setActiveTab: vi.fn(),
        switchTool: vi.fn(),
        showToast
      })
    );

    await waitFor(() => {
      expect(result.current.visibleProjectMedia).toHaveLength(1);
    });

    await act(async () => {
      await result.current.handleLoadAudioPreview('默认项目', 'bgm.mp3');
    });

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(result.current.audioPreview?.url).toBe('blob:mock-audio-1');
    expect(result.current.audioPreview?.loading).toBe(false);

    act(() => {
      result.current.handleCloseAudioPreview();
    });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-audio-1');
    expect(result.current.audioPreview).toBeNull();

    act(() => {
      result.current.handleHideMedia('默认项目', 'bgm.mp3');
    });
    expect(result.current.visibleProjectMedia).toHaveLength(0);
    expect(result.current.hiddenProjectMedia).toHaveLength(1);
    expect(localStore.hiddenMediaByProject).toEqual({ 默认项目: ['bgm.mp3'] });

    act(() => {
      result.current.handleRestoreHiddenMedia('默认项目', 'bgm.mp3');
    });
    expect(result.current.visibleProjectMedia).toHaveLength(1);
  });
});

describe('useProjectMedia Colab handoff', () => {
  const setup = (driveReady: boolean) => {
    stubChromeStorage();
    const sent: ExtensionMessage[] = [];
    const sendExtMessage = vi.fn(async (msg: ExtensionMessage) => {
      sent.push(msg);
      if (msg.type === 'NATIVE_EXPORT_COLAB_NOTEBOOK') {
        return {
          ok: true,
          message: '下一步说明',
          data: { filename: 'GoogleAIWorkspace_Composer.ipynb', path: '/tmp/x', driveReady }
        };
      }
      return { ok: true, message: 'ok' };
    });
    const switchTool = vi.fn();
    const hook = renderHook(() =>
      useProjectMedia({
        currentProject: '短片X',
        currentProjectRef: { current: '短片X' },
        mountTimeRef: { current: 0 },
        sendExtMessage: sendExtMessage as <T extends ActionResult = ActionResult>(
          msg: ExtensionMessage
        ) => Promise<T>,
        refreshArchivesQuietly: vi.fn(async () => {}),
        setIsWorking: vi.fn(),
        setActiveTab: vi.fn(),
        switchTool,
        showToast: vi.fn()
      })
    );
    return { hook, sent, switchTool };
  };

  it('reveals the notebook and keeps the next steps visible when Drive is unavailable', async () => {
    const { hook, sent, switchTool } = setup(false);
    await act(() => hook.result.current.handleOpenColabComposer());

    expect(switchTool).toHaveBeenCalledWith('colab');
    expect(sent).toContainEqual({
      type: 'NATIVE_REVEAL_ARCHIVE_FILE',
      payload: { filename: 'GoogleAIWorkspace_Composer.ipynb' }
    });
    expect(hook.result.current.colabNotice).toEqual({ project: '短片X', message: '下一步说明' });
    act(() => hook.result.current.dismissColabNotice());
    expect(hook.result.current.colabNotice).toBeNull();
  });

  it('submits the workbench plan and flags a desktop host that ignores it', async () => {
    const { hook, sent } = setup(true);
    const plan = { videoFilenames: ['a.mp4'], audioFilename: 'bgm.mp3' };
    await act(() => hook.result.current.handleOpenColabComposer(plan));

    expect(sent).toContainEqual({
      type: 'NATIVE_EXPORT_COLAB_NOTEBOOK',
      payload: { project: '短片X', plan, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
    });
    // 桩响应没有 planApplied，等同旧版原生宿主
    expect(hook.result.current.colabNotice?.message).toContain('请更新桌面端');
  });

  it('does not open the file manager when the notebook already lives in Drive', async () => {
    const { hook, sent } = setup(true);
    await act(() => hook.result.current.handleOpenColabComposer());
    expect(sent.map((m) => m.type)).not.toContain('NATIVE_REVEAL_ARCHIVE_FILE');
  });
});
