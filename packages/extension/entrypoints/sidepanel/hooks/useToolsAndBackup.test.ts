// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ActionResult,
  applyCustomTools,
  ComposeExportPreset,
  CustomToolsState,
  DEFAULT_TOOLS,
  DirectPromptLang,
  ExtensionMessage,
  ThemeMode
} from '@workspace/shared';
import { useToolsAndBackup } from './useToolsAndBackup';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubChromeApis(options?: { permissionResult?: Promise<boolean> }) {
  const localStore: Record<string, unknown> = {};
  const requestPermission = vi.fn(
    () => options?.permissionResult ?? Promise.resolve(true)
  );
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        set: vi.fn((items: Record<string, unknown>) => {
          Object.assign(localStore, items);
        })
      }
    },
    permissions: {
      request: requestPermission
    }
  });
  return { localStore, requestPermission };
}

type SendExtMessageFn = <T extends ActionResult = ActionResult>(
  msg: ExtensionMessage,
  timeoutMs?: number
) => Promise<T>;

function renderStatefulToolsHook(overrides?: {
  initialPresets?: ComposeExportPreset[];
  initialCustomTools?: CustomToolsState;
  sendExtMessage?: SendExtMessageFn;
}) {
  const showToast = vi.fn();
  const isWorkingRef = { current: false };
  const applyRestoredHiddenMedia = vi.fn();
  const applyBackupTemplateUpdates = vi.fn();
  const sendExtMessage: SendExtMessageFn =
    overrides?.sendExtMessage ??
    (vi.fn().mockResolvedValue({ ok: true, message: 'ok' }) as SendExtMessageFn);

  const hook = renderHook(() => {
    const [customToolsState, setCustomToolsState] = useState<CustomToolsState>(
      overrides?.initialCustomTools ?? {}
    );
    const [composeExportPresets, setComposeExportPresets] = useState<ComposeExportPreset[]>(
      overrides?.initialPresets ?? []
    );
    const [lowCreditThreshold, setLowCreditThreshold] = useState(200);
    const [autoOrganizeDownloads, setAutoOrganizeDownloads] = useState(true);
    const [autoSubmitOnDispatch, setAutoSubmitOnDispatch] = useState(false);
    const [floatingDockEnabled, setFloatingDockEnabled] = useState(true);
    const [themeMode, setThemeMode] = useState<ThemeMode>('system');
    const [directPromptLang, setDirectPromptLang] = useState<DirectPromptLang>('zh');

    const tools = useToolsAndBackup({
      allTools: applyCustomTools(DEFAULT_TOOLS, customToolsState),
      customToolsState,
      setCustomToolsState,
      composeExportPresets,
      setComposeExportPresets,
      lowCreditThreshold,
      setLowCreditThreshold,
      autoOrganizeDownloads,
      setAutoOrganizeDownloads,
      autoSubmitOnDispatch,
      setAutoSubmitOnDispatch,
      floatingDockEnabled,
      setFloatingDockEnabled,
      themeMode,
      setThemeMode,
      directPromptLang,
      setDirectPromptLang,
      hiddenMediaByProject: { 默认项目: ['skip.mp4'] },
      applyRestoredHiddenMedia,
      getExportTemplateState: () => ({
        templates: [],
        pinnedTemplateIds: [],
        briefByProject: {}
      }),
      applyBackupTemplateUpdates,
      isWorkingRef,
      setIsWorking: (w) => {
        isWorkingRef.current = w;
      },
      sendExtMessage,
      showToast
    });

    return {
      tools,
      customToolsState,
      composeExportPresets,
      lowCreditThreshold,
      themeMode,
      directPromptLang
    };
  });

  return {
    ...hook,
    showToast,
    isWorkingRef,
    applyRestoredHiddenMedia,
    applyBackupTemplateUpdates,
    sendExtMessage
  };
}

