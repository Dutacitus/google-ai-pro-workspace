// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOOLS } from '@workspace/shared';
import { BaseToolAdapter } from './base';
import { findBestPromptInput, querySelectorAllDeep } from './dom-input';
import { FLOATING_DOCK_HOST_ID, FloatingQuickDock } from './floating-dock';

describe('FloatingQuickDock isolation and lifecycle', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.getElementById(FLOATING_DOCK_HOST_ID)?.remove();
  });

  afterEach(() => {
    document.getElementById(FLOATING_DOCK_HOST_ID)?.remove();
  });

  it('mounts with data-gaw-ui and closed Shadow DOM', () => {
    const dock = new FloatingQuickDock(
      {
        onSwitchTool: vi.fn(),
        onOpenAllTools: vi.fn(),
        onGrabReply: vi.fn(),
        onGrabAndSplit: vi.fn(),
        onFillNextShot: vi.fn(),
        onFillDraft: vi.fn(),
        onDisable: vi.fn(),
        onTopPctChange: vi.fn()
      },
      {
        enabled: true,
        tools: DEFAULT_TOOLS,
        activeToolId: 'gemini',
        quotas: {},
        draftPrompt: '',
        storyboardItems: [],
        topPct: 58
      }
    );

    const host = document.getElementById(FLOATING_DOCK_HOST_ID);
    expect(host).not.toBeNull();
    expect(host?.getAttribute('data-gaw-ui')).toBe('true');
    expect(host?.shadowRoot).toBeNull();

    dock.destroy();
    expect(document.getElementById(FLOATING_DOCK_HOST_ID)).toBeNull();
  });

  it('is completely ignored by querySelectorAllDeep, findBestPromptInput, and BaseToolAdapter', () => {
    document.body.innerHTML = `
      <header><span data-testid="credits-balance">500 AI credits</span></header>
      <textarea id="real-prompt" placeholder="Enter your video prompt"></textarea>
    `;

    const dock = new FloatingQuickDock(
      {
        onSwitchTool: vi.fn(),
        onOpenAllTools: vi.fn(),
        onGrabReply: vi.fn(),
        onGrabAndSplit: vi.fn(),
        onFillNextShot: vi.fn(),
        onFillDraft: vi.fn(),
        onDisable: vi.fn(),
        onTopPctChange: vi.fn()
      },
      {
        enabled: true,
        tools: DEFAULT_TOOLS,
        activeToolId: 'flow',
        quotas: { flow: { text: '剩余: 500 积分', status: 'ok', updatedAt: 1 } },
        draftPrompt: 'test prompt',
        storyboardItems: [{ id: '1', text: 'shot 1', done: false }],
        topPct: 58
      }
    );

    const hostMatches = querySelectorAllDeep('[data-gaw-ui], button, textarea');
    expect(hostMatches.some((el) => el.id === FLOATING_DOCK_HOST_ID)).toBe(false);

    const bestInput = findBestPromptInput('textarea');
    expect(bestInput?.id).toBe('real-prompt');

    const flowTool = DEFAULT_TOOLS.find((t) => t.id === 'flow')!;
    const quota = new BaseToolAdapter(flowTool).scrapeQuota(document);
    expect(quota.status).toBe('ok');
    expect(quota.numericValue).toBe(500);

    dock.destroy();
  });

  it('unmounts when updated with enabled=false and remounts when re-enabled', () => {
    const dock = new FloatingQuickDock(
      {
        onSwitchTool: vi.fn(),
        onOpenAllTools: vi.fn(),
        onGrabReply: vi.fn(),
        onGrabAndSplit: vi.fn(),
        onFillNextShot: vi.fn(),
        onFillDraft: vi.fn(),
        onDisable: vi.fn(),
        onTopPctChange: vi.fn()
      },
      {
        enabled: true,
        tools: DEFAULT_TOOLS,
        activeToolId: 'gemini',
        quotas: {},
        draftPrompt: '',
        storyboardItems: [],
        topPct: 58
      }
    );

    expect(document.getElementById(FLOATING_DOCK_HOST_ID)).not.toBeNull();
    dock.update({ enabled: false });
    expect(document.getElementById(FLOATING_DOCK_HOST_ID)).toBeNull();

    dock.update({ enabled: true, topPct: 40 });
    const host = document.getElementById(FLOATING_DOCK_HOST_ID);
    expect(host).not.toBeNull();
    expect(host?.style.top).toBe('40%');

    dock.destroy();
  });

  it('auto-clears transient feedback without throwing when unhovered', () => {
    vi.useFakeTimers();
    try {
      const dock = new FloatingQuickDock(
        {
          onSwitchTool: vi.fn(),
          onOpenAllTools: vi.fn(),
          onGrabReply: vi.fn(),
          onGrabAndSplit: vi.fn(),
          onFillNextShot: vi.fn(),
          onFillDraft: vi.fn(),
          onDisable: vi.fn(),
          onTopPctChange: vi.fn()
        },
        {
          enabled: true,
          tools: DEFAULT_TOOLS,
          activeToolId: 'aistudio',
          quotas: {},
          draftPrompt: '你好世界',
          storyboardItems: [{ id: '1', text: 'shot 1', done: false }],
          currentProject: '短片A',
          topPct: 58
        }
      );

      dock.showFeedback('已填入 AI Studio');
      vi.advanceTimersByTime(3000);
      expect(document.getElementById(FLOATING_DOCK_HOST_ID)).not.toBeNull();
      dock.destroy();
    } finally {
      vi.useRealTimers();
    }
  });
});
