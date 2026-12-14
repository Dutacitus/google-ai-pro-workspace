import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildBridgeShotPrompt,
  buildContinuityPolishPrompt,
  inferQueueTargetForParts,
  markStoryboardSent,
  NativeActionResult,
  QueueTargetTool,
  resetStoryboardItem,
  splitStoryboardItems,
  StoryboardInboxBatch,
  StoryboardItem,
  StoryboardPart,
  TemplateBrief,
  ToolId
} from '@workspace/shared';
import { sendExtMessage } from '../lib/ext-message';

interface UseStoryboardOptions {
  currentProjectRef: React.MutableRefObject<string>;
  templateBriefRef: React.MutableRefObject<TemplateBrief>;
  draft: string;
  setDraft: (text: string) => void;
  setActiveTab: (tab: 'workspace' | 'storyboard' | 'archives' | 'settings') => void;
  dispatchTextTo: (
    targetToolId: ToolId,
    text: string,
    opts?: { markStoryboardId?: string; autoSubmit?: boolean }
  ) => Promise<unknown>;
  showToast: (msg: string, isError?: boolean, action?: { label: string; onClick: () => void }) => void;
}

export function useStoryboard({
  currentProjectRef,
  templateBriefRef,
  draft,
  setDraft,
  setActiveTab,
  dispatchTextTo,
  showToast
}: UseStoryboardOptions) {
  const [storyboardItems, setStoryboardItems] = useState<StoryboardItem[]>([]);
  const [storyboardByProject, setStoryboardByProject] = useState<
    Record<string, StoryboardItem[]>
  >({});
  const storyboardByProjectRef = useRef(storyboardByProject);
  storyboardByProjectRef.current = storyboardByProject;

  const [queueTargetByProject, setQueueTargetByProject] = useState<
    Record<string, QueueTargetTool>
  >({});
  const queueTargetByProjectRef = useRef(queueTargetByProject);
  queueTargetByProjectRef.current = queueTargetByProject;
  const [queueTargetTool, setQueueTargetToolState] = useState<QueueTargetTool>('flow');

  const persistQueueTargetForProject = useCallback(
    (projectName: string, target: QueueTargetTool) => {
      const nextMap = { ...queueTargetByProjectRef.current, [projectName]: target };
      queueTargetByProjectRef.current = nextMap;
      setQueueTargetByProject(nextMap);
      setQueueTargetToolState(target);
      chrome.storage.local.set({ queueTargetByProject: nextMap });
    },
    []
  );

  const setQueueTargetTool = useCallback(
    (target: QueueTargetTool) => {
      persistQueueTargetForProject(currentProjectRef.current, target);
    },
    [currentProjectRef, persistQueueTargetForProject]
  );

  const persistStoryboardForProject = useCallback(
    (projectName: string, nextItems: StoryboardItem[]) => {
      const nextMap = { ...storyboardByProjectRef.current, [projectName]: nextItems };
      storyboardByProjectRef.current = nextMap;
      setStoryboardByProject(nextMap);
      setStoryboardItems(nextItems);
      chrome.storage.local.set({
        storyboardByProject: nextMap,
        storyboardItems: nextItems
      });
    },
    []
  );

  const hydrateStoryboard = useCallback(
    (
      storedMapRaw: Record<string, StoryboardItem[]> | undefined,
      legacyItems: StoryboardItem[] | undefined,
      resolvedProject: string,
      storedTargetMapRaw?: Record<string, QueueTargetTool>
    ) => {
      const storedMap = storedMapRaw ?? {};
      const nextMap: Record<string, StoryboardItem[]> = { ...storedMap };
      if (!Array.isArray(nextMap[resolvedProject]) && Array.isArray(legacyItems)) {
        nextMap[resolvedProject] = legacyItems;
        chrome.storage.local.set({ storyboardByProject: nextMap });
      }
      storyboardByProjectRef.current = nextMap;
      setStoryboardByProject(nextMap);
      const currentItems = nextMap[resolvedProject] ?? [];
      setStoryboardItems(currentItems);

      const cleanTargetMap: Record<string, QueueTargetTool> = {};
      if (storedTargetMapRaw && typeof storedTargetMapRaw === 'object') {
        for (const [k, v] of Object.entries(storedTargetMapRaw)) {
          if (v === 'flow' || v === 'flowmusic') cleanTargetMap[k] = v;
        }
      }
      queueTargetByProjectRef.current = cleanTargetMap;
      setQueueTargetByProject(cleanTargetMap);
      const storedTarget = cleanTargetMap[resolvedProject];
      setQueueTargetToolState(
        storedTarget ?? (currentItems.length > 0 ? inferQueueTargetForParts(currentItems) : 'flow')
      );
    },
    []
  );

  const syncStoryboardForProjectSwitch = useCallback((projectName: string) => {
    const nextList = storyboardByProjectRef.current[projectName] ?? [];
    setStoryboardItems(nextList);
    chrome.storage.local.set({ storyboardItems: nextList });
    const storedTarget = queueTargetByProjectRef.current[projectName];
    setQueueTargetToolState(
      storedTarget ?? (nextList.length > 0 ? inferQueueTargetForParts(nextList) : 'flow')
    );
  }, []);

  /** 改写当前项目里的某一条；条目已不存在时忽略 */
  const patchItem = useCallback(
    (id: string, change: (item: StoryboardItem) => StoryboardItem) => {
      const proj = currentProjectRef.current;
      const list = storyboardByProjectRef.current[proj] ?? [];
      if (!list.some((s) => s.id === id)) return false;
      persistStoryboardForProject(
        proj,
        list.map((s) => (s.id === id ? change(s) : s))
      );
      return true;
    },
    [currentProjectRef, persistStoryboardForProject]
  );

  const markStoryboardDone = useCallback(
    (id: string, toolId?: ToolId) => {
      patchItem(id, (item) => markStoryboardSent(item, toolId));
    },
    [patchItem]
  );

  useEffect(() => {
    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName?: string
    ) => {
      if (areaName && areaName !== 'local') return;
      if (changes.queueTargetByProject?.newValue) {
        const rawTargets = changes.queueTargetByProject.newValue as Record<
          string,
          QueueTargetTool
        >;
        queueTargetByProjectRef.current = rawTargets;
        setQueueTargetByProject(rawTargets);
        const curTarget = rawTargets[currentProjectRef.current];
        if (curTarget === 'flow' || curTarget === 'flowmusic') {
          setQueueTargetToolState(curTarget);
        }
      }
      if (changes.storyboardByProject?.newValue) {
        const nextMap = changes.storyboardByProject.newValue as Record<
          string,
          StoryboardItem[]
        >;
        storyboardByProjectRef.current = nextMap;
        setStoryboardByProject(nextMap);
        if (Array.isArray(nextMap[currentProjectRef.current])) {
          setStoryboardItems(nextMap[currentProjectRef.current]);
        }
      } else if (Array.isArray(changes.storyboardItems?.newValue)) {
        const items = changes.storyboardItems.newValue as StoryboardItem[];
        setStoryboardItems(items);
        const nextMap = { ...storyboardByProjectRef.current, [currentProjectRef.current]: items };
        storyboardByProjectRef.current = nextMap;
        setStoryboardByProject(nextMap);
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => chrome.storage.onChanged.removeListener(onStorageChange);
  }, [currentProjectRef]);

  /** 把拆好的段落写入当前项目队列，返回给用户看的结果说明 */
  const applyStoryboardParts = useCallback(
    (parts: StoryboardPart[], mode: 'replace' | 'append') => {
      const now = Date.now();
      const newItems: StoryboardItem[] = parts.map((part, idx) => ({
        id: `sb-${now}-${idx}`,
        text: part.text,
        done: false,
        ...(part.kind ? { kind: part.kind } : {})
      }));
      const proj = currentProjectRef.current;
      const currentList = storyboardByProjectRef.current[proj] ?? [];
      const next = mode === 'append' ? [...currentList, ...newItems] : newItems;
      persistStoryboardForProject(proj, next);
      if (mode === 'replace' || currentList.length === 0) {
        persistQueueTargetForProject(proj, inferQueueTargetForParts(parts));
      }
      const music = parts.filter((p) => p.kind === 'music').length;
      const shots = parts.length - music;
      const counted = [shots ? `${shots} 条分镜` : '', music ? `${music} 条配乐` : '']
        .filter(Boolean)
        .join('和 ');
      return mode === 'append' ? `已追加 ${counted}（共 ${next.length} 条）` : `已拆分为 ${counted}`;
    },
    [currentProjectRef, persistStoryboardForProject, persistQueueTargetForProject]
  );

  const splitDraftIntoStoryboard = useCallback(
    (switchToStoryboardTab: boolean, mode: 'replace' | 'append' = 'replace') => {
      const parts = splitStoryboardItems(draft);
      if (parts.length === 0) {
        showToast('未能从草稿中拆出有效分镜', true);
        return;
      }
      const message = applyStoryboardParts(parts, mode);
      if (switchToStoryboardTab) {
        setActiveTab('storyboard');
      }
      showToast(message);
    },
    [draft, applyStoryboardParts, setActiveTab, showToast]
  );

  const handleToggleStoryboardDone = useCallback(
    (id: string) => {
      patchItem(id, (item) =>
        item.done ? resetStoryboardItem(item) : markStoryboardSent(item, undefined)
      );
    },
    [patchItem]
  );

  const handleToggleStoryboardKind = useCallback(
    (id: string) => {
      patchItem(id, ({ id: itemId, text, kind, repeatCount }) => ({
        id: itemId,
        text,
        done: false,
        ...(kind === 'music' ? {} : { kind: 'music' as const }),
        ...(repeatCount === 2 || repeatCount === 3 ? { repeatCount } : {})
      }));
    },
    [patchItem]
  );

  const handleCycleStoryboardRepeat = useCallback(
    (id: string) => {
      patchItem(id, (item) => {
        const cur = item.repeatCount === 2 ? 2 : item.repeatCount === 3 ? 3 : 1;
        const nextRepeat: 1 | 2 | 3 = cur === 1 ? 2 : cur === 2 ? 3 : 1;
        if (nextRepeat === 1) {
          const rest = { ...item };
          delete rest.repeatCount;
          return rest;
        }
        return { ...item, repeatCount: nextRepeat };
      });
    },
    [patchItem]
  );

  const handleUnlinkStoryboardDownload = useCallback(
    (id: string) => {
      patchItem(id, (item) => {
        const next = { ...item };
        delete next.downloadedFile;
        delete next.downloadedAt;
        return next;
      });
    },
    [patchItem]
  );

  const handleUpdateStoryboardItem = useCallback(
    (id: string, newText: string) => {
      const proj = currentProjectRef.current;
      const next = (storyboardByProjectRef.current[proj] ?? []).map((s) =>
        s.id === id ? { ...s, text: newText } : s
      );
      persistStoryboardForProject(proj, next);
      showToast('分镜内容已更新');
    },
    [currentProjectRef, persistStoryboardForProject, showToast]
  );

  const handleMoveStoryboardItem = useCallback(
    (id: string, delta: -1 | 1) => {
      const proj = currentProjectRef.current;
      const list = storyboardByProjectRef.current[proj] ?? [];
      const idx = list.findIndex((s) => s.id === id);
      const targetIdx = idx + delta;
      if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
      const next = [...list];
      [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
      persistStoryboardForProject(proj, next);
    },
    [currentProjectRef, persistStoryboardForProject]
  );

  const handleAddStoryboardItem = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const proj = currentProjectRef.current;
      const list = storyboardByProjectRef.current[proj] ?? [];
      const next: StoryboardItem[] = [...list, { id: `sb-${Date.now()}`, text: clean, done: false }];
      persistStoryboardForProject(proj, next);
      showToast('已添加分镜');
    },
    [currentProjectRef, persistStoryboardForProject, showToast]
  );

  const handleResetAllStoryboard = useCallback(() => {
    const proj = currentProjectRef.current;
    const list = storyboardByProjectRef.current[proj] ?? [];
    if (list.length === 0) return;
    const next = list.map(resetStoryboardItem);
    persistStoryboardForProject(proj, next);
    showToast('已重置全部分镜状态');
  }, [currentProjectRef, persistStoryboardForProject, showToast]);

  const handleRemoveStoryboardItem = useCallback(
    (id: string) => {
      const proj = currentProjectRef.current;
      const next = (storyboardByProjectRef.current[proj] ?? []).filter((s) => s.id !== id);
      persistStoryboardForProject(proj, next);
    },
    [currentProjectRef, persistStoryboardForProject]
  );

  const handleClearCompletedStoryboard = useCallback(() => {
    const proj = currentProjectRef.current;
    const next = (storyboardByProjectRef.current[proj] ?? []).filter((s) => !s.done);
    persistStoryboardForProject(proj, next);
  }, [currentProjectRef, persistStoryboardForProject]);

  const handlePolishQueueContinuity = useCallback(
    (autoSubmit?: boolean) => {
      const list = storyboardByProjectRef.current[currentProjectRef.current] ?? [];
      if (list.filter((s) => s.kind !== 'music').length < 2) {
        showToast('至少需要 2 条分镜才能做队列衔接优化', true);
        return;
      }
      const prompt = buildContinuityPolishPrompt(list, templateBriefRef.current);
      setDraft(prompt);
      chrome.storage.local.set({ draftPrompt: prompt });
      void dispatchTextTo('gemini', prompt, { autoSubmit });
    },
    [currentProjectRef, templateBriefRef, setDraft, dispatchTextTo, showToast]
  );

  const handleGenerateBridgeShot = useCallback(
    (prevText: string, nextText: string, autoSubmit?: boolean) => {
      if (!prevText.trim() || !nextText.trim()) return;
      const prompt = buildBridgeShotPrompt(prevText, nextText, templateBriefRef.current);
      setDraft(prompt);
      chrome.storage.local.set({ draftPrompt: prompt });
      void dispatchTextTo('gemini', prompt, { autoSubmit });
    },
    [templateBriefRef, setDraft, dispatchTextTo]
  );

  /** 从 Native Host 的外部 MCP 分镜收件箱拉取推送任务并合并到对应项目队列 */
  const pullStoryboardInbox = useCallback(
    async (silent = true): Promise<number> => {
      if (typeof chrome === 'undefined' || typeof chrome.runtime?.sendMessage !== 'function') {
        return 0;
      }
      try {
        const res = await sendExtMessage<
          NativeActionResult<{ batches?: StoryboardInboxBatch[] }>
        >({ type: 'NATIVE_PULL_STORYBOARD_INBOX' }, 8000);
        const batches = res.ok && Array.isArray(res.data?.batches) ? res.data.batches : [];
        if (batches.length === 0) {
          if (!silent) {
            showToast(res.ok ? '外部 MCP 收件箱暂无新分镜' : res.message, !res.ok);
          }
          return 0;
        }

        const nextMap: Record<string, StoryboardItem[]> = { ...storyboardByProjectRef.current };
        let totalItems = 0;
        const touchedProjects = new Set<string>();

        for (const batch of batches) {
          const targetProj = batch.project?.trim() || currentProjectRef.current || '默认项目';
          touchedProjects.add(targetProj);
          const mapped: StoryboardItem[] = batch.items.map((item, idx) => ({
            id: `inbox-${batch.id}-${idx}`,
            text: item.text,
            done: false,
            ...(item.kind === 'music' ? { kind: 'music' as const } : {}),
            ...(item.repeatCount === 2 || item.repeatCount === 3
              ? { repeatCount: item.repeatCount }
              : {})
          }));
          totalItems += mapped.length;
          const prevList = nextMap[targetProj] ?? [];
          nextMap[targetProj] = batch.mode === 'replace' ? mapped : [...prevList, ...mapped];
        }

        storyboardByProjectRef.current = nextMap;
        setStoryboardByProject(nextMap);
        const curProj = currentProjectRef.current;
        const storageUpdates: Record<string, unknown> = { storyboardByProject: nextMap };
        if (touchedProjects.has(curProj)) {
          const curItems = nextMap[curProj] ?? [];
          setStoryboardItems(curItems);
          storageUpdates.storyboardItems = curItems;
          if (curItems.length > 0 && !queueTargetByProjectRef.current[curProj]) {
            persistQueueTargetForProject(curProj, inferQueueTargetForParts(curItems));
          }
        }
        chrome.storage.local.set(storageUpdates);

        if (totalItems > 0) {
          showToast(`已从外部收件箱同步 ${totalItems} 条分镜（${batches.length} 批）`);
        }
        return totalItems;
      } catch {
        if (!silent) showToast('读取外部分镜收件箱失败', true);
        return 0;
      }
    },
    [currentProjectRef, persistQueueTargetForProject, showToast]
  );

  return {
    storyboardItems,
    storyboardByProject,
    queueTargetTool,
    setQueueTargetTool,
    hydrateStoryboard,
    persistStoryboardForProject,
    syncStoryboardForProjectSwitch,
    markStoryboardDone,
    applyStoryboardParts,
    splitDraftIntoStoryboard,
    handleToggleStoryboardDone,
    handleToggleStoryboardKind,
    handleCycleStoryboardRepeat,
    handleUnlinkStoryboardDownload,
    handleUpdateStoryboardItem,
    handleMoveStoryboardItem,
    handleAddStoryboardItem,
    handleResetAllStoryboard,
    handleRemoveStoryboardItem,
    handleClearCompletedStoryboard,
    handlePolishQueueContinuity,
    handleGenerateBridgeShot,
    pullStoryboardInbox
  };
}
