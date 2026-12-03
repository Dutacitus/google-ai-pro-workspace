// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setTemplatesCatalogLoaderForTest, useTemplateBriefs } from './useTemplateBriefs';

afterEach(() => {
  __setTemplatesCatalogLoaderForTest();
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
    expect(result.current.isLoadingTemplates).toBe(false);
  });

  it('clears failed lazy catalog cache, shows error toast, and recovers on retry', async () => {
    createChromeStorageStub();
    const showToast = vi.fn();
    let shouldFail = true;
    const loader = vi.fn(async () => {
      if (shouldFail) {
        throw new Error('ChunkLoadError');
      }
      return await import('@workspace/shared/templates');
    });
    __setTemplatesCatalogLoaderForTest(loader);

    const { result } = renderHook(() =>
      useTemplateBriefs({
        currentProject: '默认项目',
        currentProjectRef: { current: '默认项目' },
        directPromptLang: 'zh',
        setDraft: vi.fn(),
        setActiveTab: vi.fn(),
        dispatchTextTo: vi.fn().mockResolvedValue(undefined),
        showToast
      })
    );

    act(() => {
      result.current.hydrateTemplatesAndBriefs({}, '默认项目');
    });

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith('内置模板加载失败，可点击「恢复默认」重试', true);
    });
    expect(result.current.isLoadingTemplates).toBe(false);
    expect(result.current.templates).toEqual([]);

    // Next attempt succeeds (cache was cleared after rejection)
    shouldFail = false;
    await act(async () => {
      await result.current.handleResetDefaultTemplates();
    });
    expect(loader).toHaveBeenCalledTimes(2);
    expect(result.current.templates).toHaveLength(39);
    expect(showToast).toHaveBeenCalledWith('已恢复内置默认模板');
  });

  it('ignores stale catalog resolution after unmount without calling setState or storage', async () => {
    const { localStore } = createChromeStorageStub();
    let resolveLoad!: (mod: typeof import('@workspace/shared/templates')) => void;
    __setTemplatesCatalogLoaderForTest(
      () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        })
    );

    const { result, unmount } = renderHook(() =>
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

    act(() => {
      result.current.hydrateTemplatesAndBriefs({}, '默认项目');
    });
    expect(result.current.isLoadingTemplates).toBe(true);

    unmount();
    const realTemplates = await import('@workspace/shared/templates');
    await act(async () => {
      resolveLoad(realTemplates);
      await Promise.resolve();
    });
    expect(localStore.promptTemplates).toBeUndefined();
  });
});
