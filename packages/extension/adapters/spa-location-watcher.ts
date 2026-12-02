export interface SpaNavigationLike {
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export interface SpaWatcherWindowLike {
  location: { href: string };
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
  navigation?: SpaNavigationLike;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
}

export interface SpaLocationWatcherOptions {
  fallbackPollMs?: number;
  isAlive?: () => boolean;
  onDead?: () => void;
}

export interface SpaLocationWatcherHandle {
  mode: 'navigation-api' | 'poll-fallback';
  cleanup: () => void;
}

/** 监听 SPA 路由变化：优先使用零轮询 Navigation API，仅在旧环境降级低频轮询 */
export function watchSpaLocation(
  onChange: (nextHref: string) => void,
  win: SpaWatcherWindowLike | undefined = typeof window !== 'undefined'
    ? (window as unknown as SpaWatcherWindowLike)
    : undefined,
  opts: SpaLocationWatcherOptions = {}
): SpaLocationWatcherHandle {
  if (!win) {
    return { mode: 'navigation-api', cleanup: () => {} };
  }

  let lastHref = win.location.href;
  let pollTimer: ReturnType<typeof setInterval> | undefined;

  const checkLocation = () => {
    if (opts.isAlive && !opts.isAlive()) {
      cleanup();
      opts.onDead?.();
      return;
    }
    const nextHref = win.location.href;
    if (nextHref !== lastHref) {
      lastHref = nextHref;
      onChange(nextHref);
    }
  };

  win.addEventListener('popstate', checkLocation);
  win.addEventListener('hashchange', checkLocation);

  const nav = win.navigation;
  const hasNavigationApi =
    Boolean(nav) &&
    typeof nav?.addEventListener === 'function' &&
    typeof nav?.removeEventListener === 'function';

  if (hasNavigationApi && nav) {
    nav.addEventListener('navigatesuccess', checkLocation);
  } else {
    const intervalMs = opts.fallbackPollMs ?? 2500;
    const setInt = win.setInterval ?? setInterval;
    pollTimer = setInt(checkLocation, intervalMs);
  }

  function cleanup() {
    win?.removeEventListener('popstate', checkLocation);
    win?.removeEventListener('hashchange', checkLocation);
    if (hasNavigationApi && nav) {
      nav.removeEventListener('navigatesuccess', checkLocation);
    }
    if (pollTimer !== undefined) {
      const clearInt = win?.clearInterval ?? clearInterval;
      clearInt(pollTimer);
      pollTimer = undefined;
    }
  }

  return {
    mode: hasNavigationApi ? 'navigation-api' : 'poll-fallback',
    cleanup
  };
}
