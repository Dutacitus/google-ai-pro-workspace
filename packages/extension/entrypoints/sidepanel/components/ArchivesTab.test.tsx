// @vitest-environment happy-dom
import type { ComponentProps } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOOLS } from '@workspace/shared';
import { resetComposerMemory } from '../lib/composer-memory';
import { ArchivesTab } from './ArchivesTab';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

beforeEach(() => resetComposerMemory());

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

  it('renders segmented timeline preview, applies export presets, and previews multi-segment subtitles', () => {
    const onComposeVideo = vi.fn();
    render(
      <ArchivesTab
        {...createDefaultProps({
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
              filename: 'clip-02.mp4',
              kind: 'video',
              path: '/tmp/archives/默认项目/clip-02.mp4',
              source: 'workspace',
              sizeBytes: 2048000,
              updatedAt: 1700000001,
              isOutput: false,
              durationSec: 6
            },
            {
              filename: 'bgm-rain.mp3',
              kind: 'audio',
              path: '/tmp/archives/默认项目/bgm-rain.mp3',
              source: 'workspace',
              sizeBytes: 512000,
              updatedAt: 1700000002,
              isOutput: false,
              durationSec: 20
            }
          ],
          onComposeVideo
        })}
      />
    );

    expect(screen.getByLabelText('分段时间轴预览')).toBeTruthy();
    expect(screen.getByText(/时间轴预览 · 2 段视频 · 总长约 10\.4s/)).toBeTruthy();

    // Apply 9:16 preset
    fireEvent.click(screen.getByRole('button', { name: '竖屏短视频 9:16' }));

    // Open subtitle drawer, type paragraph, split by punctuation, and verify preview
    fireEvent.click(screen.getByRole('button', { name: /添加字幕烧录与校对/ }));
    const subInput = screen.getByPlaceholderText(/输入旁白文案/);
    fireEvent.change(subInput, { target: { value: '雨夜穿行。霓虹闪烁！' } });
    fireEvent.click(screen.getByRole('button', { name: /按标点断句/ }));

    expect(screen.getByLabelText('多段字幕时间轴校对')).toBeTruthy();
    expect(screen.getByText(/字幕分段校对（共 2 段/)).toBeTruthy();

    // Trigger compose -> receives preset parameters + normalized subtitles
    fireEvent.click(screen.getByRole('button', { name: /一键合成成片/ }));
    expect(onComposeVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        aspectRatio: '9:16',
        transition: 'smoothleft',
        crossfadeSec: 0.4,
        bgmVolume: 0.45,
        subtitleText: '雨夜穿行。\n霓虹闪烁！'
      })
    );
  });

  it('aligns compose button duration with timelineSummary when short clips disable crossfade, and resets subtitle state on project change', () => {
    const props = createDefaultProps({
      media: [
        {
          filename: 'short-01.mp4',
          kind: 'video',
          path: '/tmp/archives/默认项目/short-01.mp4',
          source: 'workspace',
          sizeBytes: 500000,
          updatedAt: 1700000000,
          isOutput: false,
          durationSec: 1
        },
        {
          filename: 'short-02.mp4',
          kind: 'video',
          path: '/tmp/archives/默认项目/short-02.mp4',
          source: 'workspace',
          sizeBytes: 500000,
          updatedAt: 1700000001,
          isOutput: false,
          durationSec: 1
        }
      ]
    });

    const { rerender } = render(<ArchivesTab {...props} />);

    // Both timeline header and compose button reflect auto-downgraded crossfade (0s overlap -> 2.0s total)
    expect(screen.getByText(/时间轴预览 · 2 段视频 · 总长约 2\.0s/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '▶ 一键合成成片 (2 段 · 约 2.0s)' })).toBeTruthy();

    // Open subtitle drawer and enter project-specific subtitle text
    fireEvent.click(screen.getByRole('button', { name: /添加字幕烧录与校对/ }));
    const subInput = screen.getByPlaceholderText(/输入旁白文案/) as HTMLTextAreaElement;
    fireEvent.change(subInput, { target: { value: '项目A旁白' } });
    expect(subInput.value).toBe('项目A旁白');

    // Switch project -> subtitle drawer closes and subtitleText resets to empty
    rerender(<ArchivesTab {...createDefaultProps({ currentProject: '项目B' })} />);
    const toggleBtn = screen.getByRole('button', { name: /添加字幕烧录与校对/ });
    expect(toggleBtn.textContent).not.toContain('✓');
    fireEvent.click(toggleBtn);
    const nextInput = screen.getByPlaceholderText(/输入旁白文案/) as HTMLTextAreaElement;
    expect(nextInput.value).toBe('');
  });

  it('syncs custom composeExportPresets via chrome.storage.onChanged and uses audio duration fallback for subtitle preview', () => {
    const listeners = new Set<
      (changes: Record<string, chrome.storage.StorageChange>, areaName?: string) => void
    >();
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn((_k: string, cb?: (res: Record<string, unknown>) => void) => cb?.({})),
          set: vi.fn()
        },
        onChanged: {
          addListener: vi.fn((fn) => listeners.add(fn)),
          removeListener: vi.fn((fn) => listeners.delete(fn))
        }
      }
    });

    render(
      <ArchivesTab
        {...createDefaultProps({
          media: [
            {
              filename: 'no-meta-clip.mp4',
              kind: 'video',
              path: '/tmp/archives/默认项目/no-meta-clip.mp4',
              source: 'workspace',
              sizeBytes: 1024000,
              updatedAt: 1700000000,
              isOutput: false
            },
            {
              filename: 'bgm-rain.mp3',
              kind: 'audio',
              path: '/tmp/archives/默认项目/bgm-rain.mp3',
              source: 'workspace',
              sizeBytes: 512000,
              updatedAt: 1700000001,
              isOutput: false,
              durationSec: 20
            }
          ]
        })}
      />
    );

    // Subtitle preview uses bgm 20s fallback instead of hardcoded 12s when video duration is missing
    fireEvent.click(screen.getByRole('button', { name: /添加字幕烧录与校对/ }));
    fireEvent.change(screen.getByPlaceholderText(/输入旁白文案/), {
      target: { value: '第一句\n第二句' }
    });
    expect(screen.getByText(/按约 20\.0s 分配/)).toBeTruthy();
    expect(screen.getByText('00:00.0-00:10.0')).toBeTruthy();

    // Multi-window / backup import update arrives via storage.onChanged
    act(() => {
      for (const listener of listeners) {
        listener(
          {
            composeExportPresets: {
              newValue: [
                {
                  id: 'synced-preset-1',
                  name: '云同步预设',
                  aspectRatio: '16:9',
                  transition: 'dissolve',
                  crossfadeSec: 0.7,
                  bgmVolumePct: 50
                }
              ]
            }
          },
          'local'
        );
      }
    });

    expect(screen.getByRole('button', { name: '云同步预设' })).toBeTruthy();
  });

  it('renders all 15 video segments inside horizontally scrollable timeline track without truncation', () => {
    const fifteenClips = Array.from({ length: 15 }, (_, idx) => ({
      filename: `clip-${String(idx + 1).padStart(2, '0')}.mp4`,
      kind: 'video' as const,
      path: `/tmp/archives/默认项目/clip-${String(idx + 1).padStart(2, '0')}.mp4`,
      source: 'workspace' as const,
      sizeBytes: 1024000,
      updatedAt: 1700000000 + idx,
      isOutput: false,
      durationSec: 4
    }));

    const { container } = render(
      <ArchivesTab {...createDefaultProps({ media: fifteenClips })} />
    );

    const track = container.querySelector('.compose-timeline-track');
    expect(track).not.toBeNull();
    expect(track?.querySelectorAll('.compose-timeline-seg')).toHaveLength(15);
    expect(screen.getByText(/时间轴预览 · 15 段视频/)).toBeTruthy();
  });
});

