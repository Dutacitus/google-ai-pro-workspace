import { ExtensionMessage } from '@workspace/shared';

/** 内容脚本生命周期：扩展重载或实例被接管后 `isDead()` 返回 true */
export interface ContentLifecycle {
  isDead: () => boolean;
  teardown: () => void;
}

/** 对 chrome API 的容错封装：上下文失效时触发清理而不是抛错 */
export function createExtensionBridge({ isDead, teardown }: ContentLifecycle) {
  const ensureAlive = (): boolean => {
    if (!isDead()) return true;
    teardown();
    return false;
  };

  return {
    ensureAlive,

    async storageGet(keys: string | string[]): Promise<Record<string, unknown>> {
      if (!ensureAlive()) return {};
      try {
        return await chrome.storage.local.get(keys);
      } catch {
        teardown();
        return {};
      }
    },

    async storageSet(items: Record<string, unknown>): Promise<void> {
      if (!ensureAlive()) return;
      try {
        await chrome.storage.local.set(items);
      } catch {
        teardown();
      }
    },

    send(msg: ExtensionMessage, cb?: (res: unknown) => void): void {
      if (!ensureAlive()) return;
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          const error = chrome.runtime.lastError;
          if (!cb) return;
          if (error && /invalidated/i.test(error.message || '')) {
            teardown();
            return;
          }
          cb(res);
        });
      } catch {
        teardown();
      }
    }
  };
}

export type ExtensionBridge = ReturnType<typeof createExtensionBridge>;
