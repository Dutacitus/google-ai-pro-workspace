import {
  BatchRunnerConfig,
  PageAlertInfo,
  QueueTargetTool,
  StoryboardItem
} from '@workspace/shared';

export interface BatchRunnerSettings extends BatchRunnerConfig {
  downloadTimeoutSec: number;
  autoSubmit: boolean;
}

export const DEFAULT_BATCH_RUNNER_CONFIG: BatchRunnerSettings = {
  baseDelaySec: 8,
  jitterSec: 4,
  waitForDownload: false,
  downloadTimeoutSec: 90,
  autoSubmit: true
};

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

/** 校验并裁剪批量派发配置，避免异常数值导致过快请求或永久卡死 */
export function sanitizeBatchRunnerConfig(raw: unknown): BatchRunnerSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BATCH_RUNNER_CONFIG };
  }
  const obj = raw as Partial<BatchRunnerSettings>;
  return {
    baseDelaySec: clampInt(obj.baseDelaySec, 2, 300, DEFAULT_BATCH_RUNNER_CONFIG.baseDelaySec),
    jitterSec: clampInt(obj.jitterSec, 0, 120, DEFAULT_BATCH_RUNNER_CONFIG.jitterSec),
    waitForDownload:
      typeof obj.waitForDownload === 'boolean'
        ? obj.waitForDownload
        : DEFAULT_BATCH_RUNNER_CONFIG.waitForDownload,
    downloadTimeoutSec: clampInt(
      obj.downloadTimeoutSec,
      15,
      600,
      DEFAULT_BATCH_RUNNER_CONFIG.downloadTimeoutSec
    ),
    autoSubmit:
      typeof obj.autoSubmit === 'boolean' ? obj.autoSubmit : DEFAULT_BATCH_RUNNER_CONFIG.autoSubmit
  };
}

/** 计算包含随机抖动的冷却时间（毫秒） */
export function computeCooldownMs(
  baseDelaySec: number,
  jitterSec: number,
  rand: () => number = Math.random
): number {
  const safeBase = Math.max(0, Number.isFinite(baseDelaySec) ? baseDelaySec : 0);
  const safeJitter = Math.max(0, Number.isFinite(jitterSec) ? jitterSec : 0);
  const r = rand();
  const clampedRand = Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : 0;
  return Math.round((safeBase + safeJitter * clampedRand) * 1000);
}

/** 规范化单条分镜的批量重复抽卡次数（1 | 2 | 3） */
export function normalizeRepeatCount(raw?: number): 1 | 2 | 3 {
  if (raw === 3) return 3;
  if (raw === 2) return 2;
  return 1;
}

/** 按分镜类型决定默认批量目标工具：配乐分镜强制走 Flow Music，画面分镜沿用队列设定 */
export function resolveBatchTargetTool(
  item: StoryboardItem,
  defaultTarget: QueueTargetTool
): 'flow' | 'flowmusic' {
  if (item.kind === 'music') return 'flowmusic';
  return defaultTarget === 'flowmusic' ? 'flowmusic' : 'flow';
}

/** 从指定下标起寻找下一条未完成的分镜 */
export function pickNextPendingBatchItem(
  items: StoryboardItem[],
  startIndex = 0
): { item: StoryboardItem; index: number } | null {
  const start = Math.max(0, startIndex);
  for (let i = start; i < items.length; i += 1) {
    if (!items[i].done) {
      return { item: items[i], index: i };
    }
  }
  return null;
}

/** 判断页面检测到的告警是否应立即暂停批量队列 */
export function shouldPauseOnAlert(alert: PageAlertInfo | null | undefined): {
  pause: boolean;
  reason?: string;
} {
  if (!alert) return { pause: false };
  switch (alert.kind) {
    case 'rate_limit':
      return { pause: true, reason: `检测到限流/配额告警，已自动暂停：${alert.text}` };
    case 'queue_full':
      return { pause: true, reason: `检测到生成队列已满，已自动暂停：${alert.text}` };
    case 'policy_error':
      return { pause: true, reason: `检测到安全策略拦截，已自动暂停：${alert.text}` };
    case 'login_required':
      return { pause: true, reason: `账号需重新登录，已自动暂停：${alert.text}` };
    default:
      return { pause: true, reason: alert.text };
  }
}
