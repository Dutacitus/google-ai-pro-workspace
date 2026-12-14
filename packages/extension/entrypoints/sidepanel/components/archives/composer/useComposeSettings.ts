import { updateComposerSettings, useComposerSettingsMemory } from '../../../lib/composer-memory';
import { AspectRatioOption, ComposeExportPreset, TransitionOption } from '../media-helpers';

export type SecondsPerImageMode = 'auto' | '3' | '5' | '8';

/** 画幅、转场、混音等合成参数（跨项目保留，关掉侧边栏后仍在） */
export function useComposeSettings() {
  const memory = useComposerSettingsMemory();

  const applyExportPreset = (preset: ComposeExportPreset) => {
    updateComposerSettings({
      aspectRatio: preset.aspectRatio,
      transition: preset.transition,
      crossfadeSec: preset.crossfadeSec,
      bgmVolumePct: preset.bgmVolumePct
    });
  };

  return {
    bgmVolumePct: memory.bgmVolumePct ?? 45,
    setBgmVolumePct: (bgmVolumePct: number) => updateComposerSettings({ bgmVolumePct }),
    transition: (memory.transition ?? 'fade') as TransitionOption,
    setTransition: (transition: TransitionOption) => updateComposerSettings({ transition }),
    crossfadeSec: memory.crossfadeSec ?? 0.6,
    setCrossfadeSec: (crossfadeSec: number) => updateComposerSettings({ crossfadeSec }),
    aspectRatio: (memory.aspectRatio ?? 'original') as AspectRatioOption,
    setAspectRatio: (aspectRatio: AspectRatioOption) => updateComposerSettings({ aspectRatio }),
    secondsPerImageMode: (memory.secondsPerImageMode ?? 'auto') as SecondsPerImageMode,
    setSecondsPerImageMode: (secondsPerImageMode: SecondsPerImageMode) =>
      updateComposerSettings({ secondsPerImageMode }),
    duckBgm: memory.duckBgm ?? false,
    setDuckBgm: (duckBgm: boolean) => updateComposerSettings({ duckBgm }),
    applyExportPreset
  };
}

export type ComposeSettings = ReturnType<typeof useComposeSettings>;
