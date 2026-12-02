import { describe, expect, it, vi } from 'vitest';
import {
  acquireContentScriptSlot,
  ContentScriptGuardHandle,
  releaseContentScriptSlot
} from './content-guard';

const KEY = '__gawContentScriptInitialized__';

function makeHandle(
  runtimeId: string,
  alive: boolean,
  onTeardown = vi.fn()
): ContentScriptGuardHandle {
  return {
    token: Symbol(runtimeId),
    runtimeId,
    isContextValid: () => alive,
    teardown: onTeardown
  };
}

describe('content-guard hot-swap slot', () => {
  it('acquires empty slot and deduplicates against live same-runtime instance', () => {
    const host: Record<string, unknown> = {};
    const h1 = makeHandle('ext-1', true);
    const h2 = makeHandle('ext-1', true);

    expect(acquireContentScriptSlot(host, KEY, h1)).toEqual({
      acquired: true,
      replacedStale: false
    });
    expect(acquireContentScriptSlot(host, KEY, h2)).toEqual({
      acquired: false,
      replacedStale: false
    });
    expect(host[KEY]).toBe(h1);
  });

  it('evicts and tears down stale dead-context handle on extension reload', () => {
    const host: Record<string, unknown> = {};
    const oldTeardown = vi.fn();
    let oldAlive = true;
    const oldHandle: ContentScriptGuardHandle = {
      token: Symbol('old'),
      runtimeId: 'ext-1',
      isContextValid: () => oldAlive,
      teardown: oldTeardown
    };

    acquireContentScriptSlot(host, KEY, oldHandle);
    oldAlive = false; // 模拟扩展刷新导致旧内容脚本 context 失效

    const newHandle = makeHandle('ext-1', true);
    expect(acquireContentScriptSlot(host, KEY, newHandle)).toEqual({
      acquired: true,
      replacedStale: true
    });
    expect(oldTeardown).toHaveBeenCalledTimes(1);
    expect(host[KEY]).toBe(newHandle);

    // 迟到的旧 teardown 释放不得误删新实例句柄
    releaseContentScriptSlot(host, KEY, oldHandle);
    expect(host[KEY]).toBe(newHandle);

    releaseContentScriptSlot(host, KEY, newHandle);
    expect(host[KEY]).toBeUndefined();
  });

  it('takes over seamlessly from legacy boolean guard left by older builds', () => {
    const host: Record<string, unknown> = { [KEY]: true };
    const next = makeHandle('ext-1', true);

    expect(acquireContentScriptSlot(host, KEY, next)).toEqual({
      acquired: true,
      replacedStale: true
    });
    expect(host[KEY]).toBe(next);
  });
});
