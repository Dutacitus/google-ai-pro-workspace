import { useEffect, useState } from 'react';
import { matchToolByUrl, ToolConfig, ToolId } from '@workspace/shared';

/** 跟踪当前激活与已打开的工具标签页 */
export function useTabsSync(allTools: ToolConfig[]) {
  const [activeToolId, setActiveToolId] = useState<ToolId | null>(null);
  const [openToolIds, setOpenToolIds] = useState<Set<ToolId>>(() => new Set());

  useEffect(() => {
    const syncTabs = async () => {
      const tabs = await chrome.tabs.query({});
      const currentTabs = await chrome.tabs.query({ currentWindow: true });
      const activeTabObj = currentTabs.find((t) => t.active);
      setActiveToolId(matchToolByUrl(allTools, activeTabObj?.url)?.id ?? null);

      const opened = new Set<ToolId>();
      for (const tab of tabs) {
        const matched = matchToolByUrl(allTools, tab.url);
        if (matched) opened.add(matched.id);
      }
      setOpenToolIds(opened);
    };

    const onUpdated = (_tabId: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (info.url || info.status === 'complete') {
        void syncTabs();
      }
    };

    void syncTabs();
    chrome.tabs.onActivated.addListener(syncTabs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(syncTabs);
    return () => {
      chrome.tabs.onActivated.removeListener(syncTabs);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(syncTabs);
    };
  }, [allTools]);

  return { activeToolId, openToolIds };
}
