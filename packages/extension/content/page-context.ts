import {
  applyCustomTools,
  CustomToolsState,
  matchToolByUrl,
  mergeToolConfigs,
  RemoteRulesConfig,
  sanitizePathSegment,
  ToolConfig
} from '@workspace/shared';
import { extractVisibleText } from '../adapters/base';
import { findBestPromptInput, GENERIC_INPUT_SELECTOR } from '../adapters/dom-input';

const GENERIC_RESPONSE_SELECTORS = [
  'model-response .markdown',
  'message-content .markdown',
  'model-response',
  'message-content',
  '[role="article"]',
  'article'
];

export function waitForPromptInput(
  selector: string,
  timeoutMs = 8000
): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    const immediate = findBestPromptInput(selector);
    if (immediate) return resolve(immediate);

    let settled = false;
    let observer: MutationObserver | undefined;

    const tryFind = () => {
      const found = findBestPromptInput(selector);
      if (found) finish(found);
    };

    // Shadow DOM 内部变化不会被 documentElement 的 MutationObserver 捕获，辅以轻量轮询
    const pollTimer = setInterval(tryFind, 250);
    const timeoutTimer = setTimeout(() => finish(null), timeoutMs);

    function finish(found: HTMLElement | null) {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      clearInterval(pollTimer);
      observer?.disconnect();
      resolve(found);
    }

    if (document.documentElement) {
      observer = new MutationObserver(tryFind);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden', 'disabled', 'aria-hidden']
      });
    }
  });
}

/** 按工具专属选择器、再按通用选择器，取页面上最后一条非空回复 */
export function extractLatestResponseText(config: ToolConfig): string | null {
  const selectors = new Set([...(config.responseSelectors ?? []), ...GENERIC_RESPONSE_SELECTORS]);

  for (const selector of selectors) {
    let nodes: NodeListOf<HTMLElement>;
    try {
      nodes = document.querySelectorAll<HTMLElement>(selector);
    } catch {
      continue;
    }

    for (let i = nodes.length - 1; i >= 0; i--) {
      const el = nodes[i];
      const text = (el.innerText || extractVisibleText(el)).trim();
      if (text) return text;
    }
  }
  return null;
}

export function getFallbackConfig(): ToolConfig {
  return {
    id: 'fallback',
    name: document.title || window.location.hostname,
    urlPrefixes: [window.location.origin],
    defaultUrl: window.location.href,
    promptInputSelector: GENERIC_INPUT_SELECTOR,
    quotaRule: { fallbackText: '在线' }
  };
}

export async function loadToolsAndMatch(): Promise<{
  tools: ToolConfig[];
  matched: ToolConfig | undefined;
}> {
  try {
    const { remoteRules, customToolsState } = await chrome.storage.local.get([
      'remoteRules',
      'customToolsState'
    ]);
    const tools = applyCustomTools(
      mergeToolConfigs(remoteRules as RemoteRulesConfig | undefined),
      customToolsState as CustomToolsState | undefined
    );
    return { tools, matched: matchToolByUrl(tools, window.location.href) };
  } catch {
    return { tools: [], matched: undefined };
  }
}

export function resolveProjectKey(raw: unknown): string {
  if (typeof raw !== 'string') return '默认项目';
  return sanitizePathSegment(raw) || '默认项目';
}
