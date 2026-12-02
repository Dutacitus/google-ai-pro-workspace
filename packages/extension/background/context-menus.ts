import {
  ActionResult,
  buildDefaultArchiveFilename,
  inferQueueTargetTool,
  NativeActionResult,
  splitStoryboardPrompts,
  StoryboardItem,
  ToolConfig,
  ToolId
} from '@workspace/shared';
import { NATIVE_HOST_NAME } from './native-bridge';

const CONTEXT_MENU_ROOT_ID = 'gaw-root';
const CONTEXT_MENU_TO_DRAFT = 'gaw-to-draft';
const CONTEXT_MENU_TO_STORYBOARD = 'gaw-to-storyboard';
const CONTEXT_MENU_ARCHIVE_NOW = 'gaw-archive-now';
const CONTEXT_MENU_SEP_1 = 'gaw-sep-1';
const CONTEXT_MENU_SEND_PREFIX = 'gaw-send:';

let contextMenuQueue: Promise<void> = Promise.resolve();

export function setupContextMenu(
  getTools: (includeDisabled?: boolean) => Promise<ToolConfig[]>
): Promise<void> {
  const next = contextMenuQueue.then(
    async () => {
      await new Promise<void>((resolve) => {
        chrome.contextMenus.removeAll(() => {
          void chrome.runtime.lastError;
          resolve();
        });
      });

      const createItem = (opts: chrome.contextMenus.CreateProperties) => {
        chrome.contextMenus.create(opts, () => {
          void chrome.runtime.lastError;
        });
      };

      createItem({
        id: CONTEXT_MENU_ROOT_ID,
        title: 'Google AI 工作台',
        contexts: ['selection']
      });
      createItem({
        id: CONTEXT_MENU_TO_DRAFT,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: '📥 放入中转站',
        contexts: ['selection']
      });
      createItem({
        id: CONTEXT_MENU_TO_STORYBOARD,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: '🎬 拆分为分镜队列',
        contexts: ['selection']
      });
      createItem({
        id: CONTEXT_MENU_ARCHIVE_NOW,
        parentId: CONTEXT_MENU_ROOT_ID,
        title: '💾 归档到当前项目',
        contexts: ['selection']
      });
      createItem({
        id: CONTEXT_MENU_SEP_1,
        parentId: CONTEXT_MENU_ROOT_ID,
        type: 'separator',
        contexts: ['selection']
      });

      const tools = await getTools(false);
      for (const tool of tools) {
        if (tool.supportsPromptDispatch === false) continue;
        createItem({
          id: `${CONTEXT_MENU_SEND_PREFIX}${tool.id}`,
          parentId: CONTEXT_MENU_ROOT_ID,
          title: `↗ 直接发给 ${tool.name}`,
          contexts: ['selection']
        });
      }
    },
    () => {}
  );
  contextMenuQueue = next.catch(() => {});
  return next;
}

export function registerContextMenuClickHandler(
  dispatchPrompt: (toolId: ToolId, text: string, autoSubmit?: boolean) => Promise<ActionResult>,
  flashActionBadge: (text: string, color: string) => void
): void {
  chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    const selected = info.selectionText?.trim();
    if (!selected) return;
    const menuId = String(info.menuItemId);

    if (menuId === CONTEXT_MENU_TO_DRAFT) {
      await chrome.storage.local.set({
        draftPrompt: selected,
        draftUpdatedAt: Date.now(),
        pendingSidepanelTab: 'workspace'
      });
      if (tab?.windowId !== undefined) {
        chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      }
      flashActionBadge('✓', '#4285f4');
      return;
    }

    if (menuId === CONTEXT_MENU_TO_STORYBOARD) {
      const parts = splitStoryboardPrompts(selected);
      const chunks = parts.length > 0 ? parts : [selected];
      const items: StoryboardItem[] = chunks.map((text, idx) => ({
        id: `sb-${Date.now()}-${idx}`,
        text,
        done: false
      }));
      const inferredTarget = inferQueueTargetTool(chunks);
      const { currentProject, storyboardByProject, queueTargetByProject } =
        await chrome.storage.local.get([
          'currentProject',
          'storyboardByProject',
          'queueTargetByProject'
        ]);
      const proj =
        typeof currentProject === 'string' && currentProject.trim()
          ? currentProject.trim()
          : '默认项目';
      const prevMap =
        (storyboardByProject as Record<string, StoryboardItem[]> | undefined) ?? {};
      const prevTargetMap =
        (queueTargetByProject as Record<string, 'flow' | 'flowmusic'> | undefined) ?? {};
      await chrome.storage.local.set({
        draftPrompt: selected,
        draftUpdatedAt: Date.now(),
        storyboardItems: items,
        storyboardByProject: { ...prevMap, [proj]: items },
        queueTargetTool: inferredTarget,
        queueTargetByProject: { ...prevTargetMap, [proj]: inferredTarget },
        pendingSidepanelTab: 'storyboard'
      });
      if (tab?.windowId !== undefined) {
        chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      }
      flashActionBadge(`${items.length}`, '#4285f4');
      return;
    }

    if (menuId === CONTEXT_MENU_ARCHIVE_NOW) {
      const { currentProject } = await chrome.storage.local.get('currentProject');
      const projectName =
        typeof currentProject === 'string' && currentProject.trim()
          ? currentProject.trim()
          : '默认项目';
      const filename = buildDefaultArchiveFilename(selected, null);
      chrome.runtime.sendNativeMessage(
        NATIVE_HOST_NAME,
        {
          action: 'ARCHIVE_TEXT',
          payload: { project: projectName, filename, content: selected }
        },
        (resp: NativeActionResult | undefined) => {
          const ok = !chrome.runtime.lastError && Boolean(resp?.ok);
          const msg = chrome.runtime.lastError
            ? `归档失败：${chrome.runtime.lastError.message}`
            : resp?.message || (ok ? `已归档至「${projectName}」` : '归档失败');
          flashActionBadge(ok ? '✓' : '!', ok ? '#34a853' : '#ea4335');
          chrome.storage.local.set({
            lastBackgroundToast: { message: msg, isError: !ok, at: Date.now() },
            ...(ok ? { archivesUpdatedAt: Date.now() } : {})
          });
        }
      );
      return;
    }

    if (menuId.startsWith(CONTEXT_MENU_SEND_PREFIX)) {
      const targetToolId = menuId.slice(CONTEXT_MENU_SEND_PREFIX.length) as ToolId;
      const res = await dispatchPrompt(targetToolId, selected, false);
      flashActionBadge(res.ok ? '✓' : '!', res.ok ? '#34a853' : '#ea4335');
      if (!res.ok) {
        await chrome.storage.local.set({
          draftPrompt: selected,
          draftUpdatedAt: Date.now(),
          lastBackgroundToast: { message: res.message, isError: true, at: Date.now() }
        });
      }
    }
  });
}
