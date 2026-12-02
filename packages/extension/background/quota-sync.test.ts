import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyNativeSyncError,
  createQuotaSnapshotSyncer,
  PENDING_QUOTA_SYNC_KEY,
  QUOTA_SYNC_ALARM_NAME,
  QuotaSyncDeps,
  SnapshotSyncResponse
} from './quota-sync';

afterEach(() => {
  vi.useRealTimers();
});

function createMemoryDeps(
  sendNativeImpl: QuotaSyncDeps['sendNative']
): QuotaSyncDeps & {
  localStore: Record<string, unknown>;
  sessionStore: Record<string, unknown>;
  alarms: Set<string>;
} {
  const localStore: Record<string, unknown> = {
    quotas: { flow: { text: '1200 credits', status: 'ok', updatedAt: 100 } },
    usage: { flow: { date: '2026-12-02', todayCount: 2, weekCount: 5, weekStart: '2026-11-30' } }
  };
  const sessionStore: Record<string, unknown> = {};
  const alarms = new Set<string>();
  let queue: Promise<void> = Promise.resolve();

  return {
    localStore,
    sessionStore,
    alarms,
    storageLocalGet: async (keys) => {
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (k in localStore) out[k] = localStore[k];
      }
      return out;
    },
    storageLocalSet: async (items) => {
      Object.assign(localStore, items);
    },
    storageSessionGet: async (keys) => {
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (k in sessionStore) out[k] = sessionStore[k];
      }
      return out;
    },
    storageSessionSet: async (items) => {
      Object.assign(sessionStore, items);
    },
    storageSessionRemove: async (keys) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) delete sessionStore[k];
    },
    createAlarm: (name) => {
      alarms.add(name);
    },
    clearAlarm: (name) => {
      alarms.delete(name);
    },
    sendNative: sendNativeImpl,
    enqueueStorageOp: (task) => {
      const next = queue.then(task, () => {});
      queue = next.catch(() => {});
      return next;
    }
  };
}

describe('quota-sync', () => {
  it('classifies native messaging errors cleanly', () => {
    expect(classifyNativeSyncError('Specified native messaging host not found.')).toBe('unbound');
    expect(classifyNativeSyncError('Access to the specified native messaging host is forbidden.')).toBe(
      'unbound'
    );
    expect(classifyNativeSyncError('Timed out reading pipe')).toBe('failed');
  });

  it('persists session pending flag & alarm on scheduleSync, and flushes cleanly', async () => {
    vi.useFakeTimers();
    const sentPayloads: Record<string, unknown>[] = [];
    const deps = createMemoryDeps((payload, cb) => {
      sentPayloads.push(payload);
      const resp: SnapshotSyncResponse = {
        ok: true,
        message: '已同步额度快照',
        data: { profileId: 'p1', updatedAt: 12345 }
      };
      cb(resp);
    });

    const syncer = createQuotaSnapshotSyncer(deps);
    syncer.scheduleSync();

    expect(deps.sessionStore[PENDING_QUOTA_SYNC_KEY]).toBeTruthy();
    expect(deps.alarms.has(QUOTA_SYNC_ALARM_NAME)).toBe(true);

    await vi.advanceTimersByTimeAsync(1500);
    await Promise.resolve();

    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0].action).toBe('SYNC_QUOTA_SNAPSHOT');
    expect(deps.sessionStore[PENDING_QUOTA_SYNC_KEY]).toBeUndefined();
    expect(deps.alarms.has(QUOTA_SYNC_ALARM_NAME)).toBe(false);
    expect((deps.localStore.quotaSyncStatus as { state: string; profileId?: string }).state).toBe(
      'synced'
    );
    syncer.dispose();
  });

  it('replays pending session sync upon MV3 service worker wakeup', async () => {
    const sentPayloads: Record<string, unknown>[] = [];
    const deps = createMemoryDeps((payload, cb) => {
      sentPayloads.push(payload);
      cb({
        ok: true,
        message: 'replayed',
        data: { profileId: 'p2', updatedAt: 999 }
      });
    });

    // Simulate worker restarted before debounce fired
    deps.sessionStore[PENDING_QUOTA_SYNC_KEY] = { at: Date.now() - 5000 };

    const syncer = createQuotaSnapshotSyncer(deps);
    await syncer.flushPendingIfNeeded();

    expect(sentPayloads).toHaveLength(1);
    expect(deps.sessionStore[PENDING_QUOTA_SYNC_KEY]).toBeUndefined();
    expect((deps.localStore.quotaSyncStatus as { profileId?: string }).profileId).toBe('p2');
    syncer.dispose();
  });
});
