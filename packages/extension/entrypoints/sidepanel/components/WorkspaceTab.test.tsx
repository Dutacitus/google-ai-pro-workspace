// @vitest-environment happy-dom
import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOOLS, ToolId } from '@workspace/shared';
import { WorkspaceTab } from './WorkspaceTab';

afterEach(() => {
  cleanup();
});

function createDefaultProps(
  overrides: Partial<ComponentProps<typeof WorkspaceTab>> = {}
): ComponentProps<typeof WorkspaceTab> {
  return {
    tools: DEFAULT_TOOLS,
    quotas: {
      flow: { text: '850 积分', numericValue: 850, status: 'ok', updatedAt: Date.now() },
      flowmusic: { text: '120 积分', numericValue: 120, status: 'ok', updatedAt: Date.now() }
    },
    quotaSyncStatus: null,
    usage: {
      flow: {
        todayDate: '2026-12-02',
        todayCount: 3,
        weekCount: 10,
        dailyCounts: { '2026-12-02': 3 }
      }
    },
    creditHistory: [],
    recentPrompts: [],
    storyboardItems: [],
    queueTargetTool: 'flow',
    rawVideoCount: 0,
    audioCount: 0,
    outputCount: 0,
    activeToolId: 'gemini',
    lastDispatchedToolId: 'flow',
    openToolIds: new Set<ToolId>(['gemini', 'flow']),
    lowCreditThreshold: 200,
    autoSubmitOnDispatch: false,
    draft: '',
    archiveTitle: '',
    isWorking: false,
    onDraftChange: vi.fn(),
    onArchiveTitleChange: vi.fn(),
    onClearDraft: vi.fn(),
    onSwitchTool: vi.fn(),
    onRefreshQuota: vi.fn(),
    onRefreshAllQuotas: vi.fn(),
    onGrabLatestResponse: vi.fn(),
    onGrabSelection: vi.fn(),
    onGrabAndSplit: vi.fn(),
    onCopyDraft: vi.fn(),
    onDispatchTo: vi.fn(),
    onDispatchTextTo: vi.fn(),
    onToggleAutoSubmit: vi.fn(),
    onArchiveLocally: vi.fn(),
    onSplitAndOpenStoryboard: vi.fn(),
    onOpenStoryboardTab: vi.fn(),
    onOpenArchivesTab: vi.fn(),
    ...overrides
  };
}

describe('WorkspaceTab UI flows', () => {
  it('renders low-credit styling and prioritizes queueTargetTool in nextUndoneShot banner', () => {
    const onDispatchTextTo = vi.fn();
    render(
      <WorkspaceTab
        {...createDefaultProps({
          queueTargetTool: 'flowmusic',
          storyboardItems: [{ id: 'sb-1', text: 'Warm ambient piano loop', done: false }],
          onDispatchTextTo
        })}
      />
    );

    const musicBtn = screen.getByRole('button', { name: '▶ 发 Music' });
    expect(musicBtn.className).toContain('sp-btn-solid');
    fireEvent.click(musicBtn);
    expect(onDispatchTextTo).toHaveBeenCalledWith('flowmusic', 'Warm ambient piano loop', {
      markStoryboardId: 'sb-1',
      autoSubmit: false
    });
  });

  it('dispatches draft on Ctrl/Cmd+Enter and shows multi-shot split banner', () => {
    const onDispatchTo = vi.fn();
    const onSplitAndOpenStoryboard = vi.fn();
    render(
      <WorkspaceTab
        {...createDefaultProps({
          draft: '1. Wide shot neon rain\n2. Close-up motorcycle headlight',
          lastDispatchedToolId: 'flow',
          onDispatchTo,
          onSplitAndOpenStoryboard
        })}
      />
    );

    const textarea = screen.getByPlaceholderText(/粘贴或抓取提示词/);
    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
    expect(onDispatchTo).toHaveBeenCalledWith('flow', false);

    const splitBtn = screen.getByRole('button', { name: /一键拆成 2 条分镜/ });
    fireEvent.click(splitBtn);
    expect(onSplitAndOpenStoryboard).toHaveBeenCalledTimes(1);
  });
});

describe('WorkspaceTab quota age and music item', () => {
  it('shows how old a reading is and sends a music item only to Flow Music', () => {
    render(
      <WorkspaceTab
        {...createDefaultProps({
          quotas: {
            flow: {
              text: '850 积分',
              numericValue: 850,
              status: 'ok',
              updatedAt: Date.now() - 3 * 60 * 60 * 1000
            }
          },
          storyboardItems: [{ id: 'm', text: '轻快配乐', done: false, kind: 'music' }]
        })}
      />
    );
    expect(screen.getByText('850 积分 · 3 小时前更新')).toBeTruthy();
    expect(screen.getByRole('button', { name: '▶ 发 Music' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Flow' })).toBeNull();
  });
});
