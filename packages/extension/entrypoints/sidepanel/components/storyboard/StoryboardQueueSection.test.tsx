// @vitest-environment happy-dom
import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoryboardQueueSection } from './StoryboardQueueSection';

afterEach(cleanup);

function props(): ComponentProps<typeof StoryboardQueueSection> {
  return {
    draft: '',
    storyboardItems: [
      {
        id: 'a',
        text: '屋顶镜头',
        done: true,
        sentTool: 'flow',
        downloadedFile: 'roof.mp4'
      },
      { id: 'b', text: '跃过晾衣绳', done: true },
      { id: 'm', text: '轻快配乐', done: false, kind: 'music' }
    ],
    queueTargetTool: 'flow',
    autoSubmitOnDispatch: false,
    isWorking: false,
    onSplitFromDraft: vi.fn(),
    onPolishQueueContinuity: vi.fn(),
    onGenerateBridgeShot: vi.fn(),
    onToggleStoryboardDone: vi.fn(),
    onUpdateStoryboardItem: vi.fn(),
    onMoveStoryboardItem: vi.fn(),
    onAddStoryboardItem: vi.fn(),
    onResetAllStoryboard: vi.fn(),
    onRemoveStoryboardItem: vi.fn(),
    onClearCompletedStoryboard: vi.fn(),
    onToggleStoryboardKind: vi.fn(),
    onUnlinkStoryboardDownload: vi.fn(),
    onGrabAndSplit: vi.fn(),
    onDispatchTextTo: vi.fn(),
    onApplyTemplateToDraft: vi.fn()
  };
}

describe('StoryboardQueueSection', () => {
  it('separates sent from downloaded and sends music only to Flow Music', () => {
    const p = props();
    render(<StoryboardQueueSection {...p} />);

    expect(screen.getByText(/分镜派发队列 \(2\/3 · 已下载 1\)/)).toBeTruthy();
    expect(screen.getByText(/分镜 #1\s+（已下载）/)).toBeTruthy();
    expect(screen.getByText(/分镜 #2\s+（已发 · 待下载）/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '发给 Flow' })).toBeNull();
    // 两条画面分镜之间有过渡镜入口，配乐前后没有
    expect(screen.getAllByText(/生成过渡镜/)).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: '↗ Flow' })).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: '发给 Music' }));
    expect(p.onDispatchTextTo).toHaveBeenCalledWith('flowmusic', '轻快配乐', {
      markStoryboardId: 'm',
      autoSubmit: false
    });
    fireEvent.click(screen.getByRole('button', { name: '取消关联' }));
    expect(p.onUnlinkStoryboardDownload).toHaveBeenCalledWith('a');
    fireEvent.click(screen.getByRole('button', { name: '⚡ 抓回复并拆分' }));
    expect(p.onGrabAndSplit).toHaveBeenCalled();
  });
});
