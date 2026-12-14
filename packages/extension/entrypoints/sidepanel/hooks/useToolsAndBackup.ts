import { useCallback, useRef, useState } from 'react';
import {
  ActionResult,
  ComposeExportPreset,
  CustomToolsState,
  DirectPromptLang,
  DoctorReport,
  ExtensionMessage,
  formatCombinedDoctorMarkdown,
  NativeActionResult,
  PageCompatibilityReport,
  SanitizedBackupUpdates,
  sanitizeDiagnosticValue,
  sanitizeImportedBackup,
  ThemeMode,
  ToolConfig,
  ToolId
} from '@workspace/shared';

interface UseToolsAndBackupOptions {
  extensionVersion?: string;
  currentProject?: string;
  allTools: ToolConfig[];
  customToolsState: CustomToolsState;
  setCustomToolsState: (next: CustomToolsState) => void;
  composeExportPresets?: ComposeExportPreset[];
  setComposeExportPresets?: (next: ComposeExportPreset[]) => void;
  lowCreditThreshold: number;
  setLowCreditThreshold: (v: number) => void;
  autoOrganizeDownloads: boolean;
  setAutoOrganizeDownloads: (v: boolean) => void;
  autoSubmitOnDispatch: boolean;
  setAutoSubmitOnDispatch: (v: boolean) => void;
  floatingDockEnabled: boolean;
  setFloatingDockEnabled: (v: boolean) => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  directPromptLang: DirectPromptLang;
  setDirectPromptLang: (lang: DirectPromptLang) => void;
  hiddenMediaByProject: Record<string, string[]>;
  applyRestoredHiddenMedia: (next: Record<string, string[]>) => void;
  getExportTemplateState: () => Record<string, unknown>;
  applyBackupTemplateUpdates: (updates: SanitizedBackupUpdates) => void;
  isWorkingRef: React.MutableRefObject<boolean>;
  setIsWorking: (working: boolean) => void;
  sendExtMessage: <T extends ActionResult = ActionResult>(
    msg: ExtensionMessage,
    timeoutMs?: number
  ) => Promise<T>;
  showToast: (msg: string, isError?: boolean, action?: { label: string; onClick: () => void }) => void;
}

