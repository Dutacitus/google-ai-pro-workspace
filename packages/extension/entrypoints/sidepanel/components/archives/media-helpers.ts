import {
  ComposeVideoPayload,
  formatBytes,
  formatDuration,
  ProjectMediaEntry
} from '@workspace/shared';

export type TransitionOption = NonNullable<ComposeVideoPayload['transition']>;
export type AspectRatioOption = NonNullable<ComposeVideoPayload['aspectRatio']>;
export type ComposeMode = 'video' | 'image';

export interface ComposeExportPreset {
  id: string;
  name: string;
  aspectRatio: AspectRatioOption;
  transition: TransitionOption;
  crossfadeSec: number;
  bgmVolumePct: number;
  isCustom?: boolean;
}

export const BUILTIN_COMPOSE_PRESETS: ComposeExportPreset[] = [
  {
    id: 'preset-16-9',
    name: '横屏成片 16:9',
    aspectRatio: '16:9',
    transition: 'fade',
    crossfadeSec: 0.6,
    bgmVolumePct: 40
  },
  {
    id: 'preset-9-16',
    name: '竖屏短视频 9:16',
    aspectRatio: '9:16',
    transition: 'smoothleft',
    crossfadeSec: 0.4,
    bgmVolumePct: 45
  },
  {
    id: 'preset-1-1',
    name: '社媒方形 1:1',
    aspectRatio: '1:1',
    transition: 'dissolve',
    crossfadeSec: 0.6,
    bgmVolumePct: 45
  },
  {
    id: 'preset-hardcut',
    name: '无转场硬切',
    aspectRatio: 'original',
    transition: 'none',
    crossfadeSec: 0.4,
    bgmVolumePct: 50
  }
];

export interface TimelineSegment {
  index: number;
  label: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  overlapBeforeSec: number;
}

export interface ComposeTimelineSummary {
  segments: TimelineSegment[];
  totalDurationSec: number;
  effectiveCrossfadeSec: number;
  voiceoverSec?: number;
  bgmSec?: number;
  voiceoverExceedsVideo: boolean;
}

export interface SubtitlePreviewSegment {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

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

function buildTimelineFromDurations(
  items: Array<{ label: string; durationSec: number }>,
  transition: TransitionOption,
  crossfadeSec: number,
  voiceoverSec?: number,
  bgmSec?: number
): ComposeTimelineSummary {
  if (items.length === 0) {
    return {
      segments: [],
      totalDurationSec: 0,
      effectiveCrossfadeSec: 0,
      voiceoverSec,
      bgmSec,
      voiceoverExceedsVideo: false
    };
  }

  const canCrossfade =
    transition !== 'none' &&
    items.length >= 2 &&
    crossfadeSec > 0.05 &&
    items.every((item) => item.durationSec >= crossfadeSec + 0.5);
  const effectiveCrossfadeSec = canCrossfade ? crossfadeSec : 0;

  let cursor = 0;
  const segments: TimelineSegment[] = items.map((item, idx) => {
    const overlapBeforeSec = idx > 0 ? effectiveCrossfadeSec : 0;
    const startSec = Math.max(0, cursor - overlapBeforeSec);
    const endSec = startSec + item.durationSec;
    cursor = endSec;
    return {
      index: idx + 1,
      label: item.label,
      startSec,
      endSec,
      durationSec: item.durationSec,
      overlapBeforeSec
    };
  });

  const totalDurationSec = Math.max(0.5, cursor);
  const voiceoverExceedsVideo = Boolean(
    voiceoverSec !== undefined && voiceoverSec > totalDurationSec + 0.3
  );

  return {
    segments,
    totalDurationSec,
    effectiveCrossfadeSec,
    voiceoverSec,
    bgmSec,
    voiceoverExceedsVideo
  };
}

export function buildVideoTimelineSummary(
  selectedVideos: string[],
  metaMap: Map<string, ProjectMediaEntry>,
  transition: TransitionOption,
  crossfadeSec: number,
  voiceoverSec?: number,
  bgmSec?: number
): ComposeTimelineSummary | null {
  if (selectedVideos.length === 0) return null;
  const durationsReady = selectedVideos.every((n) => (metaMap.get(n)?.durationSec ?? 0) > 0);
  if (!durationsReady) return null;
  return buildTimelineFromDurations(
    selectedVideos.map((name) => ({
      label: name,
      durationSec: metaMap.get(name)?.durationSec ?? 5
    })),
    transition,
    crossfadeSec,
    voiceoverSec,
    bgmSec
  );
}

export function buildImageTimelineSummary(
  selectedImages: string[],
  secondsPerImageMode: 'auto' | '3' | '5' | '8',
  transition: TransitionOption,
  crossfadeSec: number,
  voiceoverSec?: number,
  bgmSec?: number
): ComposeTimelineSummary | null {
  if (selectedImages.length === 0) return null;
  const rawXf = transition === 'none' || selectedImages.length < 2 ? 0 : crossfadeSec;
  const targetAudioDur = voiceoverSec ?? bgmSec;
  const perImageDur =
    secondsPerImageMode !== 'auto'
      ? Number(secondsPerImageMode)
      : targetAudioDur && targetAudioDur > 0
      ? Math.min(
          600,
          Math.max(2.5, (targetAudioDur + rawXf * (selectedImages.length - 1)) / selectedImages.length)
        )
      : 4;

  return buildTimelineFromDurations(
    selectedImages.map((name) => ({
      label: name,
      durationSec: perImageDur
    })),
    transition,
    crossfadeSec,
    voiceoverSec,
    bgmSec
  );
}

export function formatSubtitleTimestamp(secs: number): string {
  const safe = Math.max(0, secs);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function splitSubtitleSentences(raw: string): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const ch of raw) {
    current += ch;
    if ('。！？!?;；'.includes(ch)) {
      const trimmed = current.trim();
      if (trimmed) chunks.push(trimmed);
      current = '';
    }
  }
  const tail = current.trim();
  if (tail) chunks.push(tail);
  return chunks;
}

