import { useEffect, useMemo, useState } from 'react';
import {
  BUILTIN_COMPOSE_PRESETS,
  ComposeExportPreset,
  sanitizeCustomComposePresets
} from '../media-helpers';

type PresetParams = Pick<
  ComposeExportPreset,
  'aspectRatio' | 'transition' | 'crossfadeSec' | 'bgmVolumePct'
>;

/** 内置 + 自定义导出预设，与 chrome.storage.local 双向同步 */
export function useComposePresets() {
  const [customPresets, setCustomPresets] = useState<ComposeExportPreset[]>([]);

  useEffect(() => {
    try {
      chrome?.storage?.local?.get?.('composeExportPresets', (res) => {
        if (res?.composeExportPresets) {
          setCustomPresets(sanitizeCustomComposePresets(res.composeExportPresets));
        }
      });
    } catch {
      // 忽略测试环境无 chrome.storage 的情况
    }
    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName?: string
    ) => {
      if (areaName && areaName !== 'local') return;
      if ('composeExportPresets' in changes) {
        setCustomPresets(sanitizeCustomComposePresets(changes.composeExportPresets?.newValue));
      }
    };
    try {
      chrome?.storage?.onChanged?.addListener?.(onStorageChange);
    } catch {
      // 忽略测试环境无 chrome.storage.onChanged 的情况
    }
    return () => {
      try {
        chrome?.storage?.onChanged?.removeListener?.(onStorageChange);
      } catch {
        // 忽略清理期间受限情况
      }
    };
  }, []);

  const allComposePresets = useMemo(
    () => [...BUILTIN_COMPOSE_PRESETS, ...customPresets],
    [customPresets]
  );

  const persist = (next: ComposeExportPreset[]) => {
    setCustomPresets(next);
    try {
      chrome?.storage?.local?.set?.({ composeExportPresets: next });
    } catch {
      // 忽略受限环境写入
    }
  };

  const saveCustomPreset = (rawName: string, params: PresetParams): boolean => {
    const name = rawName.trim().slice(0, 30);
    if (!name) return false;
    const entry: ComposeExportPreset = {
      id: `custom-preset-${Date.now()}`,
      name,
      aspectRatio: params.aspectRatio,
      transition: params.transition,
      crossfadeSec: params.crossfadeSec,
      bgmVolumePct: params.bgmVolumePct,
      isCustom: true
    };
    persist([entry, ...customPresets.filter((p) => p.name !== name)].slice(0, 12));
    return true;
  };

  const deleteCustomPreset = (id: string) => persist(customPresets.filter((p) => p.id !== id));

  return { allComposePresets, saveCustomPreset, deleteCustomPreset };
}

export type ComposePresets = ReturnType<typeof useComposePresets>;
