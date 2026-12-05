import { useCallback, useEffect, useRef } from 'react';
import { ColabComposePlan } from '@workspace/shared';

const SYNC_DEBOUNCE_MS = 1200;

/** 勾选、顺序、配乐等改动后把计划写到云盘项目目录；切换项目或离开页面时立即补发 */
export function useColabPlanSync(
  project: string,
  plan: ColabComposePlan | undefined,
  onSync: ((project: string, plan: ColabComposePlan) => void) | undefined
) {
  const json = plan && onSync ? JSON.stringify(plan) : '';
  const onSyncRef = useRef(onSync);
  if (onSync) onSyncRef.current = onSync;
  const pendingRef = useRef<{ project: string; json: string } | null>(null);
  const sentRef = useRef('');

  const flush = useCallback(() => {
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (!pending) return;
    const key = `${pending.project}\n${pending.json}`;
    if (key === sentRef.current) return;
    sentRef.current = key;
    onSyncRef.current?.(pending.project, JSON.parse(pending.json) as ColabComposePlan);
  }, []);

  useEffect(() => {
    if (!json) return;
    pendingRef.current = { project, json };
    const timer = setTimeout(flush, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [project, json, flush]);

  useEffect(() => flush, [project, flush]);
}
