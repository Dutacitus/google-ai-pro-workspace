// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTemplateBriefs } from './useTemplateBriefs';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function createChromeStorageStub() {
  const localStore: Record<string, unknown> = {};
  const listeners = new Set<
    (changes: Record<string, chrome.storage.StorageChange>, areaName?: string) => void
  >();
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        set: vi.fn((items: Record<string, unknown>) => {
          Object.assign(localStore, items);
        })
      },
      onChanged: {
        addListener: vi.fn((fn) => listeners.add(fn)),
        removeListener: vi.fn((fn) => listeners.delete(fn))
      }
    }
  });
  return { localStore, listeners };
}

describe('useTemplateBriefs', () => {
  it('debounces brief updates, flushes cleanly, and saves/applies per-project presets', () => {
    vi.useFakeTimers();
    const { localStore } = createChromeStorageStub();
    const currentProjectRef = { current: '短片A' };
    const setDraft = vi.fn();
    const setActiveTab = vi.fn();
    const dispatchTextTo = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();

    const { result, rerender } = renderHook(
      ({ currentProject }) =>
        useTemplateBriefs({
          currentProject,
          currentProjectRef,
          directPromptLang: 'zh',
          setDraft,
          setActiveTab,
          dispatchTextTo,
          showToast
        }),
      { initialProps: { currentProject: '短片A' } }
    );

    act(() => {
      result.current.handleUpdateTemplateBrief({
        topic: '霓虹雨夜归人',
        style: '赛博霓虹',
        shotCount: 6
      });
    });

    // Not flushed before 300ms debounce
    expect(localStore.briefByProject).toBeUndefined();

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(localStore.briefByProject).toEqual({
      短片A: { topic: '霓虹雨夜归人', style: '赛博霓虹', shotCount: 6 }
    });

    act(() => {
      result.current.handleSaveBriefPreset('赛博预设');
    });
    expect(result.current.briefPresets).toHaveLength(1);
    const presetId = result.current.briefPresets[0].id;

    // Switch to 短片B, brief starts empty, then apply preset
    act(() => {
      currentProjectRef.current = '短片B';
      result.current.syncBriefOnProjectSwitch('短片A', '短片B');
    });
    rerender({ currentProject: '短片B' });
    expect(result.current.templateBrief).toEqual({ topic: '' });

    act(() => {
      result.current.handleApplyBriefPreset(presetId);
    });
    expect(result.current.templateBrief).toEqual({
      topic: '霓虹雨夜归人',
      style: '赛博霓虹',
      shotCount: 6
    });
  });

  it('lazily loads the 39 built-in templates during hydrateTemplatesAndBriefs', async () => {
    createChromeStorageStub();
    const { result } = renderHook(() =>
      useTemplateBriefs({
        currentProject: '默认项目',
        currentProjectRef: { current: '默认项目' },
        directPromptLang: 'zh',
        setDraft: vi.fn(),
        setActiveTab: vi.fn(),
        dispatchTextTo: vi.fn().mockResolvedValue(undefined),
        showToast: vi.fn()
      })
    );

    expect(result.current.templates).toEqual([]);
    act(() => {
      result.current.hydrateTemplatesAndBriefs({}, '默认项目');
    });

    await waitFor(() => {
      expect(result.current.templates).toHaveLength(39);
    });
  });
});
