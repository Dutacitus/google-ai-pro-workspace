// @vitest-environment happy-dom
import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectMediaEntry } from '@workspace/shared';
import { resetComposerMemory } from '../../lib/composer-memory';
import { MediaComposerPanel } from './MediaComposerPanel';

beforeEach(() => resetComposerMemory());

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function entry(filename: string, kind: ProjectMediaEntry['kind']): ProjectMediaEntry {
  return {
    filename,
    kind,
    path: `/tmp/${filename}`,
    source: 'workspace',
    sizeBytes: 1000,
    updatedAt: 1,
    durationSec: 5
  };
}

type Props = ComponentProps<typeof MediaComposerPanel>;

function createProps(overrides: Partial<Props> = {}): Props {
  return {
    currentProject: '默认项目',
    draft: '',
    media: [entry('a.mp4', 'video'), entry('b.mp4', 'video'), entry('bgm.mp3', 'audio')],
    hiddenMedia: [],
    recentDownloads: [],
    storageStatus: null,
    lastComposedOutput: null,
    isWorking: false,
    isComposing: false,
    onComposeVideo: vi.fn(),
    onComposeImageVideo: vi.fn(),
    onOpenVoiceoverTool: vi.fn(),
    onOpenArchiveFile: vi.fn(),
    onRevealArchiveFile: vi.fn(),
    onHideMedia: vi.fn(),
    onRestoreHiddenMedia: vi.fn(),
    onScanRecentDownloads: vi.fn(),
    onImportDownload: vi.fn(),
    ...overrides
  } as Props;
}

const composeButton = () => screen.getByRole('button', { name: /一键合成成片/ });

describe('MediaComposerPanel', () => {
  it('composes the selected clips in the chosen order with the auto-picked music', () => {
    const props = createProps();
    render(<MediaComposerPanel {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '上移素材 b.mp4' }));
    fireEvent.click(composeButton());
    expect(props.onComposeVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        project: '默认项目',
        videoFilenames: ['b.mp4', 'a.mp4'],
        audioFilename: 'bgm.mp3',
        bgmVolume: 0.45,
        transition: 'fade'
      })
    );
  });

  it('keeps new clips selected and previous deselections intact', () => {
    const props = createProps();
    const view = render(<MediaComposerPanel {...props} />);
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    view.rerender(
      <MediaComposerPanel {...props} media={[...props.media, entry('c.mp4', 'video')]} />
    );
    fireEvent.click(composeButton());
    expect(props.onComposeVideo).toHaveBeenCalledWith(
      expect.objectContaining({ videoFilenames: ['b.mp4', 'c.mp4'] })
    );
  });

  it('switches to image mode when a project only has images', () => {
    const props = createProps({ media: [entry('one.png', 'image')] });
    render(<MediaComposerPanel {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /一键图文成片/ }));
    expect(props.onComposeImageVideo).toHaveBeenCalledWith(
      expect.objectContaining({ imageFilenames: ['one.png'], secondsPerImage: undefined })
    );
    expect(props.onComposeVideo).not.toHaveBeenCalled();
  });

  it('disables composing without ffmpeg', () => {
    render(
      <MediaComposerPanel
        {...createProps({
          storageStatus: {
            syncEnabled: false,
            driveRunning: false,
            detectedMount: null,
            moveDownloads: false,
            activeDir: '/tmp',
            ffmpegAvailable: false
          }
        })}
      />
    );
    expect((composeButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers to restore hidden media', () => {
    const props = createProps({ hiddenMedia: [entry('gone.mp4', 'video')] });
    render(<MediaComposerPanel {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /已移出/ }));
    fireEvent.click(screen.getByRole('button', { name: /全部恢复/ }));
    expect(props.onRestoreHiddenMedia).toHaveBeenCalled();
  });

  it('supports per-clip mute toggle, BGM ducking checkbox, and contact sheet frame inspection', () => {
    const onGenerateContactSheet = vi.fn();
    const props = createProps({ onGenerateContactSheet });
    render(<MediaComposerPanel {...props} />);

    // Toggle mute on a.mp4
    fireEvent.click(screen.getByRole('button', { name: '静音片段 a.mp4' }));
    expect(screen.getByRole('button', { name: '取消静音 a.mp4' })).toBeTruthy();

    // Enable BGM sidechain ducking
    fireEvent.click(screen.getByRole('checkbox', { name: 'BGM 闪避' }));

    // Trigger 12-frame contact sheet inspection on b.mp4
    fireEvent.click(screen.getByRole('button', { name: '抽帧检视 b.mp4' }));
    expect(onGenerateContactSheet).toHaveBeenCalledWith('默认项目', 'b.mp4', {
      cols: 4,
      rows: 3,
      editable: true
    });

    fireEvent.click(composeButton());
    expect(props.onComposeVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        videoFilenames: ['a.mp4', 'b.mp4'],
        mutedVideos: ['a.mp4'],
        duckBgm: true
      })
    );
  });
});
