import { GENERIC_INPUT_SELECTOR, SUBMIT_BUTTON_SELECTOR } from '../adapters/dom-input';
import type { ContentLifecycle, ExtensionBridge } from './extension-bridge';
import type { ToolBinding } from './tool-binding';

const USAGE_DEBOUNCE_MS = 1500;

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
    if (isPromptInput) scheduleIncrement();
  };

  const onClick = (e: MouseEvent) => {
    if (!binding.matched) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(SUBMIT_BUTTON_SELECTOR)) scheduleIncrement();
  };

  return {
    scheduleIncrement,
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
