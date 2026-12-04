import {
  isSafeRegexPattern,
  MAX_REGEX_INPUT_LENGTH,
  parseNumericBalance,
  QuotaState,
  ToolConfig
} from '@workspace/shared';
import { querySelectorAllDeep } from './dom-input';

const DEFAULT_FALLBACK_CONTAINERS = [
  'header',
  'nav',
  '[role="banner"]',
  '[role="toolbar"]',
  '[role="dialog"]',
  'aside'
];
const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

/** 提取可见文本，跳过 script/style/noscript/template 且不触发 Layout Reflow */
export function extractVisibleText(root: Element): string {
  const parts: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      const value = node.nodeValue?.trim();
      if (value) parts.push(value);
      return;
    }
    if (node.nodeType === 1) {
      const el = node as Element;
      if (IGNORED_TAGS.has(el.tagName.toUpperCase())) return;
      for (let i = 0; i < el.childNodes.length; i++) {
        walk(el.childNodes[i]);
      }
    }
  };

  walk(root);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** 联合提取可见文本与 aria-label / title，提升图标化余额按钮识别率 */
export function extractQuotaCandidateText(node: Element): string {
  const visible = extractVisibleText(node);
  const aria = node.getAttribute('aria-label')?.trim() ?? '';
  const title = node.getAttribute('title')?.trim() ?? '';

  const parts: string[] = [];
  for (const part of [visible, aria, title]) {
    if (part && !parts.includes(part)) {
      parts.push(part);
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export class BaseToolAdapter {
  constructor(public readonly config: ToolConfig) {}

  hasActiveQuotaRule(): boolean {
    const { selectors, regex } = this.config.quotaRule;
    return Boolean(selectors?.length || regex);
  }

  scrapeQuota(doc: Document = document): QuotaState {
    const { selectors, fallbackContainerSelectors, regex, format, fallbackText } =
      this.config.quotaRule;

    let regexObj: RegExp | null = null;
    if (regex) {
      if (!isSafeRegexPattern(regex)) {
        return { text: fallbackText, updatedAt: Date.now(), status: 'error' };
      }
      regexObj = new RegExp(regex, 'i');
    }

    // 1. 优先遍历精准选择器（穿透 Shadow DOM、零重排开销且跳过脚本样式节点）
    if (selectors?.length) {
      for (const selector of selectors) {
        const nodes = querySelectorAllDeep(selector, doc);
        for (const node of nodes) {
          const visible = extractVisibleText(node);
          const candidateText = extractQuotaCandidateText(node);
          if (!candidateText) continue;

          if (!regexObj) {
            const plain = visible || candidateText;
            return {
              text: plain,
              updatedAt: Date.now(),
              status: 'ok',
              numericValue: parseNumericBalance(plain)
            };
          }

          const match = candidateText.slice(0, MAX_REGEX_INPUT_LENGTH).match(regexObj);
          if (match) {
            const captured = match[1] ?? match[2] ?? match[0];
            const formatted = format ? format.replace('$1', captured) : match[0];
            return {
              text: formatted,
              updatedAt: Date.now(),
              status: 'ok',
              numericValue: parseNumericBalance(captured)
            };
          }
        }
      }
    }

    // 2. 受限兜底：仅扫描顶栏/导航/弹层容器，避免误抓正文聊天内容
    if (regexObj) {
      const containers = fallbackContainerSelectors?.length
        ? fallbackContainerSelectors
        : DEFAULT_FALLBACK_CONTAINERS;
      for (const containerSelector of containers) {
        const nodes = querySelectorAllDeep(containerSelector, doc);
        for (const container of nodes) {
          const rawText = extractQuotaCandidateText(container);
          if (!rawText) continue;
          const match = rawText.slice(0, MAX_REGEX_INPUT_LENGTH).match(regexObj);
          if (match) {
            const captured = match[1] ?? match[2] ?? match[0];
            const formatted = format ? format.replace('$1', captured) : match[0];
            return {
              text: formatted,
              updatedAt: Date.now(),
              status: 'ok',
              numericValue: parseNumericBalance(captured)
            };
          }
        }
      }
    }

    return { text: fallbackText, updatedAt: Date.now(), status: 'unknown' };
  }
}
