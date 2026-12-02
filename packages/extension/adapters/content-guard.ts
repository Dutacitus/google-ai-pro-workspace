export interface ContentScriptGuardHandle {
  readonly token: symbol;
  readonly runtimeId: string;
  isContextValid: () => boolean;
  teardown: () => void;
}

function isGuardHandle(val: unknown): val is ContentScriptGuardHandle {
  return (
    typeof val === 'object' &&
    val !== null &&
    'token' in val &&
    typeof (val as ContentScriptGuardHandle).token === 'symbol' &&
    typeof (val as ContentScriptGuardHandle).isContextValid === 'function' &&
    typeof (val as ContentScriptGuardHandle).teardown === 'function'
  );
}

/** 抢占或自愈接管内容脚本槽位，避免扩展重载后旧守卫永久锁死重注 */
export function acquireContentScriptSlot(
  host: Record<string, unknown>,
  key: string,
  next: ContentScriptGuardHandle
): { acquired: boolean; replacedStale: boolean } {
  const prev = host[key];
  if (isGuardHandle(prev)) {
    let alive: boolean;
    try {
      alive = Boolean(prev.isContextValid());
    } catch {
      alive = false;
    }
    if (alive && prev.runtimeId === next.runtimeId) {
      return { acquired: false, replacedStale: false };
    }
    try {
      prev.teardown();
    } catch {
      // 忽略旧实例销毁时的异常
    }
    host[key] = next;
    return { acquired: true, replacedStale: true };
  }

  // 兼容早期版本留下的布尔值 true 守卫
  if (prev) {
    host[key] = next;
    return { acquired: true, replacedStale: true };
  }

  host[key] = next;
  return { acquired: true, replacedStale: false };
}

/** 仅当槽位仍指向当前实例句柄时才释放，防止已退位旧实例误删新实例句柄 */
export function releaseContentScriptSlot(
  host: Record<string, unknown>,
  key: string,
  handle: ContentScriptGuardHandle
): void {
  if (host[key] === handle) {
    delete host[key];
  }
}
