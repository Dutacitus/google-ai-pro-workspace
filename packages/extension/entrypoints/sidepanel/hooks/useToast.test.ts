// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useToast } from './useToast';

afterEach(() => {
  vi.useRealTimers();
});

describe('useToast', () => {
  it('keeps errors on screen until dismissed and lets other messages expire', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast());

    act(() => result.current.showToast('出错了', true));
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current.toast).toBe('出错了');
    act(() => result.current.dismissToast());
    expect(result.current.toast).toBe('');

    act(() => result.current.showToast('已完成'));
    act(() => vi.advanceTimersByTime(3500));
    expect(result.current.toast).toBe('');
  });
});
