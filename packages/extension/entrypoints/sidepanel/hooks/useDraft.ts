import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToastAction } from './useToast';

interface ArchiveTitleBinding {
  archiveTitle: string;
  setArchiveTitle: (title: string) => void;
}

/** 中转站草稿：输入防抖落盘、侧栏关闭时立即刷盘、清空可撤销 */
export function useDraft(
  showToast: (msg: string, isError?: boolean, action?: ToastAction) => void
) {
  const [draft, setDraft] = useState('');
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const lastClearedRef = useRef<{ draft: string; archiveTitle: string } | null>(null);

  const cancelPendingSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    dirtyRef.current = false;
  }, []);

  const flushDraftNow = useCallback(() => {
    const dirty = dirtyRef.current;
    cancelPendingSave();
    if (!dirty) return;
    try {
      chrome.storage.local.set({ draftPrompt: draftRef.current });
    } catch {
      // 忽略退出期间存储写入失败
    }
  }, [cancelPendingSave]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraftNow();
    };
    window.addEventListener('pagehide', flushDraftNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushDraftNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushDraftNow();
    };
  }, [flushDraftNow]);

  const handleDraftChange = (value: string) => {
    setDraft(value);
    cancelPendingSave();
    dirtyRef.current = true;
    saveTimerRef.current = setTimeout(() => {
      dirtyRef.current = false;
      chrome.storage.local.set({ draftPrompt: value });
    }, 250);
  };

  /** 立即替换草稿并落盘 */
  const persistDraft = (value: string) => {
    cancelPendingSave();
    setDraft(value);
    chrome.storage.local.set({ draftPrompt: value });
  };

  const clearDraft = ({ archiveTitle, setArchiveTitle }: ArchiveTitleBinding) => {
    if (draft.trim()) {
      lastClearedRef.current = { draft, archiveTitle };
      showToast('已清空草稿', false, {
        label: '撤销',
        onClick: () => {
          const saved = lastClearedRef.current;
          if (!saved) return;
          persistDraft(saved.draft);
          setArchiveTitle(saved.archiveTitle);
          lastClearedRef.current = null;
        }
      });
    }
    setArchiveTitle('');
    persistDraft('');
  };

  return { draft, setDraft, draftRef, handleDraftChange, persistDraft, clearDraft };
}
