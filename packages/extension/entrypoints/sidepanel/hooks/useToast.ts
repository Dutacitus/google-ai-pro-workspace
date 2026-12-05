import { useCallback, useEffect, useRef, useState } from 'react';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export function useToast() {
  const [toast, setToast] = useState('');
  const [toastIsError, setToastIsError] = useState(false);
  const [toastAction, setToastAction] = useState<ToastAction | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  const dismissToast = useCallback(() => {
    clearTimer();
    setToast('');
    setToastAction(null);
  }, [clearTimer]);

  const showToast = useCallback(
    (msg: string, isError = false, action?: ToastAction) => {
      clearTimer();
      setToast(msg);
      setToastIsError(isError);
      setToastAction(action ?? null);
      // 错误提示要等用户看到后自己关掉
      if (isError) return;
      const readingMs = Math.min(9000, Math.max(3400, msg.length * 110));
      timerRef.current = setTimeout(dismissToast, action ? Math.max(5800, readingMs) : readingMs);
    },
    [clearTimer, dismissToast]
  );

  useEffect(() => clearTimer, [clearTimer]);

  return { toast, toastIsError, toastAction, showToast, dismissToast };
}
