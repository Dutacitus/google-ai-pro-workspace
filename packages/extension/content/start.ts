import {
  acquireContentScriptSlot,
  ContentScriptGuardHandle,
  releaseContentScriptSlot
} from '../adapters/content-guard';
import { watchSpaLocation } from '../adapters/spa-location-watcher';
import { createDockController } from './dock-controller';
import { ContentLifecycle, createExtensionBridge } from './extension-bridge';
import { createContentMessageListener } from './runtime-messages';
import { createToolBinding } from './tool-binding';
import { createUsageTracker } from './usage-tracker';

const GUARD_KEY = '__gawContentScriptInitialized__';

function getRuntimeId(): string {
  try {
    return chrome.runtime?.id || '';
  } catch {
    return '';
  }
}

/** 内容脚本主流程；返回清理函数（未启动时返回 undefined） */
export async function startContentScript(): Promise<(() => void) | undefined> {
  if (window.location.hostname === 'accounts.google.com') return;

  const initialRuntimeId = getRuntimeId();
  if (!initialRuntimeId) return;

  const g = globalThis as Record<string, unknown>;
  let tornDown = false;
  const disposers: (() => void)[] = [];

  const teardown = () => {
    if (tornDown) return;
    tornDown = true;
    for (const dispose of disposers.splice(0)) dispose();
    releaseContentScriptSlot(g, GUARD_KEY, guardHandle);
  };
  const guardHandle: ContentScriptGuardHandle = {
    token: Symbol('gaw-content-script'),
    runtimeId: initialRuntimeId,
    isContextValid: () => !tornDown && Boolean(getRuntimeId()),
    teardown
  };
  if (!acquireContentScriptSlot(g, GUARD_KEY, guardHandle).acquired) return;

  const lifecycle: ContentLifecycle = {
    isDead: () => tornDown || !getRuntimeId(),
    teardown
  };
  const bridge = createExtensionBridge(lifecycle);
  const binding = createToolBinding(lifecycle, bridge);
  const dock = createDockController(lifecycle, bridge, binding);
  const usage = createUsageTracker(lifecycle, bridge, binding);
  disposers.push(binding.dispose, usage.dispose, dock.destroy);

  await binding.load();
  if (lifecycle.isDead()) {
    teardown();
    return;
  }
  binding.startQuotaTracking();
  await dock.mount();
  // 挂载期间可能被新实例接管，此时不能再注册任何监听
  if (tornDown) return;

  const rebind = async (forceQuota: boolean) => {
    await binding.rebind(forceQuota);
    dock.sync();
  };

  // 远程规则、自定义工具或工作台状态变更时热更新适配器与悬浮胶囊
  const onStorageChange = async (changes: Record<string, chrome.storage.StorageChange>) => {
    if (!bridge.ensureAlive()) return;
    if (changes.remoteRules || changes.customToolsState) await rebind(true);
    dock.applyStorageChanges(changes);
  };
  const onRuntimeMessage = createContentMessageListener({
    lifecycle,
    bridge,
    binding,
    rebind: () => rebind(false),
    onSubmitted: usage.scheduleIncrement
  });

  chrome.storage.onChanged.addListener(onStorageChange);
  chrome.runtime.onMessage.addListener(onRuntimeMessage);
  usage.attach();

  let lastHref = window.location.href;
  const spaWatcher = watchSpaLocation(
    () => {
      if (tornDown || window.location.href === lastHref) return;
      lastHref = window.location.href;
      binding.resetReportKey();
      void rebind(true);
    },
    undefined,
    {
      fallbackPollMs: 2500,
      isAlive: () => !lifecycle.isDead(),
      onDead: teardown
    }
  );
  window.addEventListener('pagehide', teardown);

  disposers.push(() => {
    spaWatcher.cleanup();
    window.removeEventListener('pagehide', teardown);
    try {
      chrome.storage.onChanged.removeListener(onStorageChange);
      chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    } catch {
      // 扩展上下文已销毁时忽略移除异常
    }
  });
  return teardown;
}