export function useToolsAndBackup({
  extensionVersion = '3.0.0',
  currentProject = '',
  allTools,
  customToolsState,
  setCustomToolsState,
  composeExportPresets = [],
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
  hiddenMediaByProject,
  applyRestoredHiddenMedia,
  getExportTemplateState,
  applyBackupTemplateUpdates,
  isWorkingRef,
  setIsWorking,
  sendExtMessage,
  showToast
}: UseToolsAndBackupOptions) {
  const [remoteUrl, setRemoteUrl] = useState('');
  const [compatReport, setCompatReport] = useState<PageCompatibilityReport | null>(null);
  const [nativeDoctorReport, setNativeDoctorReport] = useState<DoctorReport | null>(null);
  const [pendingImportedRulesUrl, setPendingImportedRulesUrl] = useState<string | null>(null);

  const customToolsStateRef = useRef(customToolsState);
  customToolsStateRef.current = customToolsState;
  const allToolsRef = useRef(allTools);
  allToolsRef.current = allTools;

  const handleDiagnoseActiveTab = useCallback(async () => {
    if (isWorkingRef.current) return;
    isWorkingRef.current = true;
    setIsWorking(true);
    try {
      const res = await sendExtMessage<NativeActionResult<PageCompatibilityReport>>({
        type: 'DIAGNOSE_ACTIVE_TAB'
      });
      if (res.data) {
        setCompatReport(sanitizeDiagnosticValue(res.data));
      }
      showToast(res.message, !res.ok);
    } finally {
      isWorkingRef.current = false;
      setIsWorking(false);
    }
  }, [isWorkingRef, sendExtMessage, setIsWorking, showToast]);

  const handleRunFullDoctor = useCallback(async () => {
    if (isWorkingRef.current) return;
    isWorkingRef.current = true;
    setIsWorking(true);
    try {
      const [tabRes, nativeRes] = await Promise.all([
        sendExtMessage<NativeActionResult<PageCompatibilityReport>>({
          type: 'DIAGNOSE_ACTIVE_TAB'
        }),
        sendExtMessage<NativeActionResult<DoctorReport>>({
          type: 'NATIVE_GET_DOCTOR_REPORT'
        })
      ]);
      if (tabRes.data) {
        setCompatReport(sanitizeDiagnosticValue(tabRes.data));
      }
      if (nativeRes.ok && nativeRes.data) {
        const cleaned = sanitizeDiagnosticValue(nativeRes.data);
        setNativeDoctorReport(cleaned);
        if (cleaned.summary.errorCount > 0) {
          showToast(
            `全链路体检完成：发现 ${cleaned.summary.errorCount} 项异常、${cleaned.summary.warnCount} 项警告`,
            true
          );
        } else {
          showToast(
            `全链路体检完成：${cleaned.summary.okCount} 项正常，${cleaned.summary.warnCount} 项警告`
          );
        }
      } else {
        setNativeDoctorReport(null);
        showToast(nativeRes.message || '未连接桌面 Native Host，仅完成网页诊断', true);
      }
    } finally {
      isWorkingRef.current = false;
      setIsWorking(false);
    }
  }, [isWorkingRef, sendExtMessage, setIsWorking, showToast]);

  const updateCustomToolsState = useCallback(
    (next: CustomToolsState) => {
      customToolsStateRef.current = next;
      setCustomToolsState(next);
      chrome.storage.local.set({ customToolsState: next });
    },
    [setCustomToolsState]
  );

  const handleToggleToolVisibility = useCallback(
    (toolId: ToolId) => {
      const latest = customToolsStateRef.current;
      const hidden = new Set(latest.hiddenIds ?? []);
      if (hidden.has(toolId)) {
        hidden.delete(toolId);
      } else {
        hidden.add(toolId);
      }
      updateCustomToolsState({ ...latest, hiddenIds: Array.from(hidden) });
    },
    [updateCustomToolsState]
  );

  const handleMoveTool = useCallback(
    (toolId: ToolId, direction: -1 | 1) => {
      const latest = customToolsStateRef.current;
      const currentOrder = allToolsRef.current.map((t) => t.id);
      const idx = currentOrder.indexOf(toolId);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= currentOrder.length) return;
      [currentOrder[idx], currentOrder[targetIdx]] = [currentOrder[targetIdx], currentOrder[idx]];
      updateCustomToolsState({ ...latest, order: currentOrder });
    },
    [updateCustomToolsState]
  );

  const handleAddCustomTool = useCallback(
    async (
      name: string,
      url: string,
      urlPrefixes?: string[],
      supportsPromptDispatch = true
    ) => {
      let normalizedUrl = url.trim();
      if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(normalizedUrl)) {
        normalizedUrl = `https://${normalizedUrl}`;
      }
      try {
        const parsed = new URL(normalizedUrl);
        if (parsed.protocol !== 'https:') {
          showToast('仅支持添加 https:// 开头的工具网址', true);
          return;
        }
        const originPrefix = `${parsed.protocol}//${parsed.host}`;
        let permissionGranted = true;
        if (chrome.permissions?.request) {
          try {
            permissionGranted = await chrome.permissions.request({ origins: [`${originPrefix}/*`] });
          } catch {
            permissionGranted = false;
          }
        }
        if (!permissionGranted) {
          showToast('未授予该域名访问权限，已取消添加', true);
          return;
        }
        const latest = customToolsStateRef.current;
        const newTool: ToolConfig = {
          id: `custom-${Date.now()}`,
          name,
          urlPrefixes: urlPrefixes?.length ? urlPrefixes : [originPrefix],
          defaultUrl: parsed.toString(),
          supportsPromptDispatch,
          isCustom: true,
          quotaRule: { fallbackText: '自定义在线' }
        };
        const nextCustom = [...(latest.customTools ?? []), newTool];
        updateCustomToolsState({ ...latest, customTools: nextCustom });
        showToast(`已添加工具：${name}`);
      } catch {
        showToast('网址格式无效，请检查后重试', true);
      }
    },
    [showToast, updateCustomToolsState]
  );

  const handleDeleteCustomTool = useCallback(
    (toolId: ToolId) => {
      const latest = customToolsStateRef.current;
      const nextCustom = (latest.customTools ?? []).filter((t) => t.id !== toolId);
      const nextOrder = (latest.order ?? []).filter((id) => id !== toolId);
      const nextHidden = (latest.hiddenIds ?? []).filter((id) => id !== toolId);
      updateCustomToolsState({
        customTools: nextCustom,
        order: nextOrder,
        hiddenIds: nextHidden
      });
    },
    [updateCustomToolsState]
  );

  const syncRulesFrom = useCallback(
    async (url: string) => {
      if (isWorkingRef.current) return false;
      isWorkingRef.current = true;
      setIsWorking(true);
      try {
        const res = await sendExtMessage({ type: 'SYNC_RULES_NOW', payload: { url } });
        showToast(res.message, !res.ok);
        return res.ok;
      } finally {
        isWorkingRef.current = false;
        setIsWorking(false);
      }
    },
    [isWorkingRef, sendExtMessage, setIsWorking, showToast]
  );

  const syncRules = useCallback(async () => {
    await syncRulesFrom(remoteUrl);
  }, [remoteUrl, syncRulesFrom]);

  const confirmImportedRulesUrl = useCallback(async () => {
    if (!pendingImportedRulesUrl) return;
    if (await syncRulesFrom(pendingImportedRulesUrl)) {
      setRemoteUrl(pendingImportedRulesUrl);
      setPendingImportedRulesUrl(null);
    }
  }, [pendingImportedRulesUrl, syncRulesFrom]);

  const dismissImportedRulesUrl = useCallback(() => setPendingImportedRulesUrl(null), []);

  const handleCopyCompatReport = useCallback(async () => {
    if (!compatReport) return;
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(sanitizeDiagnosticValue(compatReport), null, 2)
      );
      showToast('已复制脱敏页面诊断报告 JSON');
    } catch {
      showToast('剪贴板写入失败，请手动复制', true);
    }
  }, [compatReport, showToast]);

  const handleCopySanitizedDoctorPack = useCallback(async () => {
    if (!compatReport && !nativeDoctorReport) return;
    try {
      const enabledCount = allToolsRef.current.filter((t) => t.enabled !== false).length;
      const md = formatCombinedDoctorMarkdown({
        extensionVersion,
        activeProject: currentProject,
        enabledToolsCount: enabledCount,
        compatReport,
        nativeDoctor: nativeDoctorReport
      });
      await navigator.clipboard.writeText(md);
      showToast('已复制脱敏诊断包（Markdown，已自动遮蔽路径/Token/邮箱）');
    } catch {
      showToast('剪贴板写入失败，请手动复制', true);
    }
  }, [compatReport, currentProject, extensionVersion, nativeDoctorReport, showToast]);

  const handleExportBackup = useCallback(() => {
    const templateState = getExportTemplateState();
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      ...templateState,
      composeExportPresets,
      hiddenMediaByProject,
      customToolsState,
      lowCreditThreshold,
      autoOrganizeDownloads,
      autoSubmitOnDispatch,
      floatingDockEnabled,
      themeMode,
      directPromptLang,
      remoteUrl
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `google-ai-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出工作台完整配置备份 JSON (v2)');
  }, [
    autoOrganizeDownloads,
    autoSubmitOnDispatch,
    composeExportPresets,
    customToolsState,
    directPromptLang,
    floatingDockEnabled,
    getExportTemplateState,
    hiddenMediaByProject,
    lowCreditThreshold,
    remoteUrl,
    showToast,
    themeMode
  ]);

  const handleImportBackup = useCallback(
    (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText) as unknown;
        const updates = sanitizeImportedBackup(parsed);
        if (!updates) {
          showToast('配置文件格式无效', true);
          return;
        }
        if (Object.keys(updates).length === 0) {
          showToast('备份文件中未包含可导入的有效配置项', true);
          return;
        }
        applyBackupTemplateUpdates(updates);
        if (updates.composeExportPresets) {
          setComposeExportPresets?.(updates.composeExportPresets);
        }
        if (updates.hiddenMediaByProject) {
          applyRestoredHiddenMedia(updates.hiddenMediaByProject);
        }
        if (updates.customToolsState) {
          customToolsStateRef.current = updates.customToolsState;
          setCustomToolsState(updates.customToolsState);
        }
        if (typeof updates.lowCreditThreshold === 'number') {
          setLowCreditThreshold(updates.lowCreditThreshold);
        }
        if (typeof updates.autoOrganizeDownloads === 'boolean') {
          setAutoOrganizeDownloads(updates.autoOrganizeDownloads);
        }
        if (typeof updates.autoSubmitOnDispatch === 'boolean') {
          setAutoSubmitOnDispatch(updates.autoSubmitOnDispatch);
        }
        if (typeof updates.floatingDockEnabled === 'boolean') {
          setFloatingDockEnabled(updates.floatingDockEnabled);
        }
        if (updates.themeMode) {
          setThemeMode(updates.themeMode);
        }
        if (updates.directPromptLang) {
          setDirectPromptLang(updates.directPromptLang);
        }
        // 远程规则能改写工具适配行为：备份里的非空地址只做提示，经用户确认后才启用
        const { remoteRulesUrl, ...storageUpdates } = updates;
        if (remoteRulesUrl) {
          setPendingImportedRulesUrl(remoteRulesUrl);
        } else if (remoteRulesUrl === '') {
          setRemoteUrl('');
          setPendingImportedRulesUrl(null);
          void chrome.storage.local.remove?.('remoteRules');
        }
        const persisted: Record<string, unknown> = { ...storageUpdates };
        if (remoteRulesUrl === '') persisted.remoteRulesUrl = '';
        Promise.resolve(chrome.storage.local.set(persisted)).catch(() => {
          showToast('备份写入本地存储失败（可能超出 10MB 配额）', true);
        });
        showToast(
          remoteRulesUrl
            ? '已恢复配置备份；其中的远程规则地址需在设置页确认后才启用'
            : '已恢复工作台配置备份'
        );
      } catch {
        showToast('解析备份 JSON 失败，请检查文件是否损坏', true);
      }
    },
    [
      applyBackupTemplateUpdates,
      applyRestoredHiddenMedia,
      setAutoOrganizeDownloads,
      setAutoSubmitOnDispatch,
      setComposeExportPresets,
      setCustomToolsState,
      setDirectPromptLang,
      setFloatingDockEnabled,
      setLowCreditThreshold,
      setThemeMode,
      showToast
    ]
  );

  return {
    remoteUrl,
    setRemoteUrl,
    compatReport,
    nativeDoctorReport,
    handleDiagnoseActiveTab,
    handleRunFullDoctor,
    handleToggleToolVisibility,
    handleMoveTool,
    handleAddCustomTool,
    handleDeleteCustomTool,
    syncRules,
    pendingImportedRulesUrl,
    confirmImportedRulesUrl,
    dismissImportedRulesUrl,
    handleCopyCompatReport,
    handleCopySanitizedDoctorPack,
    handleExportBackup,
    handleImportBackup
  };
}