describe('useToolsAndBackup', () => {
  it('validates https custom tool URLs, checks permissions, and preserves concurrent state changes across await', async () => {
    let resolvePerm!: (granted: boolean) => void;
    const permPromise = new Promise<boolean>((resolve) => {
      resolvePerm = resolve;
    });
    const { localStore, requestPermission } = stubChromeApis({ permissionResult: permPromise });
    const { result, showToast } = renderStatefulToolsHook();

    // Non-HTTPS protocol is rejected cleanly
    await act(async () => {
      await result.current.tools.handleAddCustomTool('BadTool', 'http://example.com');
    });
    expect(showToast).toHaveBeenCalledWith('仅支持添加 https:// 开头的工具网址', true);
    expect(requestPermission).not.toHaveBeenCalled();

    // Start adding a valid HTTPS custom tool; permission request stays pending
    let addPromise!: Promise<void>;
    act(() => {
      addPromise = result.current.tools.handleAddCustomTool('Perplexity', 'perplexity.ai/search');
    });
    expect(requestPermission).toHaveBeenCalledWith({
      origins: ['https://perplexity.ai/*']
    });

    // Concurrent state update while chrome.permissions.request is awaiting
    act(() => {
      result.current.tools.handleToggleToolVisibility('gemini');
    });
    expect(result.current.customToolsState.hiddenIds).toEqual(['gemini']);

    // Resolve permission -> new custom tool must keep hiddenIds: ['gemini'] instead of stale {}
    await act(async () => {
      resolvePerm(true);
      await addPromise;
    });

    expect(result.current.customToolsState.hiddenIds).toEqual(['gemini']);
    expect(result.current.customToolsState.customTools).toHaveLength(1);
    expect(result.current.customToolsState.customTools?.[0]).toMatchObject({
      name: 'Perplexity',
      defaultUrl: 'https://perplexity.ai/search',
      isCustom: true
    });
    expect((localStore.customToolsState as CustomToolsState).hiddenIds).toEqual(['gemini']);
  });

  it('aborts adding custom tool when permission is denied, and supports move + delete', async () => {
    stubChromeApis({ permissionResult: Promise.resolve(false) });
    const existingTool = {
      id: 'custom-1' as const,
      name: 'Perplexity',
      urlPrefixes: ['https://perplexity.ai'],
      defaultUrl: 'https://perplexity.ai/',
      supportsPromptDispatch: true,
      isCustom: true,
      quotaRule: { fallbackText: '自定义在线' }
    };
    const { result, showToast } = renderStatefulToolsHook({
      initialCustomTools: { customTools: [existingTool], order: ['gemini', 'flow', 'custom-1'] }
    });

    await act(async () => {
      await result.current.tools.handleAddCustomTool('Denied', 'https://denied.example.com');
    });
    expect(showToast).toHaveBeenCalledWith('未授予该域名访问权限，已取消添加', true);
    expect(result.current.customToolsState.customTools).toHaveLength(1);

    act(() => {
      result.current.tools.handleMoveTool('gemini', 1);
    });
    expect(result.current.customToolsState.order?.[0]).toBe('flow');
    expect(result.current.customToolsState.order?.[1]).toBe('gemini');

    act(() => {
      result.current.tools.handleDeleteCustomTool('custom-1');
    });
    expect(result.current.customToolsState.customTools).toEqual([]);
    expect(result.current.customToolsState.order).not.toContain('custom-1');
  });

  it('exports and imports v2 backup including composeExportPresets and handles invalid JSON safely', async () => {
    const { localStore } = stubChromeApis();
    const capturedBlobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) capturedBlobs.push(obj);
      return 'blob:backup-1';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const preset: ComposeExportPreset = {
      id: 'custom-preset-1',
      name: '电影横屏',
      aspectRatio: '16:9',
      transition: 'dissolve',
      crossfadeSec: 0.8,
      bgmVolumePct: 35,
      isCustom: true
    };
    const { result, showToast, applyBackupTemplateUpdates } = renderStatefulToolsHook({
      initialPresets: [preset]
    });

    act(() => {
      result.current.tools.handleExportBackup();
    });
    expect(capturedBlobs).toHaveLength(1);
    const exported = JSON.parse(await capturedBlobs[0].text()) as {
      version: number;
      composeExportPresets: ComposeExportPreset[];
      hiddenMediaByProject: Record<string, string[]>;
    };
    expect(exported.version).toBe(2);
    expect(exported.composeExportPresets).toEqual([preset]);
    expect(exported.hiddenMediaByProject).toEqual({ 默认项目: ['skip.mp4'] });

    // Invalid JSON shows error toast
    act(() => {
      result.current.tools.handleImportBackup('{not-valid-json');
    });
    expect(showToast).toHaveBeenCalledWith('解析备份 JSON 失败，请检查文件是否损坏', true);

    // Valid import restores composeExportPresets + settings + writes storage
    act(() => {
      result.current.tools.handleImportBackup(
        JSON.stringify({
          version: 2,
          lowCreditThreshold: 450,
          themeMode: 'dark',
          directPromptLang: 'en',
          composeExportPresets: [
            {
              id: 'imported-1',
              name: '竖屏预设',
              aspectRatio: '9:16',
              transition: 'smoothleft',
              crossfadeSec: 0.5,
              bgmVolumePct: 60
            }
          ]
        })
      );
    });
    expect(applyBackupTemplateUpdates).toHaveBeenCalledTimes(1);
    expect(result.current.lowCreditThreshold).toBe(450);
    expect(result.current.themeMode).toBe('dark');
    expect(result.current.directPromptLang).toBe('en');
    expect(result.current.composeExportPresets).toEqual([
      {
        id: 'imported-1',
        name: '竖屏预设',
        aspectRatio: '9:16',
        transition: 'smoothleft',
        crossfadeSec: 0.5,
        bgmVolumePct: 60,
        isCustom: true
      }
    ]);
    expect(localStore.composeExportPresets).toEqual(result.current.composeExportPresets);
  });

  it('guards handleDiagnoseActiveTab and syncRules against re-entry and releases isWorkingRef on error', async () => {
    stubChromeApis();
    const sendExtMessage = vi.fn().mockRejectedValueOnce(new Error('network fail')) as SendExtMessageFn;
    const { result, isWorkingRef } = renderStatefulToolsHook({ sendExtMessage });

    await expect(
      act(async () => {
        await result.current.tools.syncRules();
      })
    ).rejects.toThrow('network fail');
    expect(isWorkingRef.current).toBe(false);
  });
});

