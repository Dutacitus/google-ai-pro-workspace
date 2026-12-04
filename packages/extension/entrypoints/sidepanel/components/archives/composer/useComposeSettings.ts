import { useState } from 'react';
import { AspectRatioOption, ComposeExportPreset, TransitionOption } from '../media-helpers';

export type SecondsPerImageMode = 'auto' | '3' | '5' | '8';

/** 画幅、转场、混音等合成参数（跨项目保留） */
export function useComposeSettings() {
  const [bgmVolumePct, setBgmVolumePct] = useState(45);
  const [transition, setTransition] = useState<TransitionOption>('fade');
  const [crossfadeSec, setCrossfadeSec] = useState(0.6);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('original');
  const [secondsPerImageMode, setSecondsPerImageMode] = useState<SecondsPerImageMode>('auto');

  const applyExportPreset = (preset: ComposeExportPreset) => {
    setAspectRatio(preset.aspectRatio);
    setTransition(preset.transition);
    setCrossfadeSec(preset.crossfadeSec);
    setBgmVolumePct(preset.bgmVolumePct);
  };

  return {
    bgmVolumePct,
    setBgmVolumePct,
    transition,
    setTransition,
    crossfadeSec,
    setCrossfadeSec,
    aspectRatio,
    setAspectRatio,
    secondsPerImageMode,
    setSecondsPerImageMode,
    applyExportPreset
  };
}

export type ComposeSettings = ReturnType<typeof useComposeSettings>;
