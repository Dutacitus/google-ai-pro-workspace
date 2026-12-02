// @vitest-environment happy-dom
import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOOLS } from '@workspace/shared';
import { ArchivesTab } from './ArchivesTab';

afterEach(() => {
  cleanup();
});

function createDefaultProps(
  overrides: Partial<ComponentProps<typeof ArchivesTab>> = {}
): ComponentProps<typeof ArchivesTab> {
  return {
    currentProject: '默认项目',
    draft: '',
    files: [
      {
        project: '默认项目',
        filename: 'shot-notes.md',
        path: '/tmp/archives/默认项目/shot-notes.md',
        sizeBytes: 512,
        updatedAt: 1700000000
      }
    ],
    media: [
      {
        filename: 'clip-01.mp4',
        kind: 'video',
        path: '/tmp/archives/默认项目/clip-01.mp4',
        source: 'workspace',
        sizeBytes: 2048000,
        updatedAt: 1700000000,
        isOutput: false,
        durationSec: 5
      },
      {
        filename: 'bgm-rain.mp3',
        kind: 'audio',
        path: '/tmp/archives/默认项目/bgm-rain.mp3',
        source: 'workspace',
        sizeBytes: 512000,
        updatedAt: 1700000000,
        isOutput: false,
        durationSec: 20
      }
    ],
    hiddenMedia: [],
    recentDownloads: [],
    storageStatus: {
      syncEnabled: false,
      driveRunning: false,
      detectedMount: null,
      moveDownloads: false,
      activeDir: '/tmp/archives',
      ffmpegAvailable: true
    },
    lastComposedOutput: null,
    previewText: '',
    previewTarget: null,
    creditHistory: [],
    tools: DEFAULT_TOOLS,
    isWorking: false,
    isComposing: false,
    composeProgress: null,
    audioPreview: null,
    isProcessingAudio: false,
    onRefreshArchives: vi.fn(),
    onRefreshMedia: vi.fn(),
    onComposeVideo: vi.fn(),
    onComposeImageVideo: vi.fn(),
    onCancelCompose: vi.fn(),
    onLoadAudioPreview: vi.fn(),
    onCloseAudioPreview: vi.fn(),
    onProcessAudio: vi.fn(),
    onOpenVoiceoverTool: vi.fn(),
    onOpenArchiveFile: vi.fn(),
    onRevealArchiveFile: vi.fn(),
    onHideMedia: vi.fn(),
    onRestoreHiddenMedia: vi.fn(),
    onScanRecentDownloads: vi.fn(),
    onImportDownload: vi.fn(),
    onOpenColabComposer: vi.fn(),
    onReadArchive: vi.fn(),
    onDeleteArchive: vi.fn(),
    onOpenArchiveDir: vi.fn(),
    onLoadPreviewToDraft: vi.fn(),
    ...overrides
  };
}

describe('ArchivesTab UI flows', () => {
  it('renders live FFmpeg progress and cancels compose on click', () => {
    const onCancelCompose = vi.fn();
    render(
      <ArchivesTab
        {...createDefaultProps({
          isComposing: true,
          composeProgress: {
            active: true,
            percent: 42,
            elapsedSec: 3.4,
            message: '正在渲染转场与音轨...',
            updatedAt: Date.now()
          },
          onCancelCompose
        })}
      />
    );

    expect(screen.getByText('正在渲染转场与音轨...')).toBeTruthy();
    expect(screen.getByText(/42% · 3\.4s/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取消合成' }));
    expect(onCancelCompose).toHaveBeenCalledTimes(1);
  });

  it('renders inline audio preview and submits audio trim/fade parameters', () => {
    const onProcessAudio = vi.fn();
    const onCloseAudioPreview = vi.fn();
    const { container } = render(
      <ArchivesTab
        {...createDefaultProps({
          audioPreview: {
            project: '默认项目',
            filename: 'bgm-rain.mp3',
            url: 'blob:http://localhost/fake-audio',
            mimeType: 'audio/mpeg',
            loading: false
          },
          onProcessAudio,
          onCloseAudioPreview
        })}
      />
    );

    const audioEl = container.querySelector('audio');
    expect(audioEl).not.toBeNull();
    expect(audioEl?.getAttribute('src')).toBe('blob:http://localhost/fake-audio');

    fireEvent.click(screen.getByRole('button', { name: '关闭音频试听' }));
    expect(onCloseAudioPreview).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /音频裁剪 \/ 淡入淡出处理/ }));
    fireEvent.change(screen.getByLabelText('音频裁剪开始秒'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('音频裁剪结束秒'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('导出音频格式'), { target: { value: 'wav' } });
    fireEvent.click(screen.getByRole('button', { name: '✂️ 导出处理后音频' }));

    expect(onProcessAudio).toHaveBeenCalledWith({
      project: '默认项目',
      filename: 'bgm-rain.mp3',
      startSec: 2,
      endSec: 12,
      fadeInSec: 0.5,
      fadeOutSec: 1,
      format: 'wav'
    });
  });

  it('filters text archives by search query', () => {
    render(<ArchivesTab {...createDefaultProps()} />);
    expect(screen.getByText('shot-notes.md')).toBeTruthy();

    const search = screen.getByPlaceholderText(/搜索历史归档/);
    fireEvent.change(search, { target: { value: 'nonexistent-xyz' } });
    expect(screen.queryByText('shot-notes.md')).toBeNull();
  });
});
