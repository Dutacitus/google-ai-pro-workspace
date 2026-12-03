// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TemplateBrief } from '@workspace/shared';
import { useStoryboard } from './useStoryboard';

afterEach(() => {
  vi.unstubAllGlobals();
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
  return {
    localStore,
    emitLocalChange: (changes: Record<string, chrome.storage.StorageChange>) => {
      listeners.forEach((fn) => fn(changes, 'local'));
    }
  };
}

describe('useStoryboard', () => {
  it('splits draft into per-project storyboard items, infers queueTargetTool, and syncs on project switch', () => {
    const { localStore, emitLocalChange } = createChromeStorageStub();
    const currentProjectRef = { current: '项目A' };
    const templateBriefRef = { current: { topic: '雨夜归人' } as TemplateBrief };
    const setDraft = vi.fn();
    const setActiveTab = vi.fn();
    const dispatchTextTo = vi.fn().mockResolvedValue(undefined);
    const showToast = vi.fn();

    const { result } = renderHook(
      ({ draft }) =>
        useStoryboard({
          currentProjectRef,
          templateBriefRef,
          draft,
          setDraft,
          setActiveTab,
          dispatchTextTo,
          showToast
        }),
      {
        initialProps: {
          draft: '1. 92 BPM lo-fi beats, warm electric piano chords, no vocals\n2. 120 BPM upbeat city pop groove'
        }
      }
    );

    act(() => {
      result.current.splitDraftIntoStoryboard(true, 'replace');
    });

    expect(result.current.storyboardItems).toHaveLength(2);
    expect(result.current.queueTargetTool).toBe('flowmusic');
    expect(setActiveTab).toHaveBeenCalledWith('storyboard');
    expect(localStore.queueTargetByProject).toEqual({ 项目A: 'flowmusic' });

    act(() => {
      result.current.handleAddStoryboardItem('3. Slow ambient outro fade');
    });
    expect(result.current.storyboardItems).toHaveLength(3);

    act(() => {
      currentProjectRef.current = '项目B';
      result.current.syncStoryboardForProjectSwitch('项目B');
    });
    expect(result.current.storyboardItems).toEqual([]);
    expect(result.current.queueTargetTool).toBe('flow');

    // Simulate external update from another window on 项目B
    act(() => {
      emitLocalChange({
        storyboardByProject: {
          newValue: {
            项目A: result.current.storyboardByProject['项目A'],
            项目B: [{ id: 'ext-1', text: 'External wide shot', done: false }]
          }
        }
      });
    });
    expect(result.current.storyboardItems).toEqual([
      { id: 'ext-1', text: 'External wide shot', done: false }
    ]);
  });
});
