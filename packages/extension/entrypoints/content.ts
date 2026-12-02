import {
  ActionResult,
  applyCustomTools,
  CustomToolsState,
  ExtensionMessage,
  matchToolByUrl,
  mergeToolConfigs,
  QuotaState,
  RemoteRulesConfig,
  sanitizePathSegment,
  splitStoryboardPrompts,
  StoryboardItem,
  ToolConfig,
  ToolId
} from '@workspace/shared';
import { BaseToolAdapter, extractVisibleText } from '../adapters/base';
import {
  acquireContentScriptSlot,
  ContentScriptGuardHandle,
  releaseContentScriptSlot
} from '../adapters/content-guard';
import {
  diagnoseMissingPromptInput,
  fillPromptInput,
  findBestPromptInput,
  GENERIC_INPUT_SELECTOR,
  inspectPageCompatibility,
  SUBMIT_BUTTON_SELECTOR,
  submitPromptInput
} from '../adapters/dom-input';
import { FloatingQuickDock } from '../adapters/floating-dock';

const GENERIC_RESPONSE_SELECTORS = [
  'model-response .markdown',
  'message-content .markdown',
  'model-response',
  'message-content',
  '[role="article"]',
  'article'
];

const GUARD_KEY = '__gawContentScriptInitialized__';

