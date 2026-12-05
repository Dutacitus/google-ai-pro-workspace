import type { TemplateBrief } from '@workspace/shared';
import { readComposerSettings } from './composer-memory';

/** Flow 的画幅在它自己的设置里选，扩展无法代填，只能在派发成功时提醒目标值 */
export function flowAspectReminder(brief: Pick<TemplateBrief, 'aspectRatio'>): string {
  if (brief.aspectRatio) {
    return `生成前请确认 Flow 画幅为 ${brief.aspectRatio}（来自创意简报）`;
  }
  const composed = readComposerSettings().aspectRatio;
  if (composed && composed !== 'original') {
    return `生成前请确认 Flow 画幅为 ${composed}（与合成设置一致）`;
  }
  return '生成前请确认 Flow 画幅（它可能默认 9:16）与成片一致';
}
