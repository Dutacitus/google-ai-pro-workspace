import { GENERIC_INPUT_SELECTOR, SUBMIT_BUTTON_SELECTOR } from '../adapters/dom-input';
import type { ContentLifecycle, ExtensionBridge } from './extension-bridge';
import type { ToolBinding } from './tool-binding';

const USAGE_DEBOUNCE_MS = 1500;
/** 比「发送/创建」类按钮更严格：只认真正开始生成的按钮，避免误扣额度 */
const GENERATE_LABEL_RE = /开始生成|start generat|^(?:arrow_forward\s*)?(?:生成|创建|generate|create)$/i;

/** 被动统计工具发送/生成次数（防抖，不拦截用户操作） */
export function createUsageTracker(
  lifecycle: ContentLifecycle,
  bridge: ExtensionBridge,
  binding: ToolBinding
) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const scheduleIncrement = () => {
    if (lifecycle.isDead() || !binding.matched) return;
    if (timer) clearTimeout(timer);
    const toolId = binding.matched.id;
    timer = setTimeout(() => {
      bridge.send({ type: 'INCREMENT_USAGE', payload: { toolId } });
    }, USAGE_DEBOUNCE_MS);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const matched = binding.matched;
    if (
      !matched ||
      e.key !== 'Enter' ||
      e.shiftKey ||
      e.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    ) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const inputSelector = matched.promptInputSelector || GENERIC_INPUT_SELECTOR;
    let isPromptInput: boolean;
    try {
      isPromptInput = Boolean(target.closest(inputSelector));
    } catch {
      isPromptInput = Boolean(target.closest(GENERIC_INPUT_SELECTOR));
    }
    if (!isPromptInput) return;
    scheduleIncrement();
    const typed = (target as HTMLTextAreaElement).value ?? target.textContent ?? '';
    if (typed.trim()) binding.noteGeneration();
  };

  const onClick = (e: MouseEvent) => {
    if (!binding.matched) return;
    const target = e.target as HTMLElement | null;
    const button = target?.closest<HTMLButtonElement>(SUBMIT_BUTTON_SELECTOR);
    if (!button) return;
    scheduleIncrement();
    const labels = [button.getAttribute('aria-label'), button.textContent];
    if (!button.disabled && labels.some((l) => GENERATE_LABEL_RE.test(l?.trim() ?? ''))) {
      binding.noteGeneration();
    }
  };

  return {
    scheduleIncrement,
    /** 扩展代为提交成功 */
    noteSubmitted() {
      scheduleIncrement();
      binding.noteGeneration();
    },
    attach() {
      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('click', onClick, true);
    },
    dispose() {
      if (timer) clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('click', onClick, true);
    }
  };
}
