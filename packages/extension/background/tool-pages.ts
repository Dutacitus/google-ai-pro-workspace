import { TOOL_PAGES_KEY, ToolId, ToolPagesByProject, toolWorkspaceUrl } from '@workspace/shared';

async function readState(): Promise<{ project: string; pages: ToolPagesByProject }> {
  const res = await chrome.storage.local.get(['currentProject', TOOL_PAGES_KEY]);
  const raw = typeof res?.currentProject === 'string' ? res.currentProject.trim() : '';
  return {
    project: raw || '默认项目',
    pages: (res?.[TOOL_PAGES_KEY] as ToolPagesByProject | undefined) ?? {}
  };
}

/** 当前工作台项目上次用过的 Flow 项目页 / 笔记本页 */
export async function recallToolPage(toolId: ToolId): Promise<string | undefined> {
  const { project, pages } = await readState();
  return toolWorkspaceUrl(toolId, pages[project]?.[toolId]) ?? undefined;
}

export async function rememberToolPage(toolId: ToolId, url: string | undefined): Promise<void> {
  const page = toolWorkspaceUrl(toolId, url);
  if (!page) return;
  const { project, pages } = await readState();
  if (pages[project]?.[toolId] === page) return;
  await chrome.storage.local.set({
    [TOOL_PAGES_KEY]: { ...pages, [project]: { ...pages[project], [toolId]: page } }
  });
}

export async function forgetToolPage(toolId: ToolId): Promise<void> {
  const { project, pages } = await readState();
  if (!pages[project]?.[toolId]) return;
  const rest = { ...pages[project] };
  delete rest[toolId];
  await chrome.storage.local.set({ [TOOL_PAGES_KEY]: { ...pages, [project]: rest } });
}