describe('ArchivesTab Colab handoff plan', () => {
  const entry = (filename: string, kind: 'video' | 'audio', isOutput = false) => ({
    filename,
    kind,
    path: `/tmp/archives/默认项目/${filename}`,
    source: 'workspace' as const,
    sizeBytes: 1024,
    updatedAt: 1700000000,
    isOutput,
    durationSec: 5
  });
  const clickColab = () => fireEvent.click(screen.getByRole('button', { name: 'Colab AI 剪辑' }));

  it('passes the checked videos in list order with the chosen tracks and settings', () => {
    const onOpenColabComposer = vi.fn();
    render(
      <ArchivesTab
        {...createDefaultProps({
          media: [
            entry('a.mp4', 'video'),
            entry('b.mp4', 'video'),
            entry('c.mp4', 'video'),
            entry('final-x.mp4', 'video', true),
            entry('bgm-1.mp3', 'audio'),
            entry('bgm-2.mp3', 'audio')
          ],
          onOpenColabComposer
        })}
      />
    );

    fireEvent.click(screen.getByRole('checkbox', { name: /b\.mp4/ }));
    fireEvent.change(screen.getByDisplayValue(/bgm-1\.mp3/), { target: { value: 'bgm-2.mp3' } });
    clickColab();

    expect(onOpenColabComposer).toHaveBeenLastCalledWith(
      expect.objectContaining({
        videoFilenames: ['a.mp4', 'c.mp4'],
        audioFilename: 'bgm-2.mp3',
        voiceoverFilename: undefined,
        crossfadeSec: 0.6,
        bgmVolume: 0.45,
        transition: 'fade',
        aspectRatio: 'original'
      })
    );
  });

  it('holds the export and offers a way out when nothing is selected', () => {
    const onOpenColabComposer = vi.fn();
    const onRestoreHiddenMedia = vi.fn();
    render(
      <ArchivesTab
        {...createDefaultProps({
          media: [entry('bgm-1.mp3', 'audio')],
          hiddenMedia: [entry('a.mp4', 'video')],
          onOpenColabComposer,
          onRestoreHiddenMedia
        })}
      />
    );
    expect(screen.queryByRole('alert')).toBeNull();
    clickColab();
    expect(onOpenColabComposer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '恢复移出的视频 (1)' }));
    expect(onRestoreHiddenMedia).toHaveBeenCalledWith('默认项目');
  });

  it('selects everything from the empty-selection hint and then exports', () => {
    const onOpenColabComposer = vi.fn();
    render(
      <ArchivesTab
        {...createDefaultProps({
          media: [entry('a.mp4', 'video'), entry('b.mp4', 'video')],
          onOpenColabComposer
        })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '全不选' }));
    clickColab();
    fireEvent.click(screen.getByRole('button', { name: '全部勾选 (2)' }));
    expect(screen.queryByRole('alert')).toBeNull();
    clickColab();
    expect(onOpenColabComposer).toHaveBeenLastCalledWith(
      expect.objectContaining({ videoFilenames: ['a.mp4', 'b.mp4'] })
    );
  });

  it('keeps the selection, order and tracks after the tab is left and reopened', () => {
    const onOpenColabComposer = vi.fn();
    const props = createDefaultProps({
      media: [entry('a.mp4', 'video'), entry('b.mp4', 'video'), entry('bgm-1.mp3', 'audio')],
      onOpenColabComposer
    });
    const first = render(<ArchivesTab {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '上移素材 b.mp4' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /a\.mp4/ }));
    fireEvent.change(screen.getByDisplayValue(/bgm-1\.mp3/), { target: { value: '' } });
    first.unmount();

    render(<ArchivesTab {...props} />);
    clickColab();
    expect(onOpenColabComposer).toHaveBeenLastCalledWith(
      expect.objectContaining({ videoFilenames: ['b.mp4'], audioFilename: undefined })
    );
  });

  it('defaults to the most recently downloaded music, even after an earlier choice', () => {
    const onOpenColabComposer = vi.fn();
    const older = { ...entry('bgm-a.mp3', 'audio'), updatedAt: 1000 };
    const newer = { ...entry('bgm-b.mp3', 'audio'), updatedAt: 2000 };
    const videos = [entry('a.mp4', 'video')];
    const view = render(
      <ArchivesTab {...createDefaultProps({ media: [...videos, older, newer], onOpenColabComposer })} />
    );
    clickColab();
    expect(onOpenColabComposer).toHaveBeenLastCalledWith(
      expect.objectContaining({ audioFilename: 'bgm-b.mp3' })
    );

    fireEvent.change(screen.getByDisplayValue(/bgm-b\.mp3/), { target: { value: 'bgm-a.mp3' } });
    const downloadedLater = {
      ...entry('bgm-c.mp3', 'audio'),
      updatedAt: Math.floor(Date.now() / 1000) + 60
    };
    view.rerender(
      <ArchivesTab
        {...createDefaultProps({
          media: [...videos, older, newer, downloadedLater],
          onOpenColabComposer
        })}
      />
    );
    clickColab();
    expect(onOpenColabComposer).toHaveBeenLastCalledWith(
      expect.objectContaining({ audioFilename: 'bgm-c.mp3' })
    );
  });

  it('sends no plan for a project that has no videos yet', () => {
    const onOpenColabComposer = vi.fn();
    render(
      <ArchivesTab
        {...createDefaultProps({ media: [entry('bgm-1.mp3', 'audio')], onOpenColabComposer })}
      />
    );
    clickColab();
    expect(onOpenColabComposer).toHaveBeenLastCalledWith(undefined);
  });
});
