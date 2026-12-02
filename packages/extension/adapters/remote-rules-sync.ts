import {
  ActionResult,
  isValidHttpsUrl,
  RemoteRulesConfig,
  validateRemoteRulesConfig
} from '@workspace/shared';

export interface RemoteRulesStorageDeps {
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string | string[]) => Promise<void>;
}

export interface SyncRemoteRulesDeps {
  storage: RemoteRulesStorageDeps;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export async function syncRemoteRulesWithDeps(
  deps: SyncRemoteRulesDeps,
  overrideUrl?: string
): Promise<ActionResult> {
  let url: string;
  if (overrideUrl !== undefined) {
    url = overrideUrl.trim();
    if (!url) {
      await deps.storage.set({ remoteRulesUrl: '' });
      await deps.storage.remove('remoteRules');
      return { ok: true, message: '已清除远程规则并恢复内置规则' };
    }
  } else {
    const res = await deps.storage.get('remoteRulesUrl');
    url = typeof res.remoteRulesUrl === 'string' ? res.remoteRulesUrl.trim() : '';
  }

  if (!url) return { ok: true, message: '使用本地内置规则' };
  if (!isValidHttpsUrl(url)) {
    return { ok: false, message: '远程规则地址必须为合法的 https:// URL（已保留原有规则设置）' };
  }

  const fetchImpl = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) {
      return { ok: false, message: `拉取失败: HTTP ${res.status}（已保留原有规则设置）` };
    }

    let rawJson: unknown;
    try {
      rawJson = await res.json();
    } catch {
      return { ok: false, message: '远程规则响应不是有效 JSON（已保留原有规则设置）' };
    }

    const validated = validateRemoteRulesConfig(rawJson);
    if (!validated.ok) {
      return { ok: false, message: `${validated.error}（已保留原有规则设置）` };
    }

    const validatedData: RemoteRulesConfig = validated.data;
    await deps.storage.set({
      remoteRulesUrl: url,
      remoteRules: validatedData
    });
    return { ok: true, message: `规则已更新至 v${validatedData.version || '未知'}` };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      message: isAbort
        ? '规则拉取超时（>10s，已保留原有规则设置）'
        : `规则同步失败: ${String(err)}（已保留原有规则设置）`
    };
  } finally {
    clearTimeout(timeoutId);
  }
}