function waitForPromptInput(selector: string, timeoutMs = 8000): Promise<HTMLElement | null> {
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

function extractLatestResponseText(config: ToolConfig): string | null {
  const selectors = [
    ...(config.responseSelectors ?? []),
    ...GENERIC_RESPONSE_SELECTORS
  ];
  const seen = new Set<string>();

  for (const selector of selectors) {
    if (seen.has(selector)) continue;
    seen.add(selector);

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

export default defineContentScript({
  matches: [
    'https://gemini.google.com/*',
    'https://notebook.google.com/*',
    'https://notebooklm.google.com/*',
    'https://flow.google.com/*',
    'https://flow.google/*',
    'https://www.flowmusic.app/*',
    'https://flowmusic.app/*',
    'https://flowmusic.google/*',
    'https://flowmusic.google.com/*',
    'https://labs.google/*',
    'https://colab.research.google.com/*',
    'https://aistudio.google.com/*',
    'https://makersuite.google.com/*',
    'https://whisk.google/*'
  ],
  runAt: 'document_idle',
  async main() {
    if (window.location.hostname === 'accounts.google.com') return;

    const g = globalThis as Record<string, unknown>;
    let tornDown = false;
    let teardown = () => {
      tornDown = true;
    };

    const getRuntimeId = () => {
      try {
        return chrome.runtime?.id || '';
      } catch {
        return '';
      }
    };
    const isContextValid = () => Boolean(getRuntimeId());

    const initialRuntimeId = getRuntimeId();
    if (!initialRuntimeId) {
      return;
    }

    const guardHandle: ContentScriptGuardHandle = {
      token: Symbol('gaw-content-script'),
      runtimeId: initialRuntimeId,
      isContextValid: () => !tornDown && isContextValid(),
      teardown: () => teardown()
    };
    teardown = () => {
      tornDown = true;
      releaseContentScriptSlot(g, GUARD_KEY, guardHandle);
    };

    const slot = acquireContentScriptSlot(g, GUARD_KEY, guardHandle);
    if (!slot.acquired) return;

    const loadToolsAndMatch = async (): Promise<{
      tools: ToolConfig[];
      matched: ToolConfig | undefined;
    }> => {
      try {
        const { remoteRules, customToolsState } = await chrome.storage.local.get([
          'remoteRules',
          'customToolsState'
        ]);
        const tools = applyCustomTools(
          mergeToolConfigs(remoteRules as RemoteRulesConfig | undefined),
          customToolsState as CustomToolsState | undefined
        );
        return {
          tools,
          matched: matchToolByUrl(tools, window.location.href)
        };
      } catch {
        return { tools: [], matched: undefined };
      }
    };

    const getFallbackConfig = (): ToolConfig => ({
      id: 'fallback',
      name: document.title || window.location.hostname,
      urlPrefixes: [window.location.origin],
      defaultUrl: window.location.href,
      promptInputSelector: GENERIC_INPUT_SELECTOR,
      quotaRule: { fallbackText: '在线' }
    });

    const initialLoad = await loadToolsAndMatch();
    if (tornDown || !isContextValid()) {
      teardown();
      return;
    }
    let allTools = initialLoad.tools;
    let matchedConfig = initialLoad.matched;
    let adapter = matchedConfig ? new BaseToolAdapter(matchedConfig) : null;
    let lastReportedKey = '';
    let lastHref = window.location.href;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    let usageTimer: ReturnType<typeof setTimeout> | undefined;
    const initialTimers: ReturnType<typeof setTimeout>[] = [];
    let observer: MutationObserver | undefined;
    let dock: FloatingQuickDock | null = null;
    let cachedDraftPrompt = '';
    let cachedStoryboardItems: StoryboardItem[] = [];
    let cachedCurrentProject = '默认项目';
    let cachedQuotas: Partial<Record<ToolId, QuotaState>> = {};
    let cachedDockEnabled = true;
    let cachedDockTopPct = 58;

    const safeStorageGet = async (keys: string | string[]): Promise<Record<string, unknown>> => {
      if (tornDown || !isContextValid()) {
        teardown();
        return {};
      }
      try {
        return await chrome.storage.local.get(keys);
      } catch {
        teardown();
        return {};
      }
    };

    const safeStorageSet = async (items: Record<string, unknown>): Promise<void> => {
      if (tornDown || !isContextValid()) {
        teardown();
        return;
      }
      try {
        await chrome.storage.local.set(items);
      } catch {
        teardown();
      }
    };

    const safeSendRuntimeMessage = (
      msg: ExtensionMessage,
      cb?: (res: unknown) => void
    ): void => {
      if (tornDown || !isContextValid()) {
        teardown();
        return;
      }
      try {
        if (cb) {
          chrome.runtime.sendMessage(msg, (res) => {
            if (chrome.runtime.lastError && /invalidated/i.test(chrome.runtime.lastError.message || '')) {
              teardown();
              return;
            }
            cb(res);
          });
        } else {
          chrome.runtime.sendMessage(msg, () => {
            void chrome.runtime.lastError;
          });
        }
      } catch {
        teardown();
      }
    };

    const resolveProjectKey = (raw: unknown): string => {
      if (typeof raw !== 'string') return '默认项目';
      return sanitizePathSegment(raw) || '默认项目';
    };

    const syncDockState = () => {
      if (tornDown || !dock || !matchedConfig) return;
      dock.update({
        enabled: cachedDockEnabled,
        tools: allTools,
        activeToolId: matchedConfig.id,
        quotas: cachedQuotas,
        draftPrompt: cachedDraftPrompt,
        storyboardItems: cachedStoryboardItems,
        currentProject: cachedCurrentProject,
        topPct: cachedDockTopPct
      });
    };

    const reportQuotaIfChanged = (force = false): QuotaState | null => {
      if (tornDown || !matchedConfig || !adapter) return null;
      const state = adapter.scrapeQuota();
      const key = `${state.status}:${state.text}`;
      if (force || key !== lastReportedKey) {
        lastReportedKey = key;
        safeSendRuntimeMessage({
          type: 'UPDATE_QUOTA',
          payload: { toolId: matchedConfig.id, state }
        });
      }
      return state;
    };

    const syncObserver = () => {
      observer?.disconnect();
      observer = undefined;
      if (!tornDown && adapter?.hasActiveQuotaRule() && document.body) {
        observer = new MutationObserver(() => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => reportQuotaIfChanged(), 2000);
        });
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['aria-label', 'title']
        });
      }
    };

    if (matchedConfig) {
      // 多阶段延迟上报，适配 Flow / Flow Music SPA 顶栏异步渲染
      const delays = adapter?.hasActiveQuotaRule() ? [1200, 3500, 7500] : [1200];
      let settledOk = false;
      for (const delay of delays) {
        initialTimers.push(
          setTimeout(() => {
            if (tornDown || settledOk) return;
            const st = reportQuotaIfChanged();
            if (st?.status === 'ok') settledOk = true;
          }, delay)
        );
      }
      syncObserver();

      const dockSeed = await safeStorageGet([
        'floatingDockEnabled',
        'floatingDockTopPct',
        'quotas',
        'draftPrompt',
        'storyboardItems',
        'storyboardByProject',
        'currentProject'
      ]);
      cachedDockEnabled = dockSeed.floatingDockEnabled !== false;
      cachedDockTopPct =
        typeof dockSeed.floatingDockTopPct === 'number' ? dockSeed.floatingDockTopPct : 58;
      cachedQuotas = (dockSeed.quotas as Partial<Record<ToolId, QuotaState>> | undefined) ?? {};
      cachedDraftPrompt =
        typeof dockSeed.draftPrompt === 'string' ? dockSeed.draftPrompt : '';
      cachedCurrentProject = resolveProjectKey(dockSeed.currentProject);
      const seededByProject = dockSeed.storyboardByProject as
        | Record<string, StoryboardItem[]>
        | undefined;
      cachedStoryboardItems = Array.isArray(seededByProject?.[cachedCurrentProject])
        ? seededByProject[cachedCurrentProject]
        : Array.isArray(dockSeed.storyboardItems)
        ? (dockSeed.storyboardItems as StoryboardItem[])
        : [];

      dock = new FloatingQuickDock(
        {
          onSwitchTool: (toolId) => {
            safeSendRuntimeMessage({
              type: 'SWITCH_TOOL',
              payload: { toolId }
            });
          },
          onOpenAllTools: () => {
            safeSendRuntimeMessage({ type: 'OPEN_ALL_TOOLS' } satisfies ExtensionMessage, (res) => {
              const r = res as ActionResult | undefined;
              dock?.showFeedback(r?.message || '已触发全开工具', r?.ok === false);
            });
          },
          onGrabReply: async () => {
            const cfg = matchedConfig ?? getFallbackConfig();
            const text = extractLatestResponseText(cfg);
            if (!text) {
              dock?.showFeedback(`未在 ${cfg.name} 找到可提取回复`, true);
              return;
            }
            cachedDraftPrompt = text;
            await safeStorageSet({ draftPrompt: text, draftUpdatedAt: Date.now() });
            try {
              await navigator.clipboard.writeText(text);
            } catch {
              // 忽略剪贴板权限受限
            }
            dock?.showFeedback(`已抓取 ${text.length} 字到中转站`);
          },
          onGrabAndSplit: async () => {
            const cfg = matchedConfig ?? getFallbackConfig();
            const text = extractLatestResponseText(cfg);
            if (!text) {
              dock?.showFeedback(`未在 ${cfg.name} 找到可提取回复`, true);
              return;
            }
            cachedDraftPrompt = text;
            const parts = splitStoryboardPrompts(text);
            if (parts.length >= 2) {
              const items: StoryboardItem[] = parts.map((chunk, idx) => ({
                id: `sb-${Date.now()}-${idx}`,
                text: chunk,
                done: false
              }));
              cachedStoryboardItems = items;
              const cur = await safeStorageGet(['currentProject', 'storyboardByProject']);
              const proj = resolveProjectKey(cur.currentProject ?? cachedCurrentProject);
              cachedCurrentProject = proj;
              const prevMap =
                (cur.storyboardByProject as Record<string, StoryboardItem[]> | undefined) ?? {};
              await safeStorageSet({
                draftPrompt: text,
                draftUpdatedAt: Date.now(),
                storyboardItems: items,
                storyboardByProject: { ...prevMap, [proj]: items }
              });
              syncDockState();
              dock?.showFeedback(`已拆 ${items.length} 条分镜，切到 Flow 即可连发`);
            } else {
              await safeStorageSet({ draftPrompt: text, draftUpdatedAt: Date.now() });
              syncDockState();
              dock?.showFeedback('已抓取到草稿（单段内容未拆队列）');
            }
          },
          onFillNextShot: async (item, options) => {
            const cfg = matchedConfig ?? getFallbackConfig();
            const selector = cfg.promptInputSelector || GENERIC_INPUT_SELECTOR;
            const inputEl = await waitForPromptInput(selector, 3000);
            if (!inputEl) {
              dock?.showFeedback(diagnoseMissingPromptInput(window.location.href, selector), true);
              return;
            }
            fillPromptInput(inputEl, item.text);
            if (options?.autoSubmit) {
              setTimeout(() => {
                if (!tornDown) submitPromptInput(inputEl);
              }, 220);
            }
            const cur = await safeStorageGet([
              'currentProject',
              'storyboardByProject',
              'storyboardItems'
            ]);
            const proj = resolveProjectKey(cur.currentProject ?? cachedCurrentProject);
            cachedCurrentProject = proj;
            const prevMap =
              (cur.storyboardByProject as Record<string, StoryboardItem[]> | undefined) ?? {};
            const list = Array.isArray(prevMap[proj])
              ? prevMap[proj]
              : Array.isArray(cur.storyboardItems)
              ? (cur.storyboardItems as StoryboardItem[])
              : cachedStoryboardItems;
            const nextList = list.map((s) => (s.id === item.id ? { ...s, done: true } : s));
            cachedStoryboardItems = nextList;
            await safeStorageSet({
              storyboardItems: nextList,
              storyboardByProject: { ...prevMap, [proj]: nextList }
            });
            syncDockState();
            dock?.showFeedback(
              options?.autoSubmit ? '已填入分镜并触发自动提交' : '已填入分镜并标记完成'
            );
          },
          onFillDraft: async (options) => {
            const cfg = matchedConfig ?? getFallbackConfig();
            const latest = await safeStorageGet('draftPrompt');
            const text =
              typeof latest.draftPrompt === 'string' ? latest.draftPrompt : cachedDraftPrompt;
            if (!text.trim()) {
              dock?.showFeedback('草稿箱为空', true);
              return;
            }
            const selector = cfg.promptInputSelector || GENERIC_INPUT_SELECTOR;
            const inputEl = await waitForPromptInput(selector, 3000);
            if (!inputEl) {
              dock?.showFeedback(diagnoseMissingPromptInput(window.location.href, selector), true);
              return;
            }
            fillPromptInput(inputEl, text);
            if (options?.autoSubmit) {
              setTimeout(() => {
                if (!tornDown) submitPromptInput(inputEl);
              }, 220);
            }
            dock?.showFeedback(
              options?.autoSubmit ? `已填入 ${cfg.name} 并提交` : `已填入 ${cfg.name}`
            );
          },
          onDisable: () => {
            cachedDockEnabled = false;
            syncDockState();
            void safeStorageSet({ floatingDockEnabled: false });
          },
          onTopPctChange: (pct) => {
            cachedDockTopPct = pct;
            void safeStorageSet({ floatingDockTopPct: pct });
          }
        },
        {
          enabled: cachedDockEnabled,
          tools: allTools,
          activeToolId: matchedConfig.id,
          quotas: cachedQuotas,
          draftPrompt: cachedDraftPrompt,
          storyboardItems: cachedStoryboardItems,
          currentProject: cachedCurrentProject,
          topPct: cachedDockTopPct
        }
      );
    }

    const rebindToolsAndObserver = async (forceQuota = false) => {
      if (tornDown || !isContextValid()) {
        teardown();
        return;
      }
      const res = await loadToolsAndMatch();
      allTools = res.tools;
      if (res.matched) {
        matchedConfig = res.matched;
        adapter = new BaseToolAdapter(res.matched);
        syncObserver();
        reportQuotaIfChanged(forceQuota);
      }
      syncDockState();
    };

    const handleLocationChange = () => {
      if (tornDown || window.location.href === lastHref) return;
      lastHref = window.location.href;
      lastReportedKey = '';
      void rebindToolsAndObserver(true);
    };

    // 远程规则、自定义工具或工作台状态变更时热更新适配器与悬浮胶囊
    const onStorageChange = async (changes: Record<string, chrome.storage.StorageChange>) => {
      if (tornDown || !isContextValid()) {
        teardown();
        return;
      }
      if (changes.remoteRules || changes.customToolsState) {
        await rebindToolsAndObserver(true);
      }
      if (changes.quotas?.newValue) {
        cachedQuotas = changes.quotas.newValue as Partial<Record<ToolId, QuotaState>>;
      }
      if (typeof changes.draftPrompt?.newValue === 'string') {
        cachedDraftPrompt = changes.draftPrompt.newValue;
      }
      if (typeof changes.currentProject?.newValue === 'string') {
        cachedCurrentProject = resolveProjectKey(changes.currentProject.newValue);
        const byProj = changes.storyboardByProject?.newValue as
          | Record<string, StoryboardItem[]>
          | undefined;
        if (byProj && Array.isArray(byProj[cachedCurrentProject])) {
          cachedStoryboardItems = byProj[cachedCurrentProject];
        }
      }
      if (
        changes.storyboardByProject?.newValue &&
        !Array.isArray(changes.storyboardItems?.newValue)
      ) {
        const byProj = changes.storyboardByProject.newValue as Record<string, StoryboardItem[]>;
        if (Array.isArray(byProj[cachedCurrentProject])) {
          cachedStoryboardItems = byProj[cachedCurrentProject];
        }
      }
      if (Array.isArray(changes.storyboardItems?.newValue)) {
        cachedStoryboardItems = changes.storyboardItems.newValue as StoryboardItem[];
      }
      if (typeof changes.floatingDockEnabled?.newValue === 'boolean') {
        cachedDockEnabled = changes.floatingDockEnabled.newValue;
      }
      if (typeof changes.floatingDockTopPct?.newValue === 'number') {
        cachedDockTopPct = changes.floatingDockTopPct.newValue;
      }
      syncDockState();
    };
    chrome.storage.onChanged.addListener(onStorageChange);

    // 被动统计工具发送/生成次数（防抖 1500ms，不拦截用户操作）
    const scheduleUsageIncrement = () => {
      if (tornDown || !matchedConfig) return;
      if (usageTimer) clearTimeout(usageTimer);
      const toolId = matchedConfig.id;
      usageTimer = setTimeout(() => {
        safeSendRuntimeMessage({
          type: 'INCREMENT_USAGE',
          payload: { toolId }
        });
      }, 1500);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !matchedConfig ||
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
      const inputSelector = matchedConfig.promptInputSelector || GENERIC_INPUT_SELECTOR;
      let isPromptInput: boolean;
      try {
        isPromptInput = Boolean(target.closest(inputSelector));
      } catch {
        isPromptInput = Boolean(target.closest(GENERIC_INPUT_SELECTOR));
      }
      if (isPromptInput) {
        scheduleUsageIncrement();
      }
    };

    const onClick = (e: MouseEvent) => {
      if (!matchedConfig) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest(SUBMIT_BUTTON_SELECTOR)) {
        scheduleUsageIncrement();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('hashchange', handleLocationChange);
    const urlPollTimer = setInterval(() => {
      if (tornDown || !isContextValid()) {
        teardown();
        return;
      }
      if (window.location.href !== lastHref) handleLocationChange();
    }, 1200);

    // 监听手动刷新额度、提取内容与跨工具 Prompt 填充指令
    const onRuntimeMessage = (
      msg: ExtensionMessage,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (resp?: unknown) => void
    ) => {
      if (tornDown || !isContextValid()) {
        teardown();
        return false;
      }
      const effectiveConfig = matchedConfig ?? getFallbackConfig();

      if (msg.type === 'SCRAPE_QUOTA_NOW') {
        (async () => {
          if (!matchedConfig) {
            await rebindToolsAndObserver(false);
          }
          const state = reportQuotaIfChanged(true);
          if (!state) {
            sendResponse({
              ok: false,
              message: '当前页面未匹配工具规则'
            } satisfies ActionResult);
            return;
          }
          sendResponse({ ok: true, message: state.text } satisfies ActionResult);
        })();
        return true;
      }

      if (msg.type === 'EXTRACT_LATEST_RESPONSE') {
        const text = extractLatestResponseText(effectiveConfig);
        if (text) {
          sendResponse({ ok: true, message: text } satisfies ActionResult);
        } else {
          sendResponse({
            ok: false,
            message: `未在 ${effectiveConfig.name} 中找到可提取的回复`
          } satisfies ActionResult);
        }
        return false;
      }

      if (msg.type === 'EXTRACT_SELECTION') {
        const text = window.getSelection()?.toString().trim() || '';
        if (text) {
          sendResponse({ ok: true, message: text } satisfies ActionResult);
        } else {
          sendResponse({ ok: false, message: '当前页面未选中任何文本' } satisfies ActionResult);
        }
        return false;
      }

      if (msg.type === 'INSPECT_PAGE_COMPAT') {
        (async () => {
          if (!matchedConfig) {
            await rebindToolsAndObserver(false);
          }
          const manifest = chrome.runtime.getManifest();
          const extensionVersion = manifest.version_name || manifest.version || '未知';
          const cfg = matchedConfig ?? getFallbackConfig();
          const selector = cfg.promptInputSelector || GENERIC_INPUT_SELECTOR;
          const quotaState = adapter ? adapter.scrapeQuota() : null;
          const report = inspectPageCompatibility({
            url: window.location.href,
            title: document.title || window.location.hostname,
            selector,
            extensionVersion,
            matchedToolId: matchedConfig?.id ?? null,
            matchedToolName: matchedConfig?.name ?? null,
            quotaSummary: quotaState?.text ?? null
          });
          sendResponse({
            ok: true,
            message: report.diagnosis,
            data: report
          });
        })();
        return true;
      }

      if (msg.type !== 'FILL_PROMPT') return false;

      const selector = effectiveConfig.promptInputSelector || GENERIC_INPUT_SELECTOR;
      const waitMs = Math.min(15000, Math.max(3000, msg.payload.waitTimeoutMs ?? 8000));

      waitForPromptInput(selector, waitMs).then((inputEl) => {
        if (tornDown) return;
        if (!inputEl) {
          sendResponse({
            ok: false,
            message: diagnoseMissingPromptInput(window.location.href, selector)
          } satisfies ActionResult);
          return;
        }
        fillPromptInput(inputEl, msg.payload.text);
        if (msg.payload.autoSubmit) {
          setTimeout(() => {
            if (tornDown) return;
            const submitted = submitPromptInput(inputEl);
            if (submitted) {
              scheduleUsageIncrement();
            }
            sendResponse({
              ok: true,
              message: submitted
                ? `已填充并提交至 ${effectiveConfig.name}`
                : `已填充到 ${effectiveConfig.name}（未找到可用发送按钮，请手动点击发送）`
            } satisfies ActionResult);
          }, 200);
          return;
        }
        sendResponse({
          ok: true,
          message: `已填充到 ${effectiveConfig.name}`
        } satisfies ActionResult);
      });
      return true;
    };

    chrome.runtime.onMessage.addListener(onRuntimeMessage);

    teardown = () => {
      if (tornDown) return;
      tornDown = true;
      for (const t of initialTimers) clearTimeout(t);
      if (debounceTimer) clearTimeout(debounceTimer);
      if (usageTimer) clearTimeout(usageTimer);
      if (urlPollTimer) clearInterval(urlPollTimer);
      observer?.disconnect();
      dock?.destroy();
      try {
        chrome.storage.onChanged.removeListener(onStorageChange);
      } catch {
        // 扩展上下文已销毁时忽略移除异常
      }
      try {
        chrome.runtime.onMessage.removeListener(onRuntimeMessage);
      } catch {
        // 扩展上下文已销毁时忽略移除异常
      }
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('hashchange', handleLocationChange);
      window.removeEventListener('pagehide', teardown);
      releaseContentScriptSlot(g, GUARD_KEY, guardHandle);
    };

    window.addEventListener('pagehide', teardown);
  }
});
