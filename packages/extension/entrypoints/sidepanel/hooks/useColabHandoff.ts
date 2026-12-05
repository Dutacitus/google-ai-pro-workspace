import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActionResult,
  ColabComposePlan,
  ColabHandoffResult,
  ColabStatusResult,
  ExtensionMessage,
  NativeActionResult,
  ToolId
} from '@workspace/shared';
import { DRIVE_COPY_TIMEOUT_MS } from '../lib/ext-message';

export const COLAB_WATCH_KEY = 'colabWatch';
export const COLAB_WATCH_INTERVAL_MS = 15_000;
const COLAB_WATCH_TTL_MS = 3 * 60 * 60 * 1000;
export const COLAB_LINK_POLL_MS = 2000;
const COLAB_LINK_ATTEMPTS = 10;

export interface ColabNotice {
  project: string;
  message: string;
  playFilename?: string;
}

/** 打开 Colab 之后盯着云盘项目目录，等新成片同步回本机 */
interface ColabWatch {
  project: string;
  known: string[];
  until: number;
}

interface UseColabHandoffOptions {
  currentProjectRef: React.MutableRefObject<string>;
  sendExtMessage: <T extends ActionResult = ActionResult>(
    msg: ExtensionMessage,
    timeoutMs?: number
  ) => Promise<T>;
  setIsWorking: (working: boolean) => void;
  switchTool: (toolId: ToolId) => void;
  showToast: (msg: string, isError?: boolean, action?: { label: string; onClick: () => void }) => void;
  openArchiveFile: (project: string, filename: string) => void;
  refreshProjectMedia: (project: string) => Promise<unknown>;
}

const isWatch = (value: unknown): value is ColabWatch => {
  const watch = value as ColabWatch | undefined;
  return Boolean(
    watch && typeof watch.project === 'string' && Array.isArray(watch.known) && watch.until > Date.now()
  );
};

