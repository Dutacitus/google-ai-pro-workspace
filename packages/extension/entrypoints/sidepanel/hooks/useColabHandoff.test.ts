// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActionResult, ExtensionMessage } from '@workspace/shared';
import { COLAB_LINK_POLL_MS, COLAB_WATCH_INTERVAL_MS, useColabHandoff } from './useColabHandoff';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NOTEBOOK = 'https://colab.research.google.com/drive/abc';

function setup(status: Array<Record<string, unknown>>) {
  vi.useFakeTimers();
  vi.stubGlobal('chrome', {
    storage: { local: { get: vi.fn(), set: vi.fn() } }
  });
  const sent: ExtensionMessage[] = [];
  const sendExtMessage = vi.fn(async (msg: ExtensionMessage) => {
    sent.push(msg);
    if (msg.type === 'NATIVE_EXPORT_COLAB_NOTEBOOK') {
      return {
        ok: true,
        message: '已导出',
        data: { filename: 'n.ipynb', path: '/n', driveReady: true, planApplied: true, outputs: [] }
      };
    }
    if (msg.type === 'NATIVE_GET_COLAB_STATUS') {
      return { ok: true, message: 'ok', data: { driveReady: true, ...status.shift() } };
    }
    return { ok: true, message: 'ok' };
  }) as unknown as <T extends ActionResult = ActionResult>(msg: ExtensionMessage) => Promise<T>;
  const showToast = vi.fn();
  const switchTool = vi.fn();
  const hook = renderHook(() =>
    useColabHandoff({
      currentProjectRef: { current: '短片' },
      sendExtMessage,
      setIsWorking: vi.fn(),
      switchTool,
      showToast,
      openArchiveFile: vi.fn(),
      refreshProjectMedia: vi.fn(async () => undefined)
    })
  );
  return { hook, sent, showToast, switchTool };
}

describe('useColabHandoff', () => {
  it('opens the notebook once Drive assigns a link, then reports the synced render', async () => {
    const { hook, sent, switchTool } = setup([
      { outputs: [] },
      { outputs: [], notebookUrl: NOTEBOOK },
      {
        outputs: [{ filename: 'colab_final_1.mp4', sizeBytes: 9, updatedAt: 1 }],
        notebookUrl: NOTEBOOK
      }
    ]);
    await act(async () => {
      const done = hook.result.current.handleOpenColabComposer();
      await vi.advanceTimersByTimeAsync(COLAB_LINK_POLL_MS * 2);
      await done;
    });
    expect(sent).toContainEqual({
      type: 'OPEN_TOOL_URL',
      payload: { url: NOTEBOOK, reload: true }
    });
    expect(switchTool).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(COLAB_WATCH_INTERVAL_MS);
    });
    expect(hook.result.current.colabNotice).toMatchObject({
      project: '短片',
      playFilename: 'colab_final_1.mp4'
    });
  });

  it('falls back to the Colab home page with a hint when no link appears', async () => {
    const { hook, switchTool } = setup(Array.from({ length: 20 }, () => ({ outputs: [] })));
    await act(async () => {
      const done = hook.result.current.handleOpenColabComposer();
      await vi.advanceTimersByTimeAsync(COLAB_LINK_POLL_MS * 11);
      await done;
    });
    expect(switchTool).toHaveBeenCalledWith('colab');
    expect(hook.result.current.colabNotice?.message).toContain('暂时拿不到直达链接');
  });
});
