import {
  CustomToolsState,
  RecentPromptEntry,
  ToolConfig,
  ToolId,
  UsageStats
} from './types';
import { BUILTIN_TOOL_IDS } from './tool-safety';

/** 合并用户自定义工具、显隐状态与排序 */
export function applyCustomTools(
  baseTools: ToolConfig[],
  custom?: CustomToolsState | null
): ToolConfig[] {
  const hiddenSet = new Set<ToolId>(custom?.hiddenIds ?? []);
  const byId = new Map<ToolId, ToolConfig>();

  for (const tool of baseTools) {
    byId.set(tool.id, {
      ...tool,
      enabled: !hiddenSet.has(tool.id)
    });
  }

  for (const customTool of custom?.customTools ?? []) {
    if (!customTool?.id || !customTool.name || !customTool.defaultUrl) continue;
    // 自定义工具不得顶替内置工具（兼容清理历史存储中的异常数据）
    if (BUILTIN_TOOL_IDS.has(customTool.id)) continue;
    const urlPrefixes =
      customTool.urlPrefixes?.length > 0 ? customTool.urlPrefixes : [customTool.defaultUrl];
    byId.set(customTool.id, {
      ...customTool,
      urlPrefixes,
      isCustom: true,
      enabled: !hiddenSet.has(customTool.id),
      quotaRule: customTool.quotaRule ?? { fallbackText: '自定义在线' }
    });
  }

  const ordered: ToolConfig[] = [];
  const seen = new Set<ToolId>();

  for (const id of custom?.order ?? []) {
    const found = byId.get(id);
    if (found && !seen.has(id)) {
      ordered.push(found);
      seen.add(id);
    }
  }

  for (const [id, tool] of byId.entries()) {
    if (!seen.has(id)) {
      ordered.push(tool);
      seen.add(id);
    }
  }

  return ordered;
}

/** 从文本中解析数值余额（兼容 "1,250"、"剩余: 1,250 积分" 等） */
export function parseNumericBalance(raw: string): number | undefined {
  const match = raw.match(/\d[\d,]*(?:\.\d+)?/);
  if (!match) return undefined;
  const num = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(num) ? num : undefined;
}

export function formatLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 记录单次工具使用，维护今日计数与滚动 7 天计数 */
export function recordDailyUsage(
  prev: UsageStats | undefined,
  now: Date = new Date()
): UsageStats {
  const todayKey = formatLocalDateKey(now);
  const nextDaily: Record<string, number> = { ...(prev?.dailyCounts ?? {}) };
  nextDaily[todayKey] = (nextDaily[todayKey] ?? 0) + 1;

  // 仅保留最近 7 天（含今天）
  const allowedKeys = new Set<string>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    allowedKeys.add(formatLocalDateKey(d));
  }

  let weekCount = 0;
  for (const key of Object.keys(nextDaily)) {
    if (!allowedKeys.has(key)) {
      delete nextDaily[key];
    } else {
      weekCount += nextDaily[key];
    }
  }

  return {
    todayDate: todayKey,
    todayCount: nextDaily[todayKey],
    weekCount,
    dailyCounts: nextDaily
  };
}

/** 将新发送的 Prompt 插入最近使用历史（去重并截断上限） */
export function pushRecentPrompt(
  list: RecentPromptEntry[],
  text: string,
  targetToolId: ToolId,
  maxItems = 10,
  now = Date.now()
): RecentPromptEntry[] {
  const trimmed = text.trim();
  if (!trimmed) return list;

  const deduped = list.filter((entry) => entry.text.trim() !== trimmed);
  return [{ id: `rp-${now}`, text: trimmed, targetToolId, sentAt: now }, ...deduped].slice(
    0,
    maxItems
  );
}

/** 派发前预检或缺失输入框时，根据目标工具与当前 URL 判断是否明确停在非创作页面 */
export function classifyNonCreationPageHint(toolId: ToolId, url: string): string | null {
  const cleanUrl = url.trim();
  if (!cleanUrl) return null;
  if (cleanUrl.startsWith('https://accounts.google.com')) {
    return '目标工具当前停留在 Google 登录页，请先完成登录后再派发';
  }
  let parsed: URL;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || '/';

  if (
    toolId === 'notebooklm' &&
    (hostname === 'notebook.google.com' || hostname === 'notebooklm.google.com') &&
    (pathname === '/' || pathname === '')
  ) {
    return 'Gemini Notebook（原 NotebookLM）当前在首页列表，请先打开或新建一个笔记本后再派发';
  }

  if (toolId === 'flow') {
    if (hostname === 'labs.google' && !pathname.includes('/tools/flow')) {
      return '当前 labs.google 页面不是 Flow 创作页，请先进入 Flow 项目后再派发';
    }
    if (
      (hostname === 'flow.google.com' || hostname === 'flow.google') &&
      !pathname.includes('/project/')
    ) {
      return 'Flow 当前停留在项目首页，请先点进一个项目（或点击「新建项目」）进入创作页后再派发';
    }
  }

  if (toolId === 'flowmusic') {
    if (hostname === 'labs.google' && !pathname.includes('/tools/music-fx')) {
      return '当前 labs.google 页面不是 Flow Music 创作页，请先进入音乐创作界面后再派发';
    }
    if (/^\/(?:about|pricing|faq|terms|privacy)\b/i.test(pathname)) {
      return 'Flow Music 当前页面不是创作界面，请先返回音乐创作页后再派发';
    }
  }

  return null;
}