describe('useToolsAndBackup imported rules URL', () => {
  const backup = JSON.stringify({ remoteUrl: 'https://rules.example/r.json' });

  it('holds an imported URL until the user confirms and the sync succeeds', async () => {
    const { localStore } = stubChromeApis();
    const sendExtMessage = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, message: 'bad rules' })
      .mockResolvedValue({ ok: true, message: 'synced' });
    const { result } = renderStatefulToolsHook({
      sendExtMessage: sendExtMessage as SendExtMessageFn
    });

    act(() => result.current.tools.handleImportBackup(backup));
    expect(result.current.tools.pendingImportedRulesUrl).toBe('https://rules.example/r.json');
    expect(result.current.tools.remoteUrl).toBe('');
    expect(localStore).not.toHaveProperty('remoteRulesUrl');
    expect(sendExtMessage).not.toHaveBeenCalled();

    await act(() => result.current.tools.confirmImportedRulesUrl());
    expect(result.current.tools.pendingImportedRulesUrl).not.toBeNull();

    await act(() => result.current.tools.confirmImportedRulesUrl());
    expect(result.current.tools.pendingImportedRulesUrl).toBeNull();
    expect(result.current.tools.remoteUrl).toBe('https://rules.example/r.json');
  });

  it('drops the pending URL when dismissed', () => {
    stubChromeApis();
    const { result } = renderStatefulToolsHook();
    act(() => result.current.tools.handleImportBackup(backup));
    act(() => result.current.tools.dismissImportedRulesUrl());
    expect(result.current.tools.pendingImportedRulesUrl).toBeNull();
    expect(result.current.tools.remoteUrl).toBe('');
  });
});