export function useColabHandoff({
  currentProjectRef,
  sendExtMessage,
  setIsWorking,
  switchTool,
  showToast,
  openArchiveFile,
  refreshProjectMedia
}: UseColabHandoffOptions) {
  const [colabNotice, setColabNotice] = useState<ColabNotice | null>(null);
  const [watch, setWatch] = useState<ColabWatch | null>(null);
  const handoffSeqRef = useRef(0);

  const persistWatch = useCallback((next: ColabWatch | null) => {
    setWatch(next);
    void chrome.storage.local.set({ [COLAB_WATCH_KEY]: next });
  }, []);

  useEffect(() => {
    chrome.storage.local.get(COLAB_WATCH_KEY, (res) => {
      const stored = res?.[COLAB_WATCH_KEY];
      if (isWatch(stored)) setWatch((current) => current ?? stored);
    });
    return () => {
      handoffSeqRef.current += 1;
    };
  }, []);

  const fetchStatus = useCallback(
    (project: string) =>
      sendExtMessage<NativeActionResult<ColabStatusResult>>({
        type: 'NATIVE_GET_COLAB_STATUS',
        payload: { project }
      }),
    [sendExtMessage]
  );

  useEffect(() => {
    if (!watch) return;
    let busy = false;
    let cancelled = false;
    const check = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      if (Date.now() > watch.until) {
        persistWatch(null);
        return;
      }
      busy = true;
      const res = await fetchStatus(watch.project);
      busy = false;
      if (cancelled || !res.ok) return;
      const fresh = (res.data?.outputs ?? []).filter((o) => !watch.known.includes(o.filename));
      if (fresh.length === 0) return;
      const { filename } = fresh[0];
      const message = `Colab 成片已同步到本地：${filename}`;
      persistWatch({ ...watch, known: [...watch.known, ...fresh.map((o) => o.filename)] });
      setColabNotice({ project: watch.project, message, playFilename: filename });
      showToast(message, false, {
        label: '▶ 播放',
        onClick: () => openArchiveFile(watch.project, filename)
      });
      if (currentProjectRef.current === watch.project) void refreshProjectMedia(watch.project);
    };
    const onWake = () => void check();
    const timer = setInterval(onWake, COLAB_WATCH_INTERVAL_MS);
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [watch, fetchStatus, persistWatch, showToast, openArchiveFile, currentProjectRef, refreshProjectMedia]);

  const openNotebook = useCallback(
    async (url: string) => {
      const res = await sendExtMessage({ type: 'OPEN_TOOL_URL', payload: { url, reload: true } });
      if (!res.ok) showToast(res.message, true);
      return res.ok;
    },
    [sendExtMessage, showToast]
  );

  /** 新笔记本要等云盘上传几秒后才有链接 */
  const waitForNotebookUrl = useCallback(
    async (project: string, seq: number) => {
      for (let attempt = 0; attempt < COLAB_LINK_ATTEMPTS; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, COLAB_LINK_POLL_MS));
        if (seq !== handoffSeqRef.current) return undefined;
        const res = await fetchStatus(project);
        if (!res.ok) return undefined;
        if (res.data?.notebookUrl) return res.data.notebookUrl;
      }
      return undefined;
    },
    [fetchStatus]
  );

  const handleOpenColabComposer = useCallback(
    async (plan?: ColabComposePlan) => {
      const project = currentProjectRef.current;
      const seq = ++handoffSeqRef.current;
      setIsWorking(true);
      setColabNotice(null);
      showToast(`正在准备「${project}」的 Colab 剪辑…`);
      const res = await sendExtMessage<NativeActionResult<ColabHandoffResult>>(
        {
          type: 'NATIVE_EXPORT_COLAB_NOTEBOOK',
          payload: { project, plan, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }
        },
        DRIVE_COPY_TIMEOUT_MS
      );
      setIsWorking(false);
      if (!res.ok) {
        switchTool('colab');
        showToast(`已打开 Colab（导出模板失败：${res.message}）`, true);
        return;
      }
      // 下一步操作说明较长，常驻在素材页而不是几秒就消失的提示里
      const planIgnored = Boolean(plan) && !res.data?.planApplied;
      const base = planIgnored
        ? `${res.message}。注意：桌面端版本较旧，笔记本没有带上工作台列表，请更新桌面端`
        : res.message;
      const note = (suffix: string) => setColabNotice({ project, message: `${base}${suffix}` });

      if (res.data?.driveReady === false) {
        switchTool('colab');
        note('');
        showToast('已打开 Colab，下一步见「素材/合成」页顶部说明');
        const revealed = await sendExtMessage({
          type: 'NATIVE_REVEAL_ARCHIVE_FILE',
          payload: { filename: res.data.filename }
        });
        if (!revealed.ok) showToast(revealed.message, true);
        return;
      }

      // 旧版原生宿主没有成片列表与直达链接
      const supportsStatus = res.data?.outputs !== undefined;
      if (supportsStatus) {
        persistWatch({
          project,
          known: res.data!.outputs!.map((o) => o.filename),
          until: Date.now() + COLAB_WATCH_TTL_MS
        });
      }
      let url = res.data?.notebookUrl;
      if (!url && supportsStatus) {
        note('。正在等待云盘分配笔记本链接…');
        url = await waitForNotebookUrl(project, seq);
        if (seq !== handoffSeqRef.current) return;
      }
      if (url && (await openNotebook(url))) {
        note('。已打开笔记本，点「全部运行」即可；成片同步回本机后这里会提示');
        showToast('已打开 Colab 笔记本，点「全部运行」');
        return;
      }
      switchTool('colab');
      note(
        supportsStatus
          ? '。暂时拿不到直达链接：请在 Google 云盘中用 Colab 打开它（云盘同步完成后再点一次可直达）'
          : '。请在 Google 云盘中用 Colab 打开它'
      );
      showToast('已打开 Colab，下一步见「素材/合成」页顶部说明');
    },
    [
      currentProjectRef,
      openNotebook,
      persistWatch,
      sendExtMessage,
      setIsWorking,
      showToast,
      switchTool,
      waitForNotebookUrl
    ]
  );

  const handleSaveColabPlan = useCallback(
    async (project: string, plan: ColabComposePlan) => {
      const res = await sendExtMessage(
        { type: 'NATIVE_SAVE_COLAB_PLAN', payload: { project, plan } },
        DRIVE_COPY_TIMEOUT_MS
      );
      // 旧版原生宿主不认识该指令，保持安静
      if (!res.ok && res.message.includes('Colab 计划')) showToast(res.message, true);
    },
    [sendExtMessage, showToast]
  );

  const dismissColabNotice = useCallback(() => setColabNotice(null), []);

  return { colabNotice, dismissColabNotice, handleOpenColabComposer, handleSaveColabPlan };
}
