import { useCallback, useSyncExternalStore } from 'react';
import { ClipTrimRange } from '@workspace/shared';

export const COMPOSER_MEMORY_KEY = 'composerMemory';
const MAX_REMEMBERED_NAMES = 500;

/** 手动选定的音轨；`at`（秒）之后下载的新配乐会接管默认值 */
export interface TrackChoice {
  name: string;
  at: number;
}

export interface ProjectComposerMemory {
  videoOrder?: string[];
  videoOff?: string[];
  imageOrder?: string[];
  imageOff?: string[];
  bgm?: TrackChoice;
  voiceover?: TrackChoice;
  subtitleText?: string;
  clipTrims?: Record<string, ClipTrimRange>;
  mutedVideos?: string[];
}

export interface ComposerSettingsMemory {
  bgmVolumePct?: number;
  transition?: string;
  crossfadeSec?: number;
  aspectRatio?: string;
  secondsPerImageMode?: string;
  duckBgm?: boolean;
}

interface ComposerMemory {
  settings: ComposerSettingsMemory;
  projects: Record<string, ProjectComposerMemory>;
}

const EMPTY_PROJECT: ProjectComposerMemory = Object.freeze({});

let memory: ComposerMemory = { settings: {}, projects: {} };
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function commit(next: ComposerMemory, persist: boolean) {
  memory = next;
  if (persist) {
    try {
      void chrome.storage?.local?.set({ [COMPOSER_MEMORY_KEY]: next });
    } catch {
      // 非扩展环境下只保留在内存里
    }
  }
  for (const listener of listeners) listener();
}

export function hydrateComposerMemory(raw: unknown) {
  if (!isRecord(raw)) return;
  commit(
    {
      settings: isRecord(raw.settings) ? (raw.settings as ComposerSettingsMemory) : {},
      projects: isRecord(raw.projects)
        ? (raw.projects as Record<string, ProjectComposerMemory>)
        : {}
    },
    false
  );
}

export function resetComposerMemory() {
  commit({ settings: {}, projects: {} }, false);
}

export const readComposerSettings = () => memory.settings;
export const readProjectMemory = (project: string) => memory.projects[project] ?? EMPTY_PROJECT;

export function updateComposerSettings(patch: ComposerSettingsMemory) {
  commit({ ...memory, settings: { ...memory.settings, ...patch } }, true);
}

export function updateProjectMemory(project: string, patch: ProjectComposerMemory) {
  const next = { ...readProjectMemory(project), ...patch };
  for (const key of ['videoOrder', 'videoOff', 'imageOrder', 'imageOff', 'mutedVideos'] as const) {
    next[key] = next[key]?.slice(-MAX_REMEMBERED_NAMES);
  }
  commit({ ...memory, projects: { ...memory.projects, [project]: next } }, true);
}

export function useComposerSettingsMemory() {
  return useSyncExternalStore(subscribe, readComposerSettings);
}

export function useProjectComposerMemory(project: string) {
  const value = useSyncExternalStore(subscribe, () => readProjectMemory(project));
  const update = useCallback(
    (patch: ProjectComposerMemory) => updateProjectMemory(project, patch),
    [project]
  );
  return [value, update] as const;
}
