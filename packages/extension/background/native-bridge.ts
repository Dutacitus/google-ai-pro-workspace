import { ActionResult, ComposeProgressEvent } from '@workspace/shared';

export const NATIVE_HOST_NAME = 'ai.workspace.native_host';

interface ActiveComposeJob {
  port: chrome.runtime.Port;
  settled: boolean;
  cancelRequested: boolean;
  finish: (resp: unknown) => void;
}

let activeComposeJob: ActiveComposeJob | null = null;

export function forwardNativeMessage(
  payload: Record<string, unknown>,
  sendResponse: (r: unknown) => void
): void {
  try {
    chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, payload, (response) => {
      if (chrome.runtime.lastError) {
        sendResponse({
          ok: false,
          message: `原生通道未绑定：${chrome.runtime.lastError.message}`
        });
      } else {
        sendResponse(response ?? { ok: false, message: '原生宿主返回空响应' });
      }
    });
  } catch (err) {
    sendResponse({
      ok: false,
      message: `调用原生通道异常：${String(err)}`
    });
  }
}

export function startStreamingCompose(
  action: 'COMPOSE_PROJECT_VIDEO' | 'COMPOSE_IMAGE_VIDEO',
  payload: Record<string, unknown>,
  sendResponse: (r: unknown) => void
): void {
  if (activeComposeJob && !activeComposeJob.settled) {
    sendResponse({
      ok: false,
      message: '已有合成任务正在进行中，请先等待完成或点击「取消合成」'
    } satisfies ActionResult);
    return;
  }

  let port: chrome.runtime.Port;
  try {
    port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
  } catch (err) {
    sendResponse({
      ok: false,
      message: `启动合成原生连接失败：${String(err)}`
    } satisfies ActionResult);
    return;
  }

  const job: ActiveComposeJob = {
    port,
    settled: false,
    cancelRequested: false,
    finish: (resp: unknown) => {
      if (job.settled) return;
      job.settled = true;
      if (activeComposeJob === job) {
        activeComposeJob = null;
      }
      void chrome.storage.local.set({ composeProgress: null });
      try {
        port.disconnect();
      } catch {
        // 忽略已断开端口异常
      }
      sendResponse(resp);
    }
  };
  activeComposeJob = job;

  const initialProgress: ComposeProgressEvent = {
    active: true,
    percent: 0,
    elapsedSec: 0,
    message: '正在准备 FFmpeg 合成...',
    updatedAt: Date.now()
  };
  void chrome.storage.local.set({ composeProgress: initialProgress });

  port.onMessage.addListener((rawMsg: unknown) => {
    const msg = rawMsg as {
      ok?: boolean;
      message?: string;
      data?: {
        event?: string;
        percent?: number;
        elapsedSec?: number;
        outTimeSec?: number;
        totalSec?: number;
      };
    };

    if (msg?.data?.event === 'progress') {
      const progressEvent: ComposeProgressEvent = {
        active: true,
        percent: typeof msg.data.percent === 'number' ? msg.data.percent : 0,
        elapsedSec: typeof msg.data.elapsedSec === 'number' ? msg.data.elapsedSec : 0,
        ...(typeof msg.data.outTimeSec === 'number' ? { outTimeSec: msg.data.outTimeSec } : {}),
        ...(typeof msg.data.totalSec === 'number' ? { totalSec: msg.data.totalSec } : {}),
        message: msg.message || '正在合成视频...',
        updatedAt: Date.now()
      };
      void chrome.storage.local.set({ composeProgress: progressEvent });
      return;
    }

    job.finish(msg ?? { ok: false, message: '原生宿主返回空响应' });
  });

  port.onDisconnect.addListener(() => {
    if (job.settled) return;
    const errMsg = chrome.runtime.lastError?.message;
    job.finish({
      ok: false,
      message: job.cancelRequested
        ? '已取消视频合成'
        : errMsg
        ? `原生连接中断：${errMsg}`
        : '合成连接意外断开'
    } satisfies ActionResult);
  });

  try {
    port.postMessage({
      action,
      payload: { ...payload, streamProgress: true }
    });
  } catch (err) {
    job.finish({
      ok: false,
      message: `发送合成指令失败：${String(err)}`
    } satisfies ActionResult);
  }
}

export function cancelActiveCompose(): ActionResult {
  if (!activeComposeJob || activeComposeJob.settled) {
    void chrome.storage.local.set({ composeProgress: null });
    return { ok: true, message: '当前没有正在进行的合成任务' };
  }
  activeComposeJob.cancelRequested = true;
  try {
    activeComposeJob.port.postMessage({ action: 'CANCEL_COMPOSE' });
    return { ok: true, message: '已发送取消指令，正在终止 FFmpeg 并清理临时文件...' };
  } catch {
    activeComposeJob.finish({ ok: false, message: '已取消视频合成' } satisfies ActionResult);
    return { ok: true, message: '已取消视频合成' };
  }
}
