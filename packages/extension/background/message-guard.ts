import { ExtensionMessage, QuotaState } from '@workspace/shared';

/** 内容脚本运行在网页进程中（含用户授权的第三方站点），仅开放这几类低风险消息 */
export const CONTENT_SCRIPT_MESSAGE_TYPES: ReadonlySet<ExtensionMessage['type']> = new Set([
  'UPDATE_QUOTA',
  'INCREMENT_USAGE',
  'CONSUME_QUOTA',
  'SWITCH_TOOL',
  'OPEN_ALL_TOOLS'
]);

export interface ExtensionIdentity {
  id: string;
  /** chrome-extension://<id>/ */
  baseUrl: string;
}

export function isExtensionPageSender(
  sender: chrome.runtime.MessageSender,
  identity: ExtensionIdentity
): boolean {
  if (sender.id !== identity.id) return false;
  if (sender.url) return sender.url.startsWith(identity.baseUrl);
  return !sender.tab;
}

export function isMessageAllowed(
  type: ExtensionMessage['type'],
  sender: chrome.runtime.MessageSender,
  identity: ExtensionIdentity
): boolean {
  if (sender.id !== identity.id) return false;
  return isExtensionPageSender(sender, identity) || CONTENT_SCRIPT_MESSAGE_TYPES.has(type);
}

/** 校验内容脚本上报的额度状态，丢弃畸形结构 */
export function sanitizeQuotaState(raw: unknown, now = Date.now()): QuotaState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const state = raw as Partial<QuotaState>;
  if (typeof state.text !== 'string') return null;
  if (state.status !== 'ok' && state.status !== 'unknown' && state.status !== 'error') return null;
  return {
    text: state.text.slice(0, 200),
    status: state.status,
    updatedAt: Number.isFinite(state.updatedAt) ? (state.updatedAt as number) : now,
    ...(Number.isFinite(state.numericValue)
      ? { numericValue: state.numericValue as number }
      : {})
  };
}
