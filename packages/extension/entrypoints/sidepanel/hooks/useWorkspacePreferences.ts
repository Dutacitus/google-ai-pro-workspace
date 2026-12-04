import { useEffect, useState } from 'react';
import { DirectPromptLang, ThemeMode } from '@workspace/shared';

function persist(values: Record<string, unknown>) {
  chrome.storage.local.set(values);
}

/** 用户偏好项；`save*` 同时更新界面状态并写入 chrome.storage.local */
export function useWorkspacePreferences() {
  const [lowCreditThreshold, setLowCreditThreshold] = useState(200);
  const [autoOrganizeDownloads, setAutoOrganizeDownloads] = useState(true);
  const [autoSubmitOnDispatch, setAutoSubmitOnDispatch] = useState(false);
  const [floatingDockEnabled, setFloatingDockEnabled] = useState(true);
  const [themeMode, setThemeMode] = useState<ThemeMode>('system');
  const [directPromptLang, setDirectPromptLang] = useState<DirectPromptLang>('zh');

  useEffect(() => {
    if (themeMode === 'system') {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = themeMode;
    }
  }, [themeMode]);

  return {
    lowCreditThreshold,
    setLowCreditThreshold,
    autoOrganizeDownloads,
    setAutoOrganizeDownloads,
    autoSubmitOnDispatch,
    setAutoSubmitOnDispatch,
    floatingDockEnabled,
    setFloatingDockEnabled,
    themeMode,
    setThemeMode,
    directPromptLang,
    setDirectPromptLang,
    saveLowCreditThreshold: (value: number) => {
      setLowCreditThreshold(value);
      persist({ lowCreditThreshold: value });
    },
    saveAutoOrganizeDownloads: (value: boolean) => {
      setAutoOrganizeDownloads(value);
      persist({ autoOrganizeDownloads: value });
    },
    saveAutoSubmitOnDispatch: (value: boolean) => {
      setAutoSubmitOnDispatch(value);
      persist({ autoSubmitOnDispatch: value });
    },
    saveFloatingDockEnabled: (value: boolean) => {
      setFloatingDockEnabled(value);
      persist({ floatingDockEnabled: value });
    },
    saveThemeMode: (value: ThemeMode) => {
      setThemeMode(value);
      persist({ themeMode: value });
    },
    saveDirectPromptLang: (value: DirectPromptLang) => {
      setDirectPromptLang(value);
      persist({ directPromptLang: value });
    }
  };
}

export type WorkspacePreferences = ReturnType<typeof useWorkspacePreferences>;
