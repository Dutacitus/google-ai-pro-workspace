import { ToolId } from './types';

/** 按工作台项目记住的创作页：`{ [project]: { [toolId]: url } }` */
export type ToolPagesByProject = Record<string, Partial<Record<ToolId, string>>>;

export const TOOL_PAGES_KEY = 'toolPagesByProject';

const FLOW_HOSTS = new Set(['flow.google.com', 'flow.google']);
const NOTEBOOK_HOSTS = new Set(['notebook.google.com', 'notebooklm.google.com']);

function parseHttps(raw: string | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

const isFlowUrl = (url: URL) =>
  FLOW_HOSTS.has(url.hostname) ||
  (url.hostname === 'labs.google' && url.pathname.includes('/tools/flow'));

/** 只有首页需要“先打开项目”的工具，返回其具体项目 / 笔记本页的规范地址 */
export function toolWorkspaceUrl(toolId: ToolId, raw: string | undefined): string | null {
  const url = parseHttps(raw);
  if (!url) return null;
  let match: RegExpExecArray | null = null;
  if (toolId === 'flow' && isFlowUrl(url)) {
    match = /^.*?\/project\/[A-Za-z0-9_-]+/.exec(url.pathname);
  } else if (toolId === 'notebooklm' && NOTEBOOK_HOSTS.has(url.hostname)) {
    match = /^.*?\/notebook\/[A-Za-z0-9_-]+/.exec(url.pathname);
  }
  if (!match) return null;
  const account = url.searchParams.get('authuser');
  return `${url.origin}${match[0]}${account ? `?authuser=${encodeURIComponent(account)}` : ''}`;
}

/** Flow / Gemini Notebook 的项目列表首页：没有可填写的提示词框 */
export function isToolHomeUrl(toolId: ToolId, raw: string | undefined): boolean {
  const url = parseHttps(raw);
  if (!url) return false;
  const isRoot = /^\/(?:u\/\d+\/?)?$/.test(url.pathname);
  if (toolId === 'flow') {
    return isFlowUrl(url) && (isRoot || /\/tools\/flow\/?$/.test(url.pathname));
  }
  return toolId === 'notebooklm' && NOTEBOOK_HOSTS.has(url.hostname) && isRoot;
}
