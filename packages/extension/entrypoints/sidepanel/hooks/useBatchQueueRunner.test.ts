// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ActionResult, NativeActionResult, PageHealthStatus, StoryboardItem } from '@workspace/shared';
import { useBatchQueueRunner } from './useBatchQueueRunner';

function okHealth(): NativeActionResult<PageHealthStatus> {
  return {
    ok: true,
    message: '页面可派发',
    data: { url: 'https://flow.google.com/project/p1', alert: null, submitReady: true }
  };
}

describe('useBatchQueueRunner', () => {
  it('dispatches pending video and music items sequentially with cooldown and completes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const items: StoryboardItem[] = [
      { id: 's1', text: 'Shot 1 wide angle', done: false },
      { id: 'm1', text: '95 BPM synth pulse', done: false, kind: 'music' }
    ];
    const dispatchTextTo = vi.fn(
      async (): Promise<ActionResult> => ({ ok: true, message: '已提交' })
    );
    const probeHealth = vi.fn(async () => okHealth());
    const showToast = vi.fn();

    const { result, rerender } = renderHook(
      ({ list }) =>
        useBatchQueueRunner({
          storyboardItems: list,
          queueTargetTool: 'flow',
          dispatchTextTo,
          showToast,
          probeHealth,
          postDispatchCheckDelayMs: 0
        }),
      { initialProps: { list: items } }
    );

    act(() => {
      result.current.updateConfig({ baseDelaySec: 2, jitterSec: 0, waitForDownload: false });
      result.current.start();
    });

    await waitFor(() => {
      expect(dispatchTextTo).toHaveBeenCalledTimes(1);
    });
    expect(dispatchTextTo).toHaveBeenLastCalledWith('flow', 'Shot 1 wide angle', {
      markStoryboardId: 's1',
      autoSubmit: true
    });

    // Mark s1 done externally as normal sidepanel does
    const afterFirst: StoryboardItem[] = [{ ...items[0], done: true }, items[1]];
    rerender({ list: afterFirst });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });

    await waitFor(() => {
      expect(dispatchTextTo).toHaveBeenCalledTimes(2);
    });
    expect(dispatchTextTo).toHaveBeenLastCalledWith('flowmusic', '95 BPM synth pulse', {
      markStoryboardId: 'm1',
      autoSubmit: true
    });

    await waitFor(() => {
      expect(result.current.status).toBe('completed');
    });
    expect(result.current.completedInRun).toBe(2);
    vi.useRealTimers();
  });

  it('pauses immediately when preflight detects rate-limit alert', async () => {
    const items: StoryboardItem[] = [{ id: 's1', text: 'Shot 1', done: false }];
    const dispatchTextTo = vi.fn(
      async (): Promise<ActionResult> => ({ ok: true, message: 'ok' })
    );
    const probeHealth = vi.fn(
      async (): Promise<NativeActionResult<PageHealthStatus>> => ({
        ok: true,
        message: 'Too many requests',
        data: {
          url: 'https://flow.google.com/project/p1',
          alert: { kind: 'rate_limit', text: 'Too many requests. Please try again later.' },
          submitReady: false
        }
      })
    );
    const showToast = vi.fn();

    const { result } = renderHook(() =>
      useBatchQueueRunner({
        storyboardItems: items,
        queueTargetTool: 'flow',
        dispatchTextTo,
        showToast,
        probeHealth,
        postDispatchCheckDelayMs: 0
      })
    );

    act(() => {
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('paused');
    });
    expect(dispatchTextTo).not.toHaveBeenCalled();
    expect(result.current.pauseReason).toContain('Too many requests');
  });

  it('waits for download completion and supports advanceNow skip', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const items: StoryboardItem[] = [
      { id: 's1', text: 'Shot 1', done: false },
      { id: 's2', text: 'Shot 2', done: false }
    ];
    const dispatchTextTo = vi.fn(
      async (): Promise<ActionResult> => ({ ok: true, message: 'ok' })
    );
    const probeHealth = vi.fn(async () => okHealth());
    const showToast = vi.fn();

    const { result, rerender } = renderHook(
      ({ list }) =>
        useBatchQueueRunner({
          storyboardItems: list,
          queueTargetTool: 'flow',
          dispatchTextTo,
          showToast,
          probeHealth,
          postDispatchCheckDelayMs: 0
        }),
      { initialProps: { list: items } }
    );

    act(() => {
      result.current.updateConfig({
        baseDelaySec: 10,
        jitterSec: 0,
        waitForDownload: true,
        downloadTimeoutSec: 60
      });
      result.current.start();
    });

    await waitFor(() => {
      expect(result.current.status).toBe('waiting_download');
    });

    // Simulate download tracker linking file to s1
    rerender({
      list: [
        { ...items[0], done: true, downloadedFile: 'clip-1.mp4' },
        items[1]
      ]
    });

    await waitFor(() => {
      expect(result.current.status).toBe('waiting_cooldown');
    });

    // Skip cooldown immediately with advanceNow
    act(() => {
      result.current.advanceNow();
    });

    await waitFor(() => {
      expect(dispatchTextTo).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe('completed');
    });
    vi.useRealTimers();
  });

  it('dispatches repeatCount=2 twice and only marks done on the final attempt', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const items: StoryboardItem[] = [{ id: 's1', text: 'Hero macro shot', done: false, repeatCount: 2 }];
    const dispatchTextTo = vi.fn(
      async (): Promise<ActionResult> => ({ ok: true, message: 'ok' })
    );
    const probeHealth = vi.fn(async () => okHealth());
    const showToast = vi.fn();

    const { result } = renderHook(() =>
      useBatchQueueRunner({
        storyboardItems: items,
        queueTargetTool: 'flow',
        dispatchTextTo,
        showToast,
        probeHealth,
        postDispatchCheckDelayMs: 0
      })
    );

    act(() => {
      result.current.updateConfig({ baseDelaySec: 2, jitterSec: 0, waitForDownload: false });
      result.current.start();
    });

    await waitFor(() => {
      expect(dispatchTextTo).toHaveBeenCalledTimes(1);
    });
    expect(dispatchTextTo).toHaveBeenNthCalledWith(1, 'flow', 'Hero macro shot', {
      autoSubmit: true
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });

    await waitFor(() => {
      expect(dispatchTextTo).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe('completed');
    });
    expect(dispatchTextTo).toHaveBeenNthCalledWith(2, 'flow', 'Hero macro shot', {
      markStoryboardId: 's1',
      autoSubmit: true
    });
    expect(result.current.completedInRun).toBe(2);
    vi.useRealTimers();
  });
});
