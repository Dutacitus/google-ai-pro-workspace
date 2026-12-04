// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

type StorageListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
) => void;

let store: Record<string, unknown>;
let storageListeners: Set<StorageListener>;

const event = () => ({ addListener: vi.fn(), removeListener: vi.fn() });

beforeEach(() => {
  store = { draftPrompt: '已保存草稿', currentProject: '短片A', themeMode: 'dark' };
  storageListeners = new Set();
  vi.stubGlobal('chrome', {
    runtime: {
      lastError: undefined,
      getManifest: () => ({ version: '3.0.0' }),
      sendMessage: vi.fn((_msg: unknown, cb?: (res: unknown) => void) => {
        cb?.({ ok: false, message: '原生宿主未连接' });
      })
    },
    storage: {
      local: {
        get: vi.fn((_keys: unknown, cb?: (res: unknown) => void) => {
          cb?.({ ...store });
          return Promise.resolve({ ...store });
        }),
        set: vi.fn((items: Record<string, unknown>) => {
          Object.assign(store, items);
          return Promise.resolve();
        }),
        remove: vi.fn((key: string) => {
          delete store[key];
          return Promise.resolve();
        })
      },
      onChanged: {
        addListener: (l: StorageListener) => storageListeners.add(l),
        removeListener: (l: StorageListener) => storageListeners.delete(l)
      }
    },
    tabs: {
      query: vi.fn(async () => []),
      onActivated: event(),
      onUpdated: event(),
      onRemoved: event()
    }
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
});

function emit(changes: Record<string, unknown>) {
  act(() => {
    const wrapped = Object.fromEntries(
      Object.entries(changes).map(([k, v]) => [k, { newValue: v }])
    );
    for (const listener of storageListeners) listener(wrapped, 'local');
  });
}

const draftBox = () => screen.getByDisplayValue(/草稿/) as HTMLTextAreaElement;

describe('side panel App', () => {
  it('hydrates from storage and follows later changes', async () => {
    await act(async () => {
      render(<App />);
    });
    expect(draftBox().value).toBe('已保存草稿');
    expect((screen.getByRole('combobox', { name: '当前工作项目' }) as HTMLSelectElement).value).toBe(
      '短片A'
    );
    expect(document.documentElement.dataset.theme).toBe('dark');

    emit({ draftPrompt: '后台写入的草稿', themeMode: 'light' });
    expect(draftBox().value).toBe('后台写入的草稿');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('switches tabs when the background asks to', async () => {
    await act(async () => {
      render(<App />);
    });
    emit({ pendingSidepanelTab: 'settings' });
    expect(screen.getByRole('tab', { name: '设置' }).getAttribute('aria-selected')).toBe('true');
    expect(chrome.storage.local.remove).toHaveBeenCalledWith('pendingSidepanelTab');
  });

  it('debounces draft saves and flushes them when the panel is hidden', async () => {
    await act(async () => {
      render(<App />);
    });
    vi.useFakeTimers();
    fireEvent.change(draftBox(), { target: { value: '新草稿内容' } });
    expect(store.draftPrompt).toBe('已保存草稿');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(store.draftPrompt).toBe('新草稿内容');
  });

  it('creates a project from the header', async () => {
    await act(async () => {
      render(<App />);
    });
    fireEvent.change(screen.getByRole('combobox', { name: '当前工作项目' }), {
      target: { value: '__NEW__' }
    });
    fireEvent.change(screen.getByRole('textbox', { name: '新项目名称' }), {
      target: { value: '短片B' }
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '创建' }));
    });
    expect(store.currentProject).toBe('短片B');
    expect(screen.getByText('已切换至项目：短片B')).toBeTruthy();
  });
});
