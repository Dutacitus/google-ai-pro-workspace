import { useEffect, useMemo, useState, type SetStateAction } from 'react';
import { ClipTrimRange, ProjectMediaEntry } from '@workspace/shared';
import {
  type ProjectComposerMemory,
  type TrackChoice,
  useProjectComposerMemory
} from '../../../lib/composer-memory';
import {
  ComposeMode,
  isLikelyVoiceover,
  mergeNameOrder,
  resolveTrackChoice,
  syncNameListOrder,
  toggleNameInSet
} from '../media-helpers';

type UpdateMemory = (patch: ProjectComposerMemory) => void;

const applyAction = <T,>(action: SetStateAction<T>, current: T): T =>
  typeof action === 'function' ? (action as (prev: T) => T)(current) : action;

/**
 * 一类可排序、可勾选的画面素材。只记录用户的排序和取消勾选，当前列表由素材推导：
 * 新素材默认追加并选中，素材暂时不在列表（移出、尚未加载完）也不丢失记录。
 */
function useOrderedSelection(
  entries: ProjectMediaEntry[],
  savedOrder: string[] | undefined,
  savedOff: string[] | undefined,
  save: (patch: { order?: string[]; off?: string[] }) => void
) {
  const names = entries.map((e) => e.filename);
  const orderedNames = syncNameListOrder(savedOrder ?? [], names);
  const off = new Set(savedOff);
  const selected = new Set(orderedNames.filter((name) => !off.has(name)));
  const selectedOrdered = orderedNames.filter((name) => selected.has(name));
  const metaMap = useMemo(
    () => new Map(entries.map((e) => [e.filename, e] as const)),
    [entries]
  );
  const selectedBytes = selectedOrdered.reduce(
    (sum, name) => sum + (metaMap.get(name)?.sizeBytes ?? 0),
    0
  );
  const allSelected = orderedNames.length > 0 && selectedOrdered.length === orderedNames.length;

  const setOrderedNames = (action: SetStateAction<string[]>) =>
    save({ order: mergeNameOrder(savedOrder ?? [], applyAction(action, orderedNames)) });

  const setSelected = (action: SetStateAction<Set<string>>) => {
    const next = applyAction(action, selected);
    const absentOff = (savedOff ?? []).filter((name) => !metaMap.has(name));
    save({ off: [...absentOff, ...orderedNames.filter((name) => !next.has(name))] });
  };

  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(orderedNames));
  /** 清除指定素材的取消勾选记录（它们可能还不在当前列表里） */
  const reselect = (restored: string[]) => {
    const back = new Set(restored);
    save({ off: (savedOff ?? []).filter((name) => !back.has(name)) });
  };

  return {
    orderedNames,
    setOrderedNames,
    selected,
    setSelected,
    metaMap,
    selectedOrdered,
    selectedBytes,
    allSelected,
    toggleAll,
    reselect
  };
}

export type OrderedSelection = ReturnType<typeof useOrderedSelection>;

const choiceNow = (name: string): TrackChoice => ({ name, at: Math.floor(Date.now() / 1000) });

/** 旁白与配乐轨道：按文件名智能分配，配乐默认取最近下载的一首 */
function useAudioTracks(
  audios: ProjectMediaEntry[],
  memory: ProjectComposerMemory,
  update: UpdateMemory
) {
  const voiceovers = audios.filter((a) => isLikelyVoiceover(a.filename));
  const bgms = audios
    .filter((a) => !isLikelyVoiceover(a.filename))
    .sort((a, b) => b.updatedAt - a.updatedAt || a.filename.localeCompare(b.filename));

  const selectedVoiceover = resolveTrackChoice(audios, voiceovers[0], memory.voiceover, false);
  const selectedAudio = resolveTrackChoice(audios, bgms[0], memory.bgm, true);
  const durationOf = (name: string) => audios.find((a) => a.filename === name)?.durationSec;

  return {
    selectedVoiceover,
    setSelectedVoiceover: (name: string) => update({ voiceover: choiceNow(name) }),
    selectedAudio,
    setSelectedAudio: (name: string) => update({ bgm: choiceNow(name) }),
    selectedVoiceoverDur: durationOf(selectedVoiceover),
    selectedBgmDur: durationOf(selectedAudio)
  };
}

export function useComposerSelection(media: ProjectMediaEntry[], currentProject: string) {
  const rawVideos = useMemo(
    () => media.filter((m) => m.kind === 'video' && !m.isOutput),
    [media]
  );
  const images = useMemo(() => media.filter((m) => m.kind === 'image'), [media]);
  const audios = useMemo(() => media.filter((m) => m.kind === 'audio'), [media]);
  const outputs = useMemo(
    () =>
      media
        .filter((m) => m.kind === 'video' && m.isOutput)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [media]
  );

  const [memory, update] = useProjectComposerMemory(currentProject);
  const videos = useOrderedSelection(rawVideos, memory.videoOrder, memory.videoOff, (p) =>
    update({ ...(p.order && { videoOrder: p.order }), ...(p.off && { videoOff: p.off }) })
  );
  const slides = useOrderedSelection(images, memory.imageOrder, memory.imageOff, (p) =>
    update({ ...(p.order && { imageOrder: p.order }), ...(p.off && { imageOff: p.off }) })
  );
  const tracks = useAudioTracks(audios, memory, update);

  const [composeMode, setComposeMode] = useState<ComposeMode>('video');
  useEffect(() => {
    if (rawVideos.length === 0 && images.length > 0) {
      setComposeMode('image');
    } else if (rawVideos.length > 0 && images.length === 0) {
      setComposeMode('video');
    }
  }, [rawVideos.length, images.length]);

  const clipTrims = useMemo(() => memory.clipTrims ?? {}, [memory.clipTrims]);
  const mutedVideos = useMemo(() => new Set(memory.mutedVideos ?? []), [memory.mutedVideos]);

  const setClipTrim = (filename: string, range: ClipTrimRange | null) => {
    const next = { ...(memory.clipTrims ?? {}) };
    if (!range || (range.startSec === undefined && range.endSec === undefined)) {
      delete next[filename];
    } else {
      next[filename] = range;
    }
    update({ clipTrims: next });
  };

  const toggleClipMute = (filename: string) => {
    const next = toggleNameInSet(mutedVideos, filename);
    update({ mutedVideos: Array.from(next) });
  };

  return {
    videos,
    slides,
    tracks,
    images,
    audios,
    outputs,
    composeMode,
    setComposeMode,
    subtitleText: memory.subtitleText ?? '',
    setSubtitleText: (subtitleText: string) => update({ subtitleText }),
    clipTrims,
    setClipTrim,
    mutedVideos,
    toggleClipMute
  };
}
