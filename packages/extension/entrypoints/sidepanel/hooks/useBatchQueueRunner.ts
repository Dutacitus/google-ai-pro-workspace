import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActionResult,
  NativeActionResult,
  PageAlertInfo,
  PageHealthStatus,
  QueueTargetTool,
  StoryboardItem,
  ToolId
} from '@workspace/shared';
import {
  BatchRunnerSettings,
  computeCooldownMs,
  DEFAULT_BATCH_RUNNER_CONFIG,
  normalizeRepeatCount,
  pickNextPendingBatchItem,
  resolveBatchTargetTool,
  sanitizeBatchRunnerConfig,
  shouldPauseOnAlert
} from '../lib/batch-runner';
import { sendExtMessage } from '../lib/ext-message';

export type BatchRunnerStatus =
  | 'idle'
  | 'running'
  | 'waiting_download'
  | 'waiting_cooldown'
  | 'paused'
  | 'completed';

interface UseBatchQueueRunnerOptions {
  storyboardItems: StoryboardItem[];
  queueTargetTool: QueueTargetTool;
  dispatchTextTo: (
    targetToolId: ToolId,
    text: string,
    opts?: { markStoryboardId?: string; autoSubmit?: boolean }
  ) => Promise<ActionResult>;
  showToast: (msg: string, isError?: boolean) => void;
  probeHealth?: (toolId: ToolId) => Promise<NativeActionResult<PageHealthStatus>>;
  postDispatchCheckDelayMs?: number;
}

type WaitSignal = 'continue' | 'cancel';

function defaultProbeHealth(toolId: ToolId): Promise<NativeActionResult<PageHealthStatus>> {
  return sendExtMessage<NativeActionResult<PageHealthStatus>>(
    { type: 'CHECK_PAGE_HEALTH', payload: { targetToolId: toolId } },
    5000
  );
}