export function normalizeSubtitleLines(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('-->')) return raw;
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const expanded = lines.flatMap((line) => {
    const split = splitSubtitleSentences(line);
    return split.length > 0 ? split : [line];
  });
  return expanded.join('\n');
}

function parseSrtTimeToSec(token: string): number {
  const clean = token.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length !== 3) return 0;
  const h = Number(parts[0]) || 0;
  const m = Number(parts[1]) || 0;
  const s = Number(parts[2]) || 0;
  return Math.max(0, h * 3600 + m * 60 + s);
}

export function previewSubtitleSegments(
  raw: string,
  totalDurationSec: number
): SubtitlePreviewSegment[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.includes('-->')) {
    const blocks = trimmed.split(/\r?\n\s*\r?\n/);
    const out: SubtitlePreviewSegment[] = [];
    for (const block of blocks) {
      const lines = block
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx < 0) continue;
      const [startTok, endTok] = lines[timeIdx].split('-->').map((s) => s.trim().split(/\s+/)[0]);
      const text = lines.slice(timeIdx + 1).join(' ').trim();
      if (!text) continue;
      out.push({
        index: out.length + 1,
        startSec: parseSrtTimeToSec(startTok),
        endSec: parseSrtTimeToSec(endTok),
        text
      });
    }
    return out;
  }

  let lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 1) {
    const split = splitSubtitleSentences(lines[0]);
    if (split.length >= 2) lines = split;
  }
  if (lines.length === 0) return [];

  const usableDur = Math.max(1, totalDurationSec);
  const step = usableDur / lines.length;
  return lines.map((text, idx) => {
    const startSec = idx * step;
    const endSec = Math.max(
      startSec + 0.1,
      idx + 1 === lines.length ? usableDur : (idx + 1) * step - 0.04
    );
    return {
      index: idx + 1,
      startSec,
      endSec,
      text
    };
  });
}

export function sanitizeCustomComposePresets(raw: unknown): ComposeExportPreset[] {
  if (!Array.isArray(raw)) return [];
  const validRatios = new Set<AspectRatioOption>(['original', '16:9', '9:16', '1:1']);
  const validTransitions = new Set<TransitionOption>([
    'fade',
    'fadeblack',
    'dissolve',
    'smoothleft',
    'zoomin',
    'slideleft',
    'wipeleft',
    'none'
  ]);
  const out: ComposeExportPreset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
    if (typeof rec.name !== 'string' || !rec.name.trim()) continue;
    const aspectRatio = validRatios.has(rec.aspectRatio as AspectRatioOption)
      ? (rec.aspectRatio as AspectRatioOption)
      : 'original';
    const transition = validTransitions.has(rec.transition as TransitionOption)
      ? (rec.transition as TransitionOption)
      : 'fade';
    const crossfadeSec =
      typeof rec.crossfadeSec === 'number' && Number.isFinite(rec.crossfadeSec)
        ? Math.min(2, Math.max(0, rec.crossfadeSec))
        : 0.6;
    const bgmVolumePct =
      typeof rec.bgmVolumePct === 'number' && Number.isFinite(rec.bgmVolumePct)
        ? Math.min(100, Math.max(10, Math.round(rec.bgmVolumePct)))
        : 45;
    out.push({
      id: rec.id.trim().slice(0, 60),
      name: rec.name.trim().slice(0, 30),
      aspectRatio,
      transition,
      crossfadeSec,
      bgmVolumePct,
      isCustom: true
    });
    if (out.length >= 12) break;
  }
  return out;
}
