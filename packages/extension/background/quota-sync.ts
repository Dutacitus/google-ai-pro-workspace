import { NativeActionResult, QuotaSyncStatus } from '@workspace/shared';

export const QUOTA_SYNC_ALARM_NAME = 'sync-quota-snapshot';
export const PENDING_QUOTA_SYNC_KEY = 'pendingQuotaSnapshotSync';

export function classifyNativeSyncError(errorMessage: string): QuotaSyncStatus['state'] {
  const lower = errorMessage.toLowerCase();
  if (
    lower.includes('not found') ||
    lower.includes('specified native messaging host') ||
    lower.includes('forbidden') ||
    lower.includes('access to the specified')
  ) {
    return 'unbound';
  }
  return 'failed';
}

export type SnapshotSyncResponse = NativeActionResult<{
  profileId?: string;
  updatedAt?: number;
  code?: string;
}>;

export interface QuotaSyncDeps {
  storageLocalGet: (keys: string | string[]) => Promise<Record<string, unknown>>;
  storageLocalSet: (items: Record<string, unknown>) => Promise<void>;
  storageSessionGet?: (keys: string | string[]) => Promise<Record<string, unknown> | undefined>;
  storageSessionSet?: (items: Record<string, unknown>) => Promise<void>;
  storageSessionRemove?: (keys: string | string[]) => Promise<void>;
  createAlarm?: (name: string, info: chrome.alarms.AlarmCreateInfo) => void;
  clearAlarm?: (name: string) => void;
  sendNative: (
    payload: Record<string, unknown>,
    cb: (resp: SnapshotSyncResponse | undefined, lastErrMessage?: string) => void
  ) => void;
  enqueueStorageOp: (task: () => Promise<void>) => Promise<void>;
}

export function createQuotaSnapshotSyncer(deps: QuotaSyncDeps) {
  let snapshotSyncTimer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<void> | null = null;

  const clearPendingMarkers = async () => {
    deps.clearAlarm?.(QUOTA_SYNC_ALARM_NAME);
    try {
      await deps.storageSessionRemove?.(PENDING_QUOTA_SYNC_KEY);
    } catch {
      // 忽略旧浏览器不支持 session storage 的情况
    }
  };

  const writeFailureStatus = async (msg: string) => {
    const now = Date.now();
    await deps.enqueueStorageOp(async () => {
      const stored = await deps.storageLocalGet('quotaSyncStatus');
      const prev = stored.quotaSyncStatus as QuotaSyncStatus | undefined;
      await deps.storageLocalSet({
        quotaSyncStatus: {
          state: classifyNativeSyncError(msg),
          lastAttemptAt: now,
          lastSuccessAt: prev?.lastSuccessAt,
          profileId: prev?.profileId,
          message: msg
        } satisfies QuotaSyncStatus
      });
    });
  };

  const flushNow = (): Promise<void> => {
    if (snapshotSyncTimer) {
      clearTimeout(snapshotSyncTimer);
      snapshotSyncTimer = undefined;
    }
    if (inflight) return inflight;

    inflight = (async () => {
      await clearPendingMarkers();
      try {
        const { quotas = {}, usage = {} } = await deps.storageLocalGet(['quotas', 'usage']);
        await new Promise<void>((resolve) => {
          deps.sendNative(
            {
              action: 'SYNC_QUOTA_SNAPSHOT',
              payload: { quotas, usage }
            },
            (resp, lastErrMessage) => {
              const now = Date.now();
              void deps
                .enqueueStorageOp(async () => {
                  const stored = await deps.storageLocalGet('quotaSyncStatus');
                  const prev = stored.quotaSyncStatus as QuotaSyncStatus | undefined;
                  const prevSuccess = prev?.lastSuccessAt;

                  let nextStatus: QuotaSyncStatus;
                  if (lastErrMessage) {
                    nextStatus = {
                      state: classifyNativeSyncError(lastErrMessage),
                      lastAttemptAt: now,
                      lastSuccessAt: prevSuccess,
                      profileId: prev?.profileId,
                      message: lastErrMessage
                    };
                  } else if (resp?.ok) {
                    nextStatus = {
                      state: 'synced',
                      lastAttemptAt: now,
                      lastSuccessAt: now,
                      profileId: resp.data?.profileId ?? prev?.profileId,
                      message: resp.message
                    };
                  } else if (resp?.data?.code === 'UNKNOWN_PROFILE') {
                    nextStatus = {
                      state: 'unidentified',
                      lastAttemptAt: now,
                      lastSuccessAt: prevSuccess,
                      profileId: prev?.profileId,
                      message: resp.message
                    };
                  } else {
                    nextStatus = {
                      state: 'failed',
                      lastAttemptAt: now,
                      lastSuccessAt: prevSuccess,
                      profileId: prev?.profileId,
                      message: resp?.message || '同步工作区快照失败'
                    };
                  }
                  await deps.storageLocalSet({ quotaSyncStatus: nextStatus });
                })
                .finally(resolve);
            }
          );
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await writeFailureStatus(msg);
      } finally {
        inflight = null;
      }
    })();

    return inflight;
  };

  const scheduleSync = () => {
    if (snapshotSyncTimer) clearTimeout(snapshotSyncTimer);
    try {
      void deps.storageSessionSet?.({ [PENDING_QUOTA_SYNC_KEY]: { at: Date.now() } });
    } catch {
      // 忽略异常
    }
    deps.createAlarm?.(QUOTA_SYNC_ALARM_NAME, { delayInMinutes: 0.5 });
    snapshotSyncTimer = setTimeout(() => {
      snapshotSyncTimer = undefined;
      void flushNow();
    }, 1500);
  };

  const flushPendingIfNeeded = async () => {
    try {
      const res = await deps.storageSessionGet?.(PENDING_QUOTA_SYNC_KEY);
      if (res && res[PENDING_QUOTA_SYNC_KEY]) {
        await flushNow();
      }
    } catch {
      // 忽略旧环境不支持 session storage 的情况
    }
  };

  const dispose = () => {
    if (snapshotSyncTimer) {
      clearTimeout(snapshotSyncTimer);
      snapshotSyncTimer = undefined;
    }
  };

  return {
    scheduleSync,
    flushNow,
    flushPendingIfNeeded,
    dispose
  };
}