/** 分镜队列自动批量派发控制器（支持限流感知、下载等待、随机抖动冷却、暂停/跳过/停止） */
export function useBatchQueueRunner({
  storyboardItems,
  queueTargetTool,
  dispatchTextTo,
  showToast,
  probeHealth = defaultProbeHealth,
  postDispatchCheckDelayMs = 1200
}: UseBatchQueueRunnerOptions) {
  const [status, setStatus] = useState<BatchRunnerStatus>('idle');
  const [config, setConfig] = useState<BatchRunnerSettings>(DEFAULT_BATCH_RUNNER_CONFIG);
  const [currentItemId, setCurrentItemId] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [currentAttempt, setCurrentAttempt] = useState(0);
  const [currentTotalAttempts, setCurrentTotalAttempts] = useState(1);
  const [completedInRun, setCompletedInRun] = useState(0);
  const [countdownSec, setCountdownSec] = useState(0);
  const [pauseReason, setPauseReason] = useState<string | null>(null);
  const [lastAlert, setLastAlert] = useState<PageAlertInfo | null>(null);

  const itemsRef = useRef(storyboardItems);
  itemsRef.current = storyboardItems;
  const targetToolRef = useRef(queueTargetTool);
  targetToolRef.current = queueTargetTool;
  const configRef = useRef(config);
  configRef.current = config;
  const dispatchRef = useRef(dispatchTextTo);
  dispatchRef.current = dispatchTextTo;
  const probeHealthRef = useRef(probeHealth);
  probeHealthRef.current = probeHealth;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;

  const runTokenRef = useRef(0);
  const waiterRef = useRef<{ wake: (sig: WaitSignal) => void } | null>(null);
  const waitingDownloadIdRef = useRef<string | null>(null);

  const wakeWaiter = useCallback((sig: WaitSignal) => {
    waitingDownloadIdRef.current = null;
    const w = waiterRef.current;
    waiterRef.current = null;
    w?.wake(sig);
  }, []);

  useEffect(() => {
    if (typeof chrome === 'undefined' || typeof chrome.storage?.local?.get !== 'function') return;
    Promise.resolve(chrome.storage.local.get('batchRunnerConfig'))
      .then((res) => {
        if (res?.batchRunnerConfig) {
          const next = sanitizeBatchRunnerConfig(res.batchRunnerConfig);
          configRef.current = next;
          setConfig(next);
        }
      })
      .catch(() => {});
  }, []);

  // 监听 download-tracker 将下载结果关联到当前等待的分镜项时立即唤醒下一条
  useEffect(() => {
    const waitingId = waitingDownloadIdRef.current;
    if (!waitingId) return;
    const found = storyboardItems.find((item) => item.id === waitingId);
    if (found?.downloadedFile) {
      wakeWaiter('continue');
    }
  }, [storyboardItems, wakeWaiter]);

  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      wakeWaiter('cancel');
    };
  }, [wakeWaiter]);

  const sleepWithCountdown = useCallback(
    (
      ms: number,
      token: number,
      downloadItemId: string | null,
      showCountdown = true
    ): Promise<WaitSignal> => {
      if (ms <= 0) return Promise.resolve('continue');
      return new Promise((resolve) => {
        let settled = false;
        const deadline = Date.now() + ms;
        if (downloadItemId) {
          waitingDownloadIdRef.current = downloadItemId;
        }
        if (showCountdown) {
          setCountdownSec(Math.max(1, Math.ceil(ms / 1000)));
        }

        const cleanup = () => {
          clearTimeout(mainTimer);
          clearInterval(tickTimer);
          if (waitingDownloadIdRef.current === downloadItemId) {
            waitingDownloadIdRef.current = null;
          }
          if (waiterRef.current === handle) {
            waiterRef.current = null;
          }
        };

        const finish = (sig: WaitSignal) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (showCountdown) setCountdownSec(0);
          resolve(sig);
        };

        const handle = {
          wake: (sig: WaitSignal) => finish(sig)
        };
        waiterRef.current = handle;

        const mainTimer = setTimeout(() => {
          finish(runTokenRef.current === token ? 'continue' : 'cancel');
        }, ms);

        const tickTimer = setInterval(() => {
          if (runTokenRef.current !== token) {
            finish('cancel');
            return;
          }
          if (showCountdown) {
            const remMs = deadline - Date.now();
            setCountdownSec(remMs > 0 ? Math.max(1, Math.ceil(remMs / 1000)) : 0);
          }
        }, 500);
      });
    },
    []
  );

  const pauseWithReason = useCallback(
    (reason: string, alert: PageAlertInfo | null = null) => {
      runTokenRef.current += 1;
      wakeWaiter('cancel');
      setStatus('paused');
      setPauseReason(reason);
      if (alert) setLastAlert(alert);
      setCountdownSec(0);
      showToastRef.current(reason, true);
    },
    [wakeWaiter]
  );

  const runLoopFrom = useCallback(
    async (startIdx: number, resetCount: boolean) => {
      const token = ++runTokenRef.current;
      wakeWaiter('cancel');
      setPauseReason(null);
      setLastAlert(null);
      if (resetCount) setCompletedInRun(0);

      let cursor = startIdx;
      while (runTokenRef.current === token) {
        const next = pickNextPendingBatchItem(itemsRef.current, cursor);
        if (!next) {
          setCurrentItemId(null);
          setCurrentAttempt(0);
          setCurrentTotalAttempts(1);
          setCountdownSec(0);
          setStatus('completed');
          showToastRef.current('分镜队列已全部批量派发完成');
          return;
        }

        const { item, index } = next;
        cursor = index + 1;
        const totalAttempts = normalizeRepeatCount(item.repeatCount);
        setCurrentItemId(item.id);
        setCurrentIndex(index);
        currentIndexRef.current = index;
        setCurrentTotalAttempts(totalAttempts);

        const targetTool = resolveBatchTargetTool(item, targetToolRef.current);

        for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
          if (runTokenRef.current !== token) return;
          const isFinalAttempt = attempt === totalAttempts;
          setCurrentAttempt(attempt);
          setStatus('running');

          // 1. 派发前非侵入式健康检查（限流 / 队列满 / 策略 / 登录拦截）
          try {
            const preHealth = await probeHealthRef.current(targetTool);
            if (runTokenRef.current !== token) return;
            const preCheck = shouldPauseOnAlert(preHealth.data?.alert);
            if (preCheck.pause && preCheck.reason) {
              pauseWithReason(preCheck.reason, preHealth.data?.alert ?? null);
              return;
            }
          } catch {
            // 探测失败不阻断单次派发，交由 dispatchTextTo 统一判错
          }

          // 2. 执行实际填充与提交（多抽时仅最后一次标记完成并关联下载）
          const cfg = configRef.current;
          const dispatchRes = await dispatchRef.current(targetTool, item.text, {
            ...(isFinalAttempt ? { markStoryboardId: item.id } : {}),
            autoSubmit: cfg.autoSubmit
          });
          if (runTokenRef.current !== token) return;

          if (!dispatchRes.ok) {
            const reason =
              dispatchRes.code === 'RATE_LIMITED' || dispatchRes.code === 'QUEUE_FULL'
                ? `批量派发已自动暂停：${dispatchRes.message}`
                : `派发失败，已自动暂停：${dispatchRes.message}`;
            pauseWithReason(reason);
            return;
          }

          setCompletedInRun((prev) => prev + 1);

          // 3. 派发后短暂停留二次确认是否弹出异步限流/队列满提示
          if (postDispatchCheckDelayMs > 0) {
            const postWait = await sleepWithCountdown(postDispatchCheckDelayMs, token, null, false);
            if (postWait === 'cancel' || runTokenRef.current !== token) return;
            try {
              const postHealth = await probeHealthRef.current(targetTool);
              if (runTokenRef.current !== token) return;
              const postCheck = shouldPauseOnAlert(postHealth.data?.alert);
              if (postCheck.pause && postCheck.reason) {
                pauseWithReason(postCheck.reason, postHealth.data?.alert ?? null);
                return;
              }
            } catch {
              // 忽略瞬时通信错误
            }
          }

          // 如果本次及后续已经没有未完成任务，直接完成，不再无意义等待
          const hasMoreWork =
            !isFinalAttempt || Boolean(pickNextPendingBatchItem(itemsRef.current, cursor));
          if (!hasMoreWork) {
            setCurrentItemId(null);
            setCurrentAttempt(0);
            setCurrentTotalAttempts(1);
            setCountdownSec(0);
            setStatus('completed');
            showToastRef.current('分镜队列已全部批量派发完成');
            return;
          }

          // 4. 可选：等待当前分镜最后一次抽卡的下载完成（或超时/手动跳过）
          const latestCfg = configRef.current;
          if (isFinalAttempt && latestCfg.waitForDownload) {
            const currentSnap = itemsRef.current.find((s) => s.id === item.id);
            if (!currentSnap?.downloadedFile) {
              setStatus('waiting_download');
              const dlSignal = await sleepWithCountdown(
                latestCfg.downloadTimeoutSec * 1000,
                token,
                item.id
              );
              if (dlSignal === 'cancel' || runTokenRef.current !== token) return;
            }
          }

          // 5. 随机抖动冷却后再发下一抽/下一条
          const cooldownMs = computeCooldownMs(latestCfg.baseDelaySec, latestCfg.jitterSec);
          if (cooldownMs > 0) {
            setStatus('waiting_cooldown');
            const cdSignal = await sleepWithCountdown(cooldownMs, token, null);
            if (cdSignal === 'cancel' || runTokenRef.current !== token) return;
          }
        }
      }
    },
    [pauseWithReason, postDispatchCheckDelayMs, sleepWithCountdown, wakeWaiter]
  );

  const start = useCallback(() => {
    void runLoopFrom(0, true);
  }, [runLoopFrom]);

  const resume = useCallback(() => {
    void runLoopFrom(currentIndexRef.current, false);
  }, [runLoopFrom]);

  const pause = useCallback(
    (reason?: string) => {
      pauseWithReason(reason || '已手动暂停批量派发');
    },
    [pauseWithReason]
  );

  const stop = useCallback(() => {
    runTokenRef.current += 1;
    wakeWaiter('cancel');
    setStatus('idle');
    setCurrentItemId(null);
    setCurrentIndex(0);
    currentIndexRef.current = 0;
    setCurrentAttempt(0);
    setCurrentTotalAttempts(1);
    setCountdownSec(0);
    setPauseReason(null);
    setLastAlert(null);
  }, [wakeWaiter]);

  const skipCurrent = useCallback(() => {
    const nextIdx = currentIndexRef.current + 1;
    void runLoopFrom(nextIdx, false);
  }, [runLoopFrom]);

  const advanceNow = useCallback(() => {
    wakeWaiter('continue');
  }, [wakeWaiter]);

  const updateConfig = useCallback((patch: Partial<BatchRunnerSettings>) => {
    const next = sanitizeBatchRunnerConfig({ ...configRef.current, ...patch });
    configRef.current = next;
    setConfig(next);
    if (typeof chrome !== 'undefined' && typeof chrome.storage?.local?.set === 'function') {
      chrome.storage.local.set({ batchRunnerConfig: next });
    }
  }, []);

  return {
    status,
    config,
    currentItemId,
    currentIndex,
    currentAttempt,
    currentTotalAttempts,
    completedInRun,
    countdownSec,
    pauseReason,
    lastAlert,
    start,
    resume,
    pause,
    stop,
    skipCurrent,
    advanceNow,
    updateConfig
  };
}

export type BatchQueueRunnerController = ReturnType<typeof useBatchQueueRunner>;
