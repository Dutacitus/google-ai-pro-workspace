import { describe, expect, it } from 'vitest';
import { RemoteRulesConfig } from '@workspace/shared';
import { RemoteRulesStorageDeps, syncRemoteRulesWithDeps } from './remote-rules-sync';

function createMemoryStorage(initial: Record<string, unknown> = {}): {
  store: Record<string, unknown>;
  storage: RemoteRulesStorageDeps;
} {
  const store: Record<string, unknown> = { ...initial };
  return {
    store,
    storage: {
      async get(keys) {
        const keyList = Array.isArray(keys) ? keys : [keys];
        const out: Record<string, unknown> = {};
        for (const k of keyList) {
          if (k in store) out[k] = store[k];
        }
        return out;
      },
      async set(items) {
        Object.assign(store, items);
      },
      async remove(keys) {
        const keyList = Array.isArray(keys) ? keys : [keys];
        for (const k of keyList) delete store[k];
      }
    }
  };
}

const PREV_URL = 'https://example.com/good-rules.json';
const PREV_RULES: RemoteRulesConfig = {
  version: '3.0.0',
  tools: {
    flow: {
      quotaRule: {
        fallbackText: '旧规则'
      }
    }
  }
};

describe('syncRemoteRulesWithDeps', () => {
  it('preserves previous remoteRulesUrl and remoteRules when URL is invalid or fetch fails', async () => {
    const { store, storage } = createMemoryStorage({
      remoteRulesUrl: PREV_URL,
      remoteRules: PREV_RULES
    });

    // 1. 非 HTTPS URL
    const badProto = await syncRemoteRulesWithDeps(
      { storage, fetchFn: async () => new Response('{}') },
      'http://insecure.example.com/rules.json'
    );
    expect(badProto.ok).toBe(false);
    expect(store.remoteRulesUrl).toBe(PREV_URL);
    expect(store.remoteRules).toEqual(PREV_RULES);

    // 2. HTTP 500 错误
    const httpErr = await syncRemoteRulesWithDeps(
      { storage, fetchFn: async () => new Response('err', { status: 500 }) },
      'https://example.com/broken.json'
    );
    expect(httpErr.ok).toBe(false);
    expect(store.remoteRulesUrl).toBe(PREV_URL);
    expect(store.remoteRules).toEqual(PREV_RULES);

    // 3. 畸形 JSON / 校验失败（urlPrefixes 含数字、非法正则）
    const invalidSchema = await syncRemoteRulesWithDeps(
      {
        storage,
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              version: '9.9.9',
              tools: {
                flow: {
                  urlPrefixes: [123, null],
                  quotaRule: { regex: '[unclosed' }
                }
              }
            }),
            { status: 200 }
          )
      },
      'https://example.com/malformed.json'
    );
    expect(invalidSchema.ok).toBe(false);
    expect(store.remoteRulesUrl).toBe(PREV_URL);
    expect(store.remoteRules).toEqual(PREV_RULES);
  });

  it('commits both remoteRulesUrl and validated remoteRules on success and clears when empty', async () => {
    const { store, storage } = createMemoryStorage({
      remoteRulesUrl: PREV_URL,
      remoteRules: PREV_RULES
    });

    const nextUrl = 'https://example.com/v2-rules.json';
    const okRes = await syncRemoteRulesWithDeps(
      {
        storage,
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              version: '3.2.0',
              tools: {
                flow: {
                  urlPrefixes: ['https://flow.google.com'],
                  quotaRule: {
                    regex: '(\\d+)\\s*Credits',
                    format: '剩余 $1 Credits',
                    fallbackText: '等待同步'
                  }
                }
              }
            }),
            { status: 200 }
          )
      },
      nextUrl
    );

    expect(okRes.ok).toBe(true);
    expect(store.remoteRulesUrl).toBe(nextUrl);
    expect((store.remoteRules as RemoteRulesConfig).version).toBe('3.2.0');

    const cleared = await syncRemoteRulesWithDeps({ storage }, '   ');
    expect(cleared.ok).toBe(true);
    expect(store.remoteRulesUrl).toBe('');
    expect(store.remoteRules).toBeUndefined();
  });
});
