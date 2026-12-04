import {
  ActionResult,
  QuotaState,
  splitStoryboardPrompts,
  StoryboardItem,
  ToolId
} from '@workspace/shared';
import {
  diagnoseMissingPromptInput,
  fillPromptInput,
  GENERIC_INPUT_SELECTOR,
  submitPromptInput
} from '../adapters/dom-input';
import { FloatingQuickDock, FloatingDockCallbacks } from '../adapters/floating-dock';
import type { ContentLifecycle, ExtensionBridge } from './extension-bridge';
import { extractLatestResponseText, resolveProjectKey, waitForPromptInput } from './page-context';
import type { ToolBinding } from './tool-binding';

type StoryboardMap = Record<string, StoryboardItem[]>;

const SUBMIT_DELAY_MS = 220;

/** 页内悬浮胶囊：缓存其展示状态并实现各按钮动作 */
export function createDockController(
  lifecycle: ContentLifecycle,
  bridge: ExtensionBridge,
  binding: ToolBinding
) {
  let dock: FloatingQuickDock | null = null;
  const view = {
    enabled: true,
    topPct: 58,
    quotas: {} as Partial<Record<ToolId, QuotaState>>,
    draftPrompt: '',
    currentProject: '默认项目',
    storyboardItems: [] as StoryboardItem[]
  };

  const snapshot = (activeToolId: ToolId) => ({
    ...view,
    tools: binding.tools,
    activeToolId
  });

  const sync = () => {
    if (lifecycle.isDead() || !dock || !binding.matched) return;
    dock.update(snapshot(binding.matched.id));
  };

  const feedback = (message: string, isError?: boolean) => dock?.showFeedback(message, isError);

  const grabReply = (): string | null => {
    const cfg = binding.effectiveConfig();
    const text = extractLatestResponseText(cfg);
    if (!text) feedback(`未在 ${cfg.name} 找到可提取回复`, true);
    return text;
  };

  const readStoryboard = async () => {
    const cur = await bridge.storageGet([
      'currentProject',
      'storyboardByProject',
      'storyboardItems'
    ]);
    const project = resolveProjectKey(cur.currentProject ?? view.currentProject);
    view.currentProject = project;
    const byProject = (cur.storyboardByProject as StoryboardMap | undefined) ?? {};
    return { cur, project, byProject };
  };

  const writeStoryboard = async (
    project: string,
    byProject: StoryboardMap,
    items: StoryboardItem[],
    extra: Record<string, unknown> = {}
  ) => {
    view.storyboardItems = items;
    await bridge.storageSet({
      ...extra,
      storyboardItems: items,
      storyboardByProject: { ...byProject, [project]: items }
    });
  };

  /** 填入当前页面输入框；找不到时给出诊断并返回 false */
  const fillPage = async (text: string, autoSubmit?: boolean): Promise<boolean> => {
    const selector = binding.effectiveConfig().promptInputSelector || GENERIC_INPUT_SELECTOR;
    const inputEl = await waitForPromptInput(selector, 3000);
    if (!inputEl) {
      feedback(diagnoseMissingPromptInput(window.location.href, selector), true);
      return false;
    }
    fillPromptInput(inputEl, text);
    if (autoSubmit) {
      setTimeout(() => {
        if (!lifecycle.isDead()) submitPromptInput(inputEl);
      }, SUBMIT_DELAY_MS);
    }
    return true;
  };

  const handlers: FloatingDockCallbacks = {
    onSwitchTool: (toolId) => {
      bridge.send({ type: 'SWITCH_TOOL', payload: { toolId } });
    },
    onOpenAllTools: () => {
      bridge.send({ type: 'OPEN_ALL_TOOLS' }, (res) => {
        const r = res as ActionResult | undefined;
        feedback(r?.message || '已触发全开工具', r?.ok === false);
      });
    },
    onGrabReply: async () => {
      const text = grabReply();
      if (!text) return;
      view.draftPrompt = text;
      await bridge.storageSet({ draftPrompt: text, draftUpdatedAt: Date.now() });
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // 忽略剪贴板权限受限
      }
      feedback(`已抓取 ${text.length} 字到中转站`);
    },
    onGrabAndSplit: async () => {
      const text = grabReply();
      if (!text) return;
      view.draftPrompt = text;
      const draftFields = { draftPrompt: text, draftUpdatedAt: Date.now() };
      const parts = splitStoryboardPrompts(text);
      if (parts.length < 2) {
        await bridge.storageSet(draftFields);
        sync();
        feedback('已抓取到草稿（单段内容未拆队列）');
        return;
      }
      const items: StoryboardItem[] = parts.map((chunk, idx) => ({
        id: `sb-${Date.now()}-${idx}`,
        text: chunk,
        done: false
      }));
      view.storyboardItems = items;
      const { project, byProject } = await readStoryboard();
      await writeStoryboard(project, byProject, items, draftFields);
      sync();
      feedback(`已拆 ${items.length} 条分镜，切到 Flow 即可连发`);
    },
    onFillNextShot: async (item, options) => {
      if (!(await fillPage(item.text, options?.autoSubmit))) return;
      const { cur, project, byProject } = await readStoryboard();
      const list = Array.isArray(byProject[project])
        ? byProject[project]
        : Array.isArray(cur.storyboardItems)
          ? (cur.storyboardItems as StoryboardItem[])
          : view.storyboardItems;
      const nextList = list.map((s) => (s.id === item.id ? { ...s, done: true } : s));
      await writeStoryboard(project, byProject, nextList);
      sync();
      feedback(options?.autoSubmit ? '已填入分镜并触发自动提交' : '已填入分镜并标记完成');
    },
    onFillDraft: async (options) => {
      const latest = await bridge.storageGet('draftPrompt');
      const text = typeof latest.draftPrompt === 'string' ? latest.draftPrompt : view.draftPrompt;
      if (!text.trim()) {
        feedback('草稿箱为空', true);
        return;
      }
      if (!(await fillPage(text, options?.autoSubmit))) return;
      const name = binding.effectiveConfig().name;
      feedback(options?.autoSubmit ? `已填入 ${name} 并提交` : `已填入 ${name}`);
    },
    onDisable: () => {
      view.enabled = false;
      sync();
      void bridge.storageSet({ floatingDockEnabled: false });
    },
    onTopPctChange: (pct) => {
      view.topPct = pct;
      void bridge.storageSet({ floatingDockTopPct: pct });
    }
  };

  return {
    handlers,
    sync,

    /** 读取初始状态并挂载胶囊；仅在页面匹配到工具时生效 */
    async mount() {
      if (!binding.matched) return;
      const seed = await bridge.storageGet([
        'floatingDockEnabled',
        'floatingDockTopPct',
        'quotas',
        'draftPrompt',
        'storyboardItems',
        'storyboardByProject',
        'currentProject'
      ]);
      if (lifecycle.isDead()) return;
      view.enabled = seed.floatingDockEnabled !== false;
      view.topPct = typeof seed.floatingDockTopPct === 'number' ? seed.floatingDockTopPct : 58;
      view.quotas = (seed.quotas as Partial<Record<ToolId, QuotaState>> | undefined) ?? {};
      view.draftPrompt = typeof seed.draftPrompt === 'string' ? seed.draftPrompt : '';
      view.currentProject = resolveProjectKey(seed.currentProject);
      const byProject = seed.storyboardByProject as StoryboardMap | undefined;
      view.storyboardItems = Array.isArray(byProject?.[view.currentProject])
        ? byProject[view.currentProject]
        : Array.isArray(seed.storyboardItems)
          ? (seed.storyboardItems as StoryboardItem[])
          : [];
      dock = new FloatingQuickDock(handlers, snapshot(binding.matched.id));
    },

    applyStorageChanges(changes: Record<string, chrome.storage.StorageChange>) {
      if (changes.quotas?.newValue) {
        view.quotas = changes.quotas.newValue as Partial<Record<ToolId, QuotaState>>;
      }
      if (typeof changes.draftPrompt?.newValue === 'string') {
        view.draftPrompt = changes.draftPrompt.newValue;
      }
      if (typeof changes.currentProject?.newValue === 'string') {
        view.currentProject = resolveProjectKey(changes.currentProject.newValue);
      }
      const byProject = changes.storyboardByProject?.newValue as StoryboardMap | undefined;
      if (Array.isArray(changes.storyboardItems?.newValue)) {
        view.storyboardItems = changes.storyboardItems.newValue as StoryboardItem[];
      } else if (Array.isArray(byProject?.[view.currentProject])) {
        view.storyboardItems = byProject[view.currentProject];
      }
      if (typeof changes.floatingDockEnabled?.newValue === 'boolean') {
        view.enabled = changes.floatingDockEnabled.newValue;
      }
      if (typeof changes.floatingDockTopPct?.newValue === 'number') {
        view.topPct = changes.floatingDockTopPct.newValue;
      }
      sync();
    },

    destroy() {
      dock?.destroy();
      dock = null;
    }
  };
}
