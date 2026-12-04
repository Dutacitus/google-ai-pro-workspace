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
      timerRef.current = setTimeout(dismissToast, action ? 5800 : 3400);
    },
    [clearTimer, dismissToast]
  );

  useEffect(() => clearTimer, [clearTimer]);

  return { toast, toastIsError, toastAction, showToast, dismissToast };
}
