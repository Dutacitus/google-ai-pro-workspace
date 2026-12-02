import {
  ComposeVideoPayload,
  formatBytes,
  formatDuration,
  ProjectMediaEntry
} from '@workspace/shared';

export type TransitionOption = NonNullable<ComposeVideoPayload['transition']>;
export type AspectRatioOption = NonNullable<ComposeVideoPayload['aspectRatio']>;
export type ComposeMode = 'video' | 'image';

export const isLikelyVoiceover = (filename: string) =>
  filename.startsWith('aistudio-') || filename.startsWith('notebooklm-');

export function syncNameListOrder(prev: string[], currentNames: string[]): string[] {
  const currentSet = new Set(currentNames);
  const kept = prev.filter((name) => currentSet.has(name));
  const keptSet = new Set(kept);
  const added = currentNames.filter((name) => !keptSet.has(name));
  return [...kept, ...added];
}

export function syncNameSelection(
  prevSelected: Set<string>,
  currentNames: string[],
  prevKnown: Set<string>
): Set<string> {
  const next = new Set<string>();
  for (const name of currentNames) {
    if (prevSelected.has(name) || !prevKnown.has(name)) {
      next.add(name);
    }
  }
  return next;
}

export function moveNameInList(list: string[], filename: string, delta: -1 | 1): string[] {
  const idx = list.indexOf(filename);
  const targetIdx = idx + delta;
  if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return list;
  const copy = [...list];
  [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
  return copy;
}

export function toggleNameInSet(prev: Set<string>, filename: string): Set<string> {
  const next = new Set(prev);
  if (next.has(filename)) next.delete(filename);
  else next.add(filename);
  return next;
}

export function formatMediaDetails(entry?: ProjectMediaEntry): string {
  if (!entry) return '';
  const parts: string[] = [];
  if (entry.durationSec && entry.durationSec > 0) {
    parts.push(formatDuration(entry.durationSec));
  } else if (entry.width && entry.height && entry.kind === 'image') {
    parts.push(`${entry.width}×${entry.height}`);
  }
  if (entry.kind === 'video' && entry.height && entry.height > 0) {
    parts.push(`${entry.height}p`);
  }
  parts.push(formatBytes(entry.sizeBytes));
  return parts.join(' · ');
}
