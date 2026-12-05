import { useEffect, useState } from 'react';

/** 按固定间隔刷新的当前时间，用于「多久以前」这类相对显示 */
export function useNow(intervalMs: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
