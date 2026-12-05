import { ActionResult, ExtensionMessage, ToolId } from '@workspace/shared';

/** 云盘补传会复制整批视频素材，远超普通消息的等待时间 */
export const DRIVE_COPY_TIMEOUT_MS = 10 * 60 * 1000;

/** 向后台发送消息；超时、lastError 与抛出异常都收敛为 `{ ok: false }` */
export function sendExtMessage<T extends ActionResult = ActionResult>(
  msg: ExtensionMessage,
  timeoutMs = 25_000
): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const fail = (message: string) => settle({ ok: false, message } as T);
    const timer = setTimeout(() => fail('操作响应超时，请稍后重试'), timeoutMs);

    try {
      chrome.runtime.sendMessage(msg, (res: T | undefined) => {
        if (settled) return;
        if (chrome.runtime.lastError) {
          fail(chrome.runtime.lastError.message || '扩展通信失败');
        } else {
          settle(res ?? ({ ok: true, message: '已完成' } as T));
        }
      });
    } catch (err) {
      fail(err instanceof Error ? err.message : '扩展通信异常');
    }
  });
}

export function switchTool(toolId: ToolId) {
  chrome.runtime.sendMessage({
    type: 'SWITCH_TOOL',
    payload: { toolId }
  } satisfies ExtensionMessage);
}
