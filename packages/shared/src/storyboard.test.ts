import { describe, expect, it } from 'vitest';
import { describeQuotaAge } from './quota-age';
import {
  linkDownloadToStoryboard,
  markStoryboardSent,
  resetStoryboardItem,
  storyboardItemLabels
} from './storyboard';
import { inferQueueTargetForParts, splitStoryboardItems } from './template-engine';
import { isToolHomeUrl, toolWorkspaceUrl } from './tool-pages';
import type { StoryboardItem } from './types';

const SCRIPT = [
  '1. 清晨的屋顶，橘猫沿着屋脊缓步走向光源，中景跟拍镜头，暖色侧逆光',
  '2. 橘猫跃过晾衣绳，低机位特写镜头，浅景深，衣物随风摆动',
  '---',
  '轻快的 lo-fi 配乐，92 BPM，Rhodes 钢琴与柔和鼓点，温暖混响收束'
].join('\n');

const sent = (id: string, text: string, toolId: 'flow' | 'flowmusic', at: number): StoryboardItem =>
  markStoryboardSent({ id, text, done: false }, toolId, at);

describe('storyboard queue helpers', () => {
  it('marks the section after the separator as music and keeps shots targeting Flow', () => {
    const parts = splitStoryboardItems(SCRIPT);
    expect(parts.map((p) => p.kind)).toEqual([undefined, undefined, 'music']);
    expect(inferQueueTargetForParts(parts)).toBe('flow');
    expect(inferQueueTargetForParts(parts.slice(2))).toBe('flowmusic');
  });

  it('does not treat a shot that merely mentions an instrument as music', () => {
    const parts = splitStoryboardItems(
      '1. 特写镜头：老人在窗边弹钢琴，柔和光影\n2. 全景推镜，街道上传来钢琴声'
    );
    expect(parts.every((p) => p.kind === undefined)).toBe(true);
  });

  it('numbers shots and music separately', () => {
    const items: StoryboardItem[] = [
      { id: 'a', text: 'a', done: false },
      { id: 'm', text: 'm', done: false, kind: 'music' },
      { id: 'b', text: 'b', done: false }
    ];
    expect(storyboardItemLabels(items)).toEqual(['分镜 #1', '配乐', '分镜 #2']);
  });

  it('links a download to the matching sent item once', () => {
    const items = [
      sent('a', 'orange cat walking on rooftop', 'flow', 1000),
      sent('b', 'neon alley with rain reflections', 'flow', 2000),
      sent('m', 'warm lofi', 'flowmusic', 3000)
    ];
    const linked = linkDownloadToStoryboard(items, {
      toolId: 'flow',
      filename: 'Neon_alley_rain.mp4',
      at: 5000
    });
    expect(linked?.index).toBe(1);
    expect(linked?.items[1].downloadedFile).toBe('Neon_alley_rain.mp4');
    expect(
      linkDownloadToStoryboard(linked!.items, {
        toolId: 'flow',
        filename: 'Neon_alley_rain.mp4',
        at: 6000
      })
    ).toBeNull();
    // 类型不符的文件与没发过的工具都不关联
    expect(
      linkDownloadToStoryboard(items, { toolId: 'flow', filename: 'x.mp3', at: 5000 })
    ).toBeNull();
    expect(
      linkDownloadToStoryboard(items, { toolId: 'gemini', filename: 'x.png', at: 5000 })
    ).toBeNull();
    expect(resetStoryboardItem(linked!.items[1])).toEqual({
      id: 'b',
      text: 'neon alley with rain reflections',
      done: false
    });
  });
});

describe('tool pages and quota age', () => {
  it('canonicalises project pages and recognises home lists', () => {
    expect(toolWorkspaceUrl('flow', 'https://flow.google.com/project/abc-1/edit/9?x=1')).toBe(
      'https://flow.google.com/project/abc-1'
    );
    expect(toolWorkspaceUrl('notebooklm', 'https://notebook.google.com/notebook/n1?authuser=1')).toBe(
      'https://notebook.google.com/notebook/n1?authuser=1'
    );
    expect(toolWorkspaceUrl('flow', 'https://evil.example/project/abc')).toBeNull();
    expect(isToolHomeUrl('flow', 'https://flow.google.com/')).toBe(true);
    expect(isToolHomeUrl('flow', 'https://flow.google.com/project/abc')).toBe(false);
    expect(isToolHomeUrl('notebooklm', 'https://notebook.google.com/')).toBe(true);
  });

  it('flags readings older than an hour', () => {
    const now = 100 * 60 * 60 * 1000;
    expect(describeQuotaAge(now - 5 * 60 * 1000, now)).toEqual({ stale: false, label: '' });
    expect(describeQuotaAge(now - 3 * 60 * 60 * 1000, now)).toEqual({
      stale: true,
      label: '3 小时前'
    });
  });
});
