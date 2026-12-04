import React from 'react';
import { splitStoryboardPrompts, StoryboardItem, ToolId } from '@workspace/shared';
import { sendExtMessage } from '../lib/ext-message';
import type { ChromeInternalUrl, TabKey } from '../types';

interface WorkspaceActionsOptions {
  draft: string;
  setDraft: (value: string) => void;
  currentProject: string;
  isWorking: boolean;
  setIsWorking: (value: boolean) => void;
  setActiveTab: (tab: TabKey) => void;
  persistStoryboardForProject: (project: string, items: StoryboardItem[]) => void;
  showToast: (msg: string, isError?: boolean) => void;
}

/** 工作台页的一次性操作：补开工具、刷新额度、抓取与复制 */
export function useWorkspaceActions({
  draft,
  setDraft,
  currentProject,
  isWorking,
  setIsWorking,
  setActiveTab,
  persistStoryboardForProject,
  showToast
}: WorkspaceActionsOptions) {
  const openAllTools = async () => {
    setIsWorking(true);
    const res = await sendExtMessage({ type: 'OPEN_ALL_TOOLS' });
    setIsWorking(false);
    showToast(res.message, !res.ok);
  };

  const refreshQuota = async (e: React.MouseEvent, toolId: ToolId) => {
    e.stopPropagation();
    const res = await sendExtMessage({ type: 'REFRESH_QUOTA', payload: { toolId } });
    showToast(res.message, !res.ok);
  };

  const refreshAllQuotas = async () => {
    if (isWorking) return;
    setIsWorking(true);
    const res = await sendExtMessage({ type: 'REFRESH_ALL_QUOTAS' });
    setIsWorking(false);
    showToast(res.message, !res.ok);
  };

  const grabFromActivePage = async (type: 'GRAB_LATEST_RESPONSE' | 'GRAB_PAGE_SELECTION') => {
    setIsWorking(true);
    const res = await sendExtMessage({ type });
    setIsWorking(false);
    if (!res.ok) {
      showToast(res.message, true);
      return;
    }
    setDraft(res.message);
    showToast('已抓取到中转站');
  };

  const grabAndSplit = async () => {
    if (isWorking) return;
    setIsWorking(true);
    const res = await sendExtMessage({ type: 'GRAB_LATEST_RESPONSE' });
    setIsWorking(false);
    if (!res.ok) {
      showToast(res.message, true);
      return;
    }
    setDraft(res.message);
    const parts = splitStoryboardPrompts(res.message);
    if (parts.length >= 2) {
      const items: StoryboardItem[] = parts.map((text, idx) => ({
        id: `sb-${Date.now()}-${idx}`,
        text,
        done: false
      }));
      persistStoryboardForProject(currentProject, items);
      setActiveTab('storyboard');
      showToast(`已抓取并拆分为 ${items.length} 条分镜`);
    } else {
      showToast('已抓取回复到中转站（单段内容未拆队列）');
    }
  };

  const copyDraft = async () => {
    if (!draft.trim()) return;
    try {
      await navigator.clipboard.writeText(draft);
      showToast('已复制到剪贴板');
    } catch {
      showToast('剪贴板写入失败，请手动复制', true);
    }
  };

  const openChromeUrl = async (url: ChromeInternalUrl) => {
    const res = await sendExtMessage({ type: 'OPEN_CHROME_URL', payload: { url } });
    if (!res.ok) showToast(res.message, true);
  };

  const reloadExtension = () => {
    try {
      chrome.runtime.reload();
    } catch (err) {
      showToast(`重载失败：${String(err)}`, true);
    }
  };

  return {
    openAllTools,
    refreshQuota,
    refreshAllQuotas,
    grabFromActivePage,
    grabAndSplit,
    copyDraft,
    openChromeUrl,
    reloadExtension
  };
}
