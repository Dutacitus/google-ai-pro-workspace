import { QuotaState, ToolConfig } from '@workspace/shared';
import { BaseToolAdapter } from '../adapters/base';
import type { ContentLifecycle, ExtensionBridge } from './extension-bridge';
import { getFallbackConfig, loadToolsAndMatch } from './page-context';

const QUOTA_MUTATION_DEBOUNCE_MS = 600;
/** 播放器计时等持续变动会不断推迟防抖，超过该时长必须采集一次 */
const QUOTA_MUTATION_MAX_WAIT_MS = 1500;

/** 当前页面匹配到的工具、适配器，以及额度的采集与上报 */
export function createToolBinding(lifecycle: ContentLifecycle, bridge: ExtensionBridge) {
  let tools: ToolConfig[] = [];
  let matched: ToolConfig | undefined;
  let adapter: BaseToolAdapter | null = null;
  let lastReportedKey = '';
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingSince: number | undefined;
  let observer: MutationObserver | undefined;
  const initialTimers: ReturnType<typeof setTimeout>[] = [];

  const reportQuotaIfChanged = (force = false): QuotaState | null => {
    if (lifecycle.isDead() || !matched || !adapter) return null;
    const state = adapter.scrapeQuota();
    const key = `${state.status}:${state.text}`;
    if (force || key !== lastReportedKey) {
      lastReportedKey = key;
      bridge.send({ type: 'UPDATE_QUOTA', payload: { toolId: matched.id, state } });
    }
    return state;
  };

  const syncObserver = () => {
    observer?.disconnect();
    observer = undefined;
    pendingSince = undefined;
    if (lifecycle.isDead() || !adapter?.hasActiveQuotaRule() || !document.body) return;
    observer = new MutationObserver(() => {
      const now = Date.now();
      pendingSince ??= now;
      const remaining = Math.max(0, pendingSince + QUOTA_MUTATION_MAX_WAIT_MS - now);
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(
        () => {
          pendingSince = undefined;
          reportQuotaIfChanged();
        },
        Math.min(QUOTA_MUTATION_DEBOUNCE_MS, remaining)
      );
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-label', 'title']
    });
  };

  const load = async () => {
    const res = await loadToolsAndMatch();
    tools = res.tools;
    if (res.matched) {
      matched = res.matched;
      adapter = new BaseToolAdapter(res.matched);
    }
    return res;
  };

  return {
    get tools() {
      return tools;
    },
    get matched() {
      return matched;
    },
    get adapter() {
      return adapter;
    },
    /** 匹配到的工具；未匹配时退回通用输入框规则 */
    effectiveConfig: (): ToolConfig => matched ?? getFallbackConfig(),
    load,
    reportQuotaIfChanged,

    startQuotaTracking() {
      if (!matched) return;
      // 多阶段延迟上报，适配 Flow / Flow Music SPA 顶栏异步渲染
      const delays = adapter?.hasActiveQuotaRule() ? [1200, 3500, 7500] : [1200];
      let settledOk = false;
      for (const delay of delays) {
        initialTimers.push(
          setTimeout(() => {
            if (lifecycle.isDead() || settledOk) return;
            if (reportQuotaIfChanged()?.status === 'ok') settledOk = true;
          }, delay)
        );
      }
      syncObserver();
    },

    async rebind(forceQuota = false) {
      if (!bridge.ensureAlive()) return;
      const res = await load();
      if (res.matched) {
        syncObserver();
        reportQuotaIfChanged(forceQuota);
      }
    },

    resetReportKey() {
      lastReportedKey = '';
    },

    dispose() {
      for (const timer of initialTimers) clearTimeout(timer);
      if (debounceTimer) clearTimeout(debounceTimer);
      observer?.disconnect();
    }
  };
}

export type ToolBinding = ReturnType<typeof createToolBinding>;
