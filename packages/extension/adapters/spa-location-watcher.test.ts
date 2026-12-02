import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SpaNavigationLike,
  SpaWatcherWindowLike,
  watchSpaLocation
} from './spa-location-watcher';

afterEach(() => {
  vi.useRealTimers();
});

function createFakeWindow(initialHref: string, withNavigationApi: boolean) {
  const listeners = new Map<string, Set<() => void>>();
  const navListeners = new Map<string, Set<() => void>>();

  const add = (map: Map<string, Set<() => void>>, type: string, fn: () => void) => {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(fn);
  };

  const remove = (map: Map<string, Set<() => void>>, type: string, fn: () => void) => {
    map.get(type)?.delete(fn);
  };

  const emit = (map: Map<string, Set<() => void>>, type: string) => {
    for (const fn of map.get(type) ?? []) fn();
  };

  const navigation: SpaNavigationLike | undefined = withNavigationApi
    ? {
        addEventListener: (type, fn) => add(navListeners, type, fn),
        removeEventListener: (type, fn) => remove(navListeners, type, fn)
      }
    : undefined;

  const win: SpaWatcherWindowLike = {
    location: { href: initialHref },
    addEventListener: (type, fn) => add(listeners, type, fn),
    removeEventListener: (type, fn) => remove(listeners, type, fn),
    navigation,
    setInterval,
    clearInterval
  };

  return {
    win,
    listeners,
    navListeners,
    fireNavSuccess: () => emit(navListeners, 'navigatesuccess'),
    firePopstate: () => emit(listeners, 'popstate')
  };
}

describe('watchSpaLocation', () => {
  it('uses zero-polling Navigation API when available and cleans up listeners', () => {
    const fake = createFakeWindow('https://flow.google.com/project/1', true);
    const setIntSpy = vi.fn(setInterval);
    fake.win.setInterval = setIntSpy as unknown as typeof setInterval;

    const onChange = vi.fn();
    const handle = watchSpaLocation(onChange, fake.win);

    expect(handle.mode).toBe('navigation-api');
    expect(setIntSpy).not.toHaveBeenCalled();

    fake.win.location.href = 'https://flow.google.com/project/2';
    fake.fireNavSuccess();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('https://flow.google.com/project/2');

    // Duplicate event for identical href does not re-fire
    fake.fireNavSuccess();
    expect(onChange).toHaveBeenCalledTimes(1);

    handle.cleanup();
    fake.win.location.href = 'https://flow.google.com/project/3';
    fake.fireNavSuccess();
    fake.firePopstate();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('falls back to low-frequency polling when Navigation API is missing and stops when dead', () => {
    vi.useFakeTimers();
    const fake = createFakeWindow('https://gemini.google.com/app', false);
    const onChange = vi.fn();
    const onDead = vi.fn();
    let alive = true;

    const handle = watchSpaLocation(onChange, fake.win, {
      fallbackPollMs: 2500,
      isAlive: () => alive,
      onDead
    });

    expect(handle.mode).toBe('poll-fallback');

    fake.win.location.href = 'https://gemini.google.com/app/abc';
    vi.advanceTimersByTime(2500);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('https://gemini.google.com/app/abc');

    alive = false;
    fake.win.location.href = 'https://gemini.google.com/app/xyz';
    vi.advanceTimersByTime(2500);
    expect(onDead).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    handle.cleanup();
  });
});
