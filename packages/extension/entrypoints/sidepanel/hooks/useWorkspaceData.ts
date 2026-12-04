import { useMemo, useState } from 'react';
import {
  applyCustomTools,
  ComposeExportPreset,
  CreditHistoryEntry,
  CustomToolsState,
  mergeToolConfigs,
  QuotaState,
  QuotaSyncStatus,
  RecentPromptEntry,
  RemoteRulesConfig,
  ToolConfig,
  ToolId,
  UsageStats
} from '@workspace/shared';

/** 由后台与存储驱动的数据：工具配置、额度、用量与历史 */
export function useWorkspaceData() {
  const [remoteRules, setRemoteRules] = useState<RemoteRulesConfig | undefined>(undefined);
  const [customToolsState, setCustomToolsState] = useState<CustomToolsState>({});
  const [composeExportPresets, setComposeExportPresets] = useState<ComposeExportPreset[]>([]);
  const [quotas, setQuotas] = useState<Partial<Record<ToolId, QuotaState>>>({});
  const [quotaSyncStatus, setQuotaSyncStatus] = useState<QuotaSyncStatus | null>(null);
  const [usage, setUsage] = useState<Record<string, UsageStats>>({});
  const [creditHistory, setCreditHistory] = useState<CreditHistoryEntry[]>([]);
  const [recentPrompts, setRecentPrompts] = useState<RecentPromptEntry[]>([]);
  const [lastDispatchedToolId, setLastDispatchedToolId] = useState<ToolId | null>(null);

  const allTools = useMemo<ToolConfig[]>(
    () => applyCustomTools(mergeToolConfigs(remoteRules), customToolsState),
    [remoteRules, customToolsState]
  );
  const enabledTools = useMemo(() => allTools.filter((t) => t.enabled !== false), [allTools]);

  return {
    allTools,
    enabledTools,
    setRemoteRules,
    customToolsState,
    setCustomToolsState,
    composeExportPresets,
    setComposeExportPresets,
    quotas,
    setQuotas,
    quotaSyncStatus,
    setQuotaSyncStatus,
    usage,
    setUsage,
    creditHistory,
    setCreditHistory,
    recentPrompts,
    setRecentPrompts,
    lastDispatchedToolId,
    setLastDispatchedToolId
  };
}

export type WorkspaceData = ReturnType<typeof useWorkspaceData>;
