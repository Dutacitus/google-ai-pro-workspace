import { describe, expect, it } from 'vitest';
import {
  computeCooldownMs,
  DEFAULT_BATCH_RUNNER_CONFIG,
  pickNextPendingBatchItem,
  resolveBatchTargetTool,
  sanitizeBatchRunnerConfig,
  shouldPauseOnAlert
} from './batch-runner';

describe('batch-runner helpers', () => {
  it('sanitizes bounds and defaults safely', () => {
    expect(sanitizeBatchRunnerConfig(null)).toEqual(DEFAULT_BATCH_RUNNER_CONFIG);
    expect(
      sanitizeBatchRunnerConfig({
        baseDelaySec: 0,
        jitterSec: 999,
        waitForDownload: true,
        downloadTimeoutSec: 5,
        autoSubmit: false
      })
    ).toEqual({
      baseDelaySec: 2,
      jitterSec: 120,
      waitForDownload: true,
      downloadTimeoutSec: 15,
      autoSubmit: false
    });
  });

  it('computes cooldown with deterministic random jitter', () => {
    expect(computeCooldownMs(8, 4, () => 0)).toBe(8000);
    expect(computeCooldownMs(8, 4, () => 0.5)).toBe(10000);
    expect(computeCooldownMs(8, 4, () => 1)).toBe(12000);
  });

  it('routes music shots strictly to flowmusic and finds next pending item', () => {
    const items = [
      { id: '1', text: 'shot 1', done: true },
      { id: '2', text: 'ambient beat', done: false, kind: 'music' as const },
      { id: '3', text: 'shot 3', done: false }
    ];
    expect(resolveBatchTargetTool(items[1], 'flow')).toBe('flowmusic');
    expect(resolveBatchTargetTool(items[2], 'flow')).toBe('flow');
    expect(resolveBatchTargetTool(items[2], 'flowmusic')).toBe('flowmusic');

    expect(pickNextPendingBatchItem(items, 0)).toEqual({ item: items[1], index: 1 });
    expect(pickNextPendingBatchItem(items, 2)).toEqual({ item: items[2], index: 2 });
    expect(pickNextPendingBatchItem(items, 3)).toBeNull();
  });

  it('decides when to pause on page alerts', () => {
    expect(shouldPauseOnAlert(null)).toEqual({ pause: false });
    const rl = shouldPauseOnAlert({ kind: 'rate_limit', text: 'Too many requests' });
    expect(rl.pause).toBe(true);
    expect(rl.reason).toContain('限流');

    const qf = shouldPauseOnAlert({ kind: 'queue_full', text: 'Queue is full' });
    expect(qf.pause).toBe(true);
    expect(qf.reason).toContain('队列已满');
  });
});
