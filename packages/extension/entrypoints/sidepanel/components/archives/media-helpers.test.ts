import { describe, expect, it } from 'vitest';
import type { ProjectMediaEntry } from '@workspace/shared';
import {
  buildComposeOptions,
  buildImageTimelineSummary,
  buildVideoTimelineSummary,
  normalizeSubtitleLines,
  previewSubtitleSegments,
  sanitizeCustomComposePresets
} from './media-helpers';

describe('media-helpers timeline, subtitle preview, and presets', () => {
  it('computes video timeline segments with crossfade overlap and voiceover warning', () => {
    const metaMap = new Map<string, ProjectMediaEntry>([
      [
        'clip1.mp4',
        {
          filename: 'clip1.mp4',
          kind: 'video',
          path: '/tmp/clip1.mp4',
          sizeBytes: 100,
          updatedAt: 1,
          source: 'workspace',
          durationSec: 5
        }
      ],
      [
        'clip2.mp4',
        {
          filename: 'clip2.mp4',
          kind: 'video',
          path: '/tmp/clip2.mp4',
          sizeBytes: 100,
          updatedAt: 2,
          source: 'workspace',
          durationSec: 4
        }
      ]
    ]);

    const summary = buildVideoTimelineSummary(
      ['clip1.mp4', 'clip2.mp4'],
      metaMap,
      'fade',
      0.6,
      12,
      20
    );
    expect(summary).not.toBeNull();
    expect(summary?.effectiveCrossfadeSec).toBe(0.6);
    expect(summary?.totalDurationSec).toBeCloseTo(8.4, 2);
    expect(summary?.segments[0].startSec).toBe(0);
    expect(summary?.segments[1].startSec).toBeCloseTo(4.4, 2);
    expect(summary?.voiceoverExceedsVideo).toBe(true);
  });

  it('computes image slideshow timeline matching voiceover duration in auto mode', () => {
    const summary = buildImageTimelineSummary(
      ['img1.png', 'img2.png', 'img3.png'],
      'auto',
      'dissolve',
      0.5,
      14,
      undefined
    );
    expect(summary).not.toBeNull();
    expect(summary?.segments).toHaveLength(3);
    expect(summary?.totalDurationSec).toBeCloseTo(14, 1);
  });

  it('splits sentences and previews timed subtitle segments for plain text and SRT', () => {
    const normalized = normalizeSubtitleLines('雨夜开始。霓虹亮起！故事继续？');
    expect(normalized).toBe('雨夜开始。\n霓虹亮起！\n故事继续？');

    const plainPreview = previewSubtitleSegments('雨夜开始。霓虹亮起！', 10);
    expect(plainPreview).toHaveLength(2);
    expect(plainPreview[0]).toMatchObject({ index: 1, startSec: 0, text: '雨夜开始。' });
    expect(plainPreview[1].endSec).toBeCloseTo(10, 2);

    const srtPreview = previewSubtitleSegments(
      '1\n00:00:01,000 --> 00:00:03,500\n第一句\n\n2\n00:00:04,000 --> 00:00:07,000\n第二句',
      10
    );
    expect(srtPreview).toHaveLength(2);
    expect(srtPreview[0]).toMatchObject({ index: 1, startSec: 1, endSec: 3.5, text: '第一句' });
    expect(srtPreview[1]).toMatchObject({ index: 2, startSec: 4, endSec: 7, text: '第二句' });
  });

  it('sanitizes custom compose export presets safely', () => {
    const clean = sanitizeCustomComposePresets([
      {
        id: 'p1',
        name: '  横屏口播  ',
        aspectRatio: '16:9',
        transition: 'dissolve',
        crossfadeSec: 0.8,
        bgmVolumePct: 35
      },
      { id: '', name: 'missing-id' }
    ]);
    expect(clean).toHaveLength(1);
    expect(clean[0]).toMatchObject({
      id: 'p1',
      name: '横屏口播',
      aspectRatio: '16:9',
      transition: 'dissolve',
      crossfadeSec: 0.8,
      bgmVolumePct: 35,
      isCustom: true
    });
  });

  it('uses clipTrims in buildVideoTimelineSummary and propagates duckBgm in buildComposeOptions', () => {
    const metaMap = new Map<string, ProjectMediaEntry>([
      [
        'clip1.mp4',
        {
          filename: 'clip1.mp4',
          kind: 'video',
          path: '/tmp/clip1.mp4',
          sizeBytes: 100,
          updatedAt: 1,
          source: 'workspace',
          durationSec: 6
        }
      ],
      [
        'clip2.mp4',
        {
          filename: 'clip2.mp4',
          kind: 'video',
          path: '/tmp/clip2.mp4',
          sizeBytes: 100,
          updatedAt: 2,
          source: 'workspace',
          durationSec: 6
        }
      ]
    ]);

    const summary = buildVideoTimelineSummary(
      ['clip1.mp4', 'clip2.mp4'],
      metaMap,
      'none',
      0,
      undefined,
      undefined,
      { 'clip1.mp4': { startSec: 1.0, endSec: 3.5 } }
    );
    expect(summary).not.toBeNull();
    expect(summary?.segments[0].durationSec).toBeCloseTo(2.5, 2);
    expect(summary?.segments[1].durationSec).toBeCloseTo(6, 2);
    expect(summary?.totalDurationSec).toBeCloseTo(8.5, 2);

    const opts = buildComposeOptions({
      audioFilename: 'bgm.mp3',
      voiceoverFilename: '',
      subtitleText: '',
      transition: 'fade',
      crossfadeSec: 0.6,
      bgmVolumePct: 40,
      aspectRatio: '16:9',
      duckBgm: true
    });
    expect(opts.duckBgm).toBe(true);
  });
});
