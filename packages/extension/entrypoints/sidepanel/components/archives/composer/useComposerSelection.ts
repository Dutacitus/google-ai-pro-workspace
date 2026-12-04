import { useEffect, useMemo, useRef, useState } from 'react';
import { ProjectMediaEntry } from '@workspace/shared';
import { ComposeMode, isLikelyVoiceover, syncNameListOrder, syncNameSelection } from '../media-helpers';

/** 一类可排序、可勾选的画面素材；新出现的素材默认追加并选中 */
function useOrderedSelection(entries: ProjectMediaEntry[], currentProject: string) {
  const [orderedNames, setOrderedNames] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const knownRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    knownRef.current = new Set();
    setOrderedNames([]);
    setSelected(new Set());
  }, [currentProject]);

  useEffect(() => {
    const names = entries.map((e) => e.filename);
    const prevKnown = knownRef.current;
    setOrderedNames((prev) => syncNameListOrder(prev, names));
    setSelected((prev) => syncNameSelection(prev, names, prevKnown));
    knownRef.current = new Set(names);
  }, [entries]);

  const metaMap = useMemo(
    () => new Map(entries.map((e) => [e.filename, e] as const)),
    [entries]
  );
  const selectedOrdered = orderedNames.filter((name) => selected.has(name));
  const selectedBytes = selectedOrdered.reduce(
    (sum, name) => sum + (metaMap.get(name)?.sizeBytes ?? 0),
    0
  );
  const allSelected = orderedNames.length > 0 && selectedOrdered.length === orderedNames.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(orderedNames));

  return {
    orderedNames,
    setOrderedNames,
    selected,
    setSelected,
    metaMap,
    selectedOrdered,
    selectedBytes,
    allSelected,
    toggleAll
  };
}

export type OrderedSelection = ReturnType<typeof useOrderedSelection>;

/** 旁白与配乐轨道：按文件名智能分配，并优先选中新出现的配乐 */
function useAudioTracks(audios: ProjectMediaEntry[], currentProject: string) {
  const [selectedVoiceover, setSelectedVoiceover] = useState('');
  const [selectedAudio, setSelectedAudio] = useState('');
  const knownRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    knownRef.current = new Set();
    setSelectedVoiceover('');
    setSelectedAudio('');
  }, [currentProject]);

  useEffect(() => {
    const audioNames = new Set(audios.map((a) => a.filename));
    const prevKnown = knownRef.current;

    setSelectedVoiceover((prev) => {
      if (prev && audioNames.has(prev)) return prev;
      return audios.find((a) => isLikelyVoiceover(a.filename))?.filename ?? '';
    });

    setSelectedAudio((prev) => {
      if (prev && audioNames.has(prev)) return prev;
      const bgms = audios.filter((a) => !isLikelyVoiceover(a.filename));
      const fresh = bgms.find((a) => !prevKnown.has(a.filename));
      return (fresh ?? bgms[0])?.filename ?? '';
    });

    knownRef.current = audioNames;
  }, [audios]);

  const durationOf = (name: string) => audios.find((a) => a.filename === name)?.durationSec;

  return {
    selectedVoiceover,
    setSelectedVoiceover,
    selectedAudio,
    setSelectedAudio,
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

  const videos = useOrderedSelection(rawVideos, currentProject);
  const slides = useOrderedSelection(images, currentProject);
  const tracks = useAudioTracks(audios, currentProject);

  const [composeMode, setComposeMode] = useState<ComposeMode>('video');
  useEffect(() => {
    if (rawVideos.length === 0 && images.length > 0) {
      setComposeMode('image');
    } else if (rawVideos.length > 0 && images.length === 0) {
      setComposeMode('video');
    }
  }, [rawVideos.length, images.length]);

  return { videos, slides, tracks, images, audios, outputs, composeMode, setComposeMode };
}
