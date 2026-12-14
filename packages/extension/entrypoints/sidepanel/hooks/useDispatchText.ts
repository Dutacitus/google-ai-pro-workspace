import { MutableRefObject, useCallback, useRef } from 'react';
import { ActionResult, ToolId } from '@workspace/shared';
import { sendExtMessage } from '../lib/ext-message';
import type { ToastAction } from './useToast';

/** 目标页可能要先打开、跳到项目页并等输入框出现，比普通消息慢 */
const DISPATCH_TIMEOUT_MS = 45_000;

interface DispatchTextOptions {
  autoSubmitOnDispatch: boolean;
  isWorkingRef: MutableRefObject<boolean>;
  setIsWorking: (value: boolean) => void;
  showToast: (msg: string, isError?: boolean, action?: ToastAction) => void;
  onDiagnose: () => void;
  onStoryboardDispatched: (id: string, targetToolId: ToolId) => void;
  /** 派发成功后需要用户在目标页自行确认的事项 */
  describeFollowUp?: (targetToolId: ToolId) => string | undefined;
}

export type DispatchTextTo = (
  targetToolId: ToolId,
  text: string,
  opts?: { markStoryboardId?: string; autoSubmit?: boolean }
) => Promise<ActionResult>;

/** 跳转到目标工具并填充；失败时复制到剪贴板并按需提供页面诊断入口 */
export function useDispatchText(options: DispatchTextOptions): DispatchTextTo {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  return useCallback<DispatchTextTo>(async (targetToolId, text, opts) => {
    const { isWorkingRef, setIsWorking, showToast } = optionsRef.current;
    if (!text.trim()) {
      return { ok: false, message: '内容为空，未派发' };
    }
    if (isWorkingRef.current) {
      return { ok: false, message: '当前有操作正在进行中，请稍候' };
    }
    const autoSubmit = opts?.autoSubmit ?? optionsRef.current.autoSubmitOnDispatch;
    isWorkingRef.current = true;
    setIsWorking(true);
    showToast(autoSubmit ? '正在跳转、填充并自动提交...' : '正在跳转并自动填充...');
    const res = await sendExtMessage(
      { type: 'DISPATCH_PROMPT', payload: { targetToolId, text, autoSubmit } },
      DISPATCH_TIMEOUT_MS
    );
    isWorkingRef.current = false;
    setIsWorking(false);

    if (!res.ok) {
      let copied = false;
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        // 忽略剪贴板权限受限情况
      }
      const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
      const msg = copied
        ? `${res.message}（已自动复制，直接按 ${isMac ? '⌘+V' : 'Ctrl+V'} 粘贴）`
        : res.message;
      const canDiagnose =
        res.code === 'NO_INPUT_ON_PAGE' ||
        res.code === 'LOGIN_REQUIRED' ||
        res.code === 'TAB_NOT_READY' ||
        res.code === 'RATE_LIMITED' ||
        res.code === 'QUEUE_FULL';
      showToast(
        msg,
        true,
        canDiagnose
          ? { label: '页面诊断', onClick: () => optionsRef.current.onDiagnose() }
          : undefined
      );
      return res;
    }

    const followUp = optionsRef.current.describeFollowUp?.(targetToolId);
    showToast(followUp ? `${res.message}。${followUp}` : res.message, false);

    if (opts?.markStoryboardId) {
      optionsRef.current.onStoryboardDispatched(opts.markStoryboardId, targetToolId);
    }
    return res;
  }, []);
}
