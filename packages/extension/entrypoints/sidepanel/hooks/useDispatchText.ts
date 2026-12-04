import { MutableRefObject, useCallback, useRef } from 'react';
import { ToolId } from '@workspace/shared';
import { sendExtMessage } from '../lib/ext-message';
import type { ToastAction } from './useToast';

interface DispatchTextOptions {
  autoSubmitOnDispatch: boolean;
  isWorkingRef: MutableRefObject<boolean>;
  setIsWorking: (value: boolean) => void;
  showToast: (msg: string, isError?: boolean, action?: ToastAction) => void;
  onDiagnose: () => void;
  onStoryboardDispatched: (id: string) => void;
}

export type DispatchTextTo = (
  targetToolId: ToolId,
  text: string,
  opts?: { markStoryboardId?: string; autoSubmit?: boolean }
) => Promise<void>;

/** 跳转到目标工具并填充；失败时复制到剪贴板并按需提供页面诊断入口 */
export function useDispatchText(options: DispatchTextOptions): DispatchTextTo {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  return useCallback<DispatchTextTo>(async (targetToolId, text, opts) => {
    const { isWorkingRef, setIsWorking, showToast } = optionsRef.current;
    if (!text.trim() || isWorkingRef.current) return;
    const autoSubmit = opts?.autoSubmit ?? optionsRef.current.autoSubmitOnDispatch;
    setIsWorking(true);
    showToast(autoSubmit ? '正在跳转、填充并自动提交...' : '正在跳转并自动填充...');
    const res = await sendExtMessage({
      type: 'DISPATCH_PROMPT',
      payload: { targetToolId, text, autoSubmit }
    });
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
        res.code === 'TAB_NOT_READY';
      showToast(
        msg,
        true,
        canDiagnose
          ? { label: '页面诊断', onClick: () => optionsRef.current.onDiagnose() }
          : undefined
      );
      return;
    }

    showToast(res.message, false);

    if (opts?.markStoryboardId) {
      optionsRef.current.onStoryboardDispatched(opts.markStoryboardId);
    }
  }, []);
}
