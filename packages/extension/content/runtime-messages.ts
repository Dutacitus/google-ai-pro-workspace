import { ActionResult, ExtensionMessage } from '@workspace/shared';
import {
  diagnoseMissingPromptInput,
  fillPromptInput,
  GENERIC_INPUT_SELECTOR,
  inspectPageCompatibility,
  inspectPageHealth,
  submitPromptInput
} from '../adapters/dom-input';
import type { ContentLifecycle, ExtensionBridge } from './extension-bridge';
import { extractLatestResponseText, waitForPromptInput } from './page-context';
import type { ToolBinding } from './tool-binding';

interface ContentMessageDeps {
  lifecycle: ContentLifecycle;
  bridge: ExtensionBridge;
  binding: ToolBinding;
  rebind: () => Promise<void>;
  onSubmitted: () => void;
}

type Respond = (resp: ActionResult & { data?: unknown }) => void;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 响应后台指令：额度采集、内容提取、页面诊断与 Prompt 填充 */
export function createContentMessageListener({
  lifecycle,
  bridge,
  binding,
  rebind,
  onSubmitted
}: ContentMessageDeps) {
  const ensureMatched = async () => {
    if (!binding.matched) await rebind();
  };

  const scrapeQuotaNow = async (sendResponse: Respond) => {
    await ensureMatched();
    const state = binding.reportQuotaIfChanged(true);
    if (!state) {
      sendResponse({ ok: false, message: '当前页面未匹配工具规则' });
      return;
    }
    if (state.status !== 'ok' && binding.adapter?.hasActiveQuotaRule()) {
      sendResponse({
        ok: false,
        message: `${binding.effectiveConfig().name} 页面当前没有显示额度，打开账号菜单后会自动同步`
      });
      return;
    }
    sendResponse({ ok: true, message: state.text });
  };

  const inspectCompatibility = async (sendResponse: Respond) => {
    await ensureMatched();
    const manifest = chrome.runtime.getManifest();
    const cfg = binding.effectiveConfig();
    const report = inspectPageCompatibility({
      url: window.location.href,
      title: document.title || window.location.hostname,
      selector: cfg.promptInputSelector || GENERIC_INPUT_SELECTOR,
      extensionVersion: manifest.version_name || manifest.version || '未知',
      matchedToolId: binding.matched?.id ?? null,
      matchedToolName: binding.matched?.name ?? null,
      quotaSummary: binding.adapter?.scrapeQuota().text ?? null
    });
    sendResponse({ ok: true, message: report.diagnosis, data: report });
  };

  const inspectHealth = async (sendResponse: Respond) => {
    await ensureMatched();
    const cfg = binding.effectiveConfig();
    const health = inspectPageHealth({
      url: window.location.href,
      selector: cfg.promptInputSelector || GENERIC_INPUT_SELECTOR,
      matchedToolId: binding.matched?.id ?? null
    });
    sendResponse({
      ok: true,
      message: health.alert ? health.alert.text : health.submitReady ? '页面可派发' : '页面未就绪',
      data: health
    });
  };

  const fillPrompt = async (
    payload: Extract<ExtensionMessage, { type: 'FILL_PROMPT' }>['payload'],
    sendResponse: Respond
  ) => {
    const config = binding.effectiveConfig();
    const selector = config.promptInputSelector || GENERIC_INPUT_SELECTOR;
    const waitMs = Math.min(15000, Math.max(3000, payload.waitTimeoutMs ?? 8000));
    const inputEl = await waitForPromptInput(selector, waitMs);
    if (lifecycle.isDead()) return;
    if (!inputEl) {
      sendResponse({
        ok: false,
        message: diagnoseMissingPromptInput(window.location.href, selector)
      });
      return;
    }
    fillPromptInput(inputEl, payload.text);
    if (!payload.autoSubmit) {
      sendResponse({ ok: true, message: `已填充到 ${config.name}` });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (lifecycle.isDead()) return;
    const submitted = submitPromptInput(inputEl);
    if (submitted) onSubmitted();
    sendResponse({
      ok: true,
      message: submitted
        ? `已填充并提交至 ${config.name}`
        : `已填充到 ${config.name}（未找到可用发送按钮，请手动点击发送）`
    });
  };

  const replyAsync = (task: Promise<void>, sendResponse: Respond) => {
    task.catch((err) => sendResponse({ ok: false, message: `页面操作失败：${errorMessage(err)}` }));
    return true;
  };

  return (
    msg: ExtensionMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (resp?: unknown) => void
  ): boolean => {
    if (!bridge.ensureAlive()) return false;

    switch (msg.type) {
      case 'SCRAPE_QUOTA_NOW':
        return replyAsync(scrapeQuotaNow(sendResponse), sendResponse);
      case 'INSPECT_PAGE_COMPAT':
        return replyAsync(inspectCompatibility(sendResponse), sendResponse);
      case 'INSPECT_PAGE_HEALTH':
        return replyAsync(inspectHealth(sendResponse), sendResponse);
      case 'FILL_PROMPT':
        return replyAsync(fillPrompt(msg.payload, sendResponse), sendResponse);
      case 'EXTRACT_LATEST_RESPONSE': {
        const config = binding.effectiveConfig();
        const text = extractLatestResponseText(config);
        sendResponse(
          text
            ? { ok: true, message: text }
            : { ok: false, message: `未在 ${config.name} 中找到可提取的回复` }
        );
        return false;
      }
      case 'EXTRACT_SELECTION': {
        const text = window.getSelection()?.toString().trim() || '';
        sendResponse(
          text ? { ok: true, message: text } : { ok: false, message: '当前页面未选中任何文本' }
        );
        return false;
      }
      default:
        return false;
    }
  };
}
