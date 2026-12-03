import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelActiveCompose, NATIVE_HOST_NAME, startStreamingCompose } from './native-bridge';

afterEach(() => {
  vi.unstubAllGlobals();
});

interface MockPort {
  onMessage: { addListener: (fn: (msg: unknown) => void) => void };
  onDisconnect: { addListener: (fn: () => void) => void };
  postMessage: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  emitMessage: (msg: unknown) => void;
  emitDisconnect: () => void;
}

function createMockPort(): MockPort {
  const msgListeners: Array<(msg: unknown) => void> = [];
  const disconnectListeners: Array<() => void> = [];
  return {
    onMessage: {
      addListener: (fn) => msgListeners.push(fn)
    },
    onDisconnect: {
      addListener: (fn) => disconnectListeners.push(fn)
    },
    postMessage: vi.fn(),
    disconnect: vi.fn(),
    emitMessage: (msg) => msgListeners.forEach((fn) => fn(msg)),
    emitDisconnect: () => disconnectListeners.forEach((fn) => fn())
  };
}

describe('native-bridge streaming compose', () => {
  it('streams progress updates, blocks concurrent jobs, supports cancel, and cleans up on completion', () => {
    const port = createMockPort();
    const localStore: Record<string, unknown> = {};
    const setMock = vi.fn((items: Record<string, unknown>) => {
      Object.assign(localStore, items);
      return Promise.resolve();
    });

    vi.stubGlobal('chrome', {
      runtime: {
        lastError: undefined,
        connectNative: vi.fn(() => port)
      },
      storage: {
        local: { set: setMock }
      }
    });

    const firstResp = vi.fn();
    startStreamingCompose(
      'COMPOSE_PROJECT_VIDEO',
      { project: '短片A', videoFilenames: ['a.mp4'] },
      firstResp
    );

    expect(chrome.runtime.connectNative).toHaveBeenCalledWith(NATIVE_HOST_NAME);
    expect(port.postMessage).toHaveBeenCalledWith({
      action: 'COMPOSE_PROJECT_VIDEO',
      payload: { project: '短片A', videoFilenames: ['a.mp4'], streamProgress: true }
    });
    expect((localStore.composeProgress as { percent: number; active: boolean }).active).toBe(true);

    // Concurrent job is rejected while active
    const secondResp = vi.fn();
    startStreamingCompose('COMPOSE_IMAGE_VIDEO', { project: '短片A', imageFilenames: ['1.png'] }, secondResp);
    expect(secondResp).toHaveBeenCalledWith({
      ok: false,
      message: '已有合成任务正在进行中，请先等待完成或点击「取消合成」'
    });

    // Progress event updates composeProgress without finishing job
    port.emitMessage({
      ok: true,
      message: '正在合成视频... 45%',
      data: { event: 'progress', percent: 45, elapsedSec: 3.2, outTimeSec: 2.1, totalSec: 5 }
    });
    expect(firstResp).not.toHaveBeenCalled();
    expect((localStore.composeProgress as { percent: number }).percent).toBe(45);

    // Cancel sends CANCEL_COMPOSE; then disconnect resolves as canceled
    const cancelRes = cancelActiveCompose();
    expect(cancelRes.ok).toBe(true);
    expect(port.postMessage).toHaveBeenCalledWith({ action: 'CANCEL_COMPOSE' });

    port.emitDisconnect();
    expect(firstResp).toHaveBeenCalledWith({ ok: false, message: '已取消视频合成' });
    expect(localStore.composeProgress).toBeNull();
    expect(port.disconnect).toHaveBeenCalledTimes(1);
  });
});
