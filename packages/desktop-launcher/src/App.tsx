import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  commitSavedExtensionId,
  createExtensionIdDraftState,
  ExtensionIdDraftState,
  reconcileSavedExtensionId,
  resetExtensionIdDraft,
  updateExtensionIdDraft
} from './extension-id-draft';

interface QuotaSnapshotEntry {
  text?: string;
  status?: string;
}

interface UsageSnapshotEntry {
  todayCount?: number;
  weekCount?: number;
}

interface ProfileQuotaSnapshot {
  profileId: string;
  updatedAt: number;
  quotas?: Record<string, QuotaSnapshotEntry>;
  usage?: Record<string, UsageSnapshotEntry>;
}

interface ProfileDashboardItem {
  id: string;
  name: string;
  created_at: number;
  running: boolean;
  running_state: 'running' | 'stopped' | 'unknown';
  data_dir: string;
  extension_installed: boolean;
  loaded_extension_path?: string | null;
  loaded_extension_version?: string | null;
  extension_version_mismatch?: boolean;
  multi_downloads_allowed: boolean;
  snapshot?: ProfileQuotaSnapshot | null;
}

interface AppSettings {
  extension_id: string;
  google_drive_sync_enabled?: boolean;
  google_drive_root?: string | null;
  move_downloads_to_workspace?: boolean;
  open_all_on_launch?: boolean;
}

interface GoogleDriveStatus {
  detected_mount: string | null;
  drive_running: boolean;
  sync_enabled: boolean;
  move_downloads: boolean;
  active_dir: string;
}

interface DashboardState {
  profiles: ProfileDashboardItem[];
  settings: AppSettings;
  native_host_registered: boolean;
  chrome_installed: boolean;
  ffmpeg_available: boolean;
  extension_dir?: string | null;
  expected_extension_version?: string | null;
  drive_status: GoogleDriveStatus;
}

interface ProfileRuntimeItem {
  id: string;
  running: boolean;
  running_state: 'running' | 'stopped' | 'unknown';
  snapshot?: ProfileQuotaSnapshot | null;
}

interface RuntimeStatus {
  profiles: ProfileRuntimeItem[];
  drive_running: boolean;
}

type ThemeMode = 'system' | 'dark' | 'light';

const THEME_STORAGE_KEY = 'gaw-theme-mode';

function loadStoredThemeMode(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'dark' || val === 'light' || val === 'system') return val;
  } catch {
    // 忽略受限环境 localStorage 异常
  }
  return 'system';
}

const TOOL_LABELS: Record<string, string> = {
  gemini: 'Gemini',
  notebooklm: 'NotebookLM',
  flow: 'Flow',
  flowmusic: 'Flow Music',
  aistudio: 'AI Studio',
  whisk: 'Whisk',
  colab: 'Colab'
};

const QUICK_LAUNCH_TOOLS: Array<{ key: string; label: string; isAll?: boolean }> = [
  { key: 'gemini', label: 'Gemini' },
  { key: 'notebooklm', label: 'NotebookLM' },
  { key: 'flow', label: 'Flow' },
  { key: 'flowmusic', label: 'Music' },
  { key: 'aistudio', label: 'AI Studio' },
  { key: 'colab', label: 'Colab' },
  { key: 'all', label: '全开', isAll: true }
];

export default function App() {
  const [profiles, setProfiles] = useState<ProfileDashboardItem[]>([]);
  const [newName, setNewName] = useState('');
  const [extIdState, setExtIdState] = useState<ExtensionIdDraftState>(() =>
    createExtensionIdDraftState('')
  );
  const [nativeReady, setNativeReady] = useState(true);
  const [chromeInstalled, setChromeInstalled] = useState(true);
  const [ffmpegAvailable, setFfmpegAvailable] = useState(true);
  const [openAllOnLaunch, setOpenAllOnLaunch] = useState(false);
  const [driveStatus, setDriveStatus] = useState<GoogleDriveStatus | null>(null);
  const [expectedExtVersion, setExpectedExtVersion] = useState<string | null>(null);
  const [expectedExtDir, setExpectedExtDir] = useState<string | null>(null);

  const [showAddProfile, setShowAddProfile] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [status, setStatus] = useState('');
  const [statusIsError, setStatusIsError] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadStoredThemeMode());

  const didInitRef = useRef(false);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    } catch {
      // 忽略存储写入异常
    }
    if (themeMode === 'system') {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = themeMode;
    }
  }, [themeMode]);

  const cycleThemeMode = () => {
    setThemeMode((prev) =>
      prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system'
    );
  };

  const themeButtonLabel =
    themeMode === 'light' ? '☀ 浅色' : themeMode === 'dark' ? '☾ 暗色' : '◐ 系统';

  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);
  const globalShortcutText = isMac ? '⌘+Shift+G' : 'Ctrl+Shift+G';
  const goToPathHint = isMac ? '⌘+Shift+G' : '地址栏';

  const report = useCallback((msg: string, isError = false) => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setStatus(msg);
    setStatusIsError(isError);
    if (!isError) {
      statusTimerRef.current = setTimeout(() => {
        setStatus('');
        statusTimerRef.current = null;
      }, 5000);
    }
  }, []);

  const init = useCallback(
    async (forceEnvRefresh = false) => {
      try {
        const state = await invoke<DashboardState>('get_dashboard_state', { forceEnvRefresh });
        setProfiles(state.profiles);
        setExtIdState((prev) =>
          reconcileSavedExtensionId(prev, state.settings.extension_id || '')
        );
        setOpenAllOnLaunch(Boolean(state.settings.open_all_on_launch));
        setNativeReady(Boolean(state.native_host_registered));
        setChromeInstalled(Boolean(state.chrome_installed));
        setFfmpegAvailable(Boolean(state.ffmpeg_available));
        setExpectedExtVersion(state.expected_extension_version ?? null);
        setExpectedExtDir(state.extension_dir ?? null);
        setDriveStatus(state.drive_status ?? null);
        if (!didInitRef.current) {
          didInitRef.current = true;
          if (!state.native_host_registered) {
            setShowAdvanced(true);
          }
        }
      } catch (err) {
        report(`初始化失败：${String(err)}`, true);
      }
    },
    [report]
  );

  const refreshRuntimeStatus = useCallback(async () => {
    try {
      const rt = await invoke<RuntimeStatus>('get_runtime_status');
      let topologyChanged = false;
      setProfiles((prev) => {
        if (prev.length !== rt.profiles.length) {
          topologyChanged = true;
          return prev;
        }
        const byId = new Map(rt.profiles.map((item) => [item.id, item]));
        for (const p of prev) {
          if (!byId.has(p.id)) {
            topologyChanged = true;
            return prev;
          }
        }
        return prev.map((p) => {
          const updated = byId.get(p.id);
          if (!updated) return p;
          return {
            ...p,
            running: updated.running,
            running_state: updated.running_state,
            snapshot: updated.snapshot ?? p.snapshot ?? null
          };
        });
      });
      if (topologyChanged) {
        void init(false);
        return;
      }
      setDriveStatus((prev) => (prev ? { ...prev, drive_running: rt.drive_running } : prev));
    } catch {
      // 后台轮询静默忽略瞬态错误，保留上次有效状态
    }
  }, [init]);

  useEffect(() => {
    void init(true);
    const onFocus = () => void refreshRuntimeStatus();
    window.addEventListener('focus', onFocus);
    const pollTimer = setInterval(() => {
      if (!document.hidden) {
        void refreshRuntimeStatus();
      }
    }, 8000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(pollTimer);
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, [init, refreshRuntimeStatus]);

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    try {
      const created = await invoke<{ id: string; name: string }>('create_profile', {
        name: trimmed
      });
      setNewName('');
      setShowAddProfile(false);
      await init();
      report(`已新建工作区：${created.name}`);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleRenameSave = async (profileId: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    try {
      const updated = await invoke<{ id: string; name: string }>('rename_profile', {
        profileId,
        newName: trimmed
      });
      setEditingId(null);
      setEditingName('');
      await init();
      report(`已重命名为：${updated.name}`);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleDelete = async (profileId: string, deleteData: boolean) => {
    try {
      const msg = await invoke<string>('delete_profile', {
        profileId,
        deleteData
      });
      setConfirmDeleteId(null);
      await init();
      report(msg);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleLaunch = async (profileId: string, targetTool?: string) => {
    try {
      const msg = await invoke<string>('launch_workspace', {
        profileId,
        targetTool: targetTool ?? null
      });
      await init();
      report(msg);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleOpenExtDir = async () => {
    try {
      const dir = await invoke<string>('open_extension_dir');
      report(`已打开扩展目录：${dir}`);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleCopyExtPath = async () => {
    try {
      const dir = await invoke<string>('get_extension_dir_path');
      await navigator.clipboard.writeText(dir);
      report(`已复制扩展路径（在文件选择框按 ${goToPathHint} 粘贴）：${dir}`);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleOpenArchiveDir = async () => {
    try {
      const dir = await invoke<string>('open_archive_dir');
      report(`已打开归档目录：${dir}`);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleBindNative = async () => {
    const targetId = extIdState.draftValue.trim();
    try {
      const msg = await invoke<string>('save_and_bind_extension', { extensionId: targetId });
      setExtIdState(commitSavedExtensionId(targetId));
      await init(true);
      report(msg);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleToggleDriveSync = async (syncEnabled: boolean, moveDownloads: boolean) => {
    try {
      const updated = await invoke<GoogleDriveStatus>('update_storage_settings', {
        googleDriveSyncEnabled: syncEnabled,
        moveDownloadsToWorkspace: moveDownloads
      });
      setDriveStatus(updated);
      if (updated.sync_enabled && updated.drive_running) {
        report(`已开启云盘同步：${updated.active_dir}`);
      } else if (updated.sync_enabled) {
        report('已开启云盘同步（请确保官方 Google Drive 桌面版已启动，未启动时暂存本地）');
      } else {
        report(`已切回本地目录：${updated.active_dir}`);
      }
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleToggleOpenAll = async (nextVal: boolean) => {
    try {
      const updated = await invoke<AppSettings>('update_launcher_preferences', {
        openAllOnLaunch: nextVal
      });
      setOpenAllOnLaunch(Boolean(updated.open_all_on_launch));
      report(nextVal ? '已开启：一键启动时自动打开四大核心工具' : '已切换为：仅打开 Gemini 首页');
    } catch (err) {
      report(String(err), true);
    }
  };

  const anyProfileNeedsExtension = profiles.some((p) => !p.extension_installed);
  const showHealthWizard = !chromeInstalled || !nativeReady || anyProfileNeedsExtension;

  const renderSnapshotPills = (p: ProfileDashboardItem) => {
    const snap = p.snapshot;
    if (!snap) {
      let emptyHint = '○ 暂无额度快照（打开工作台工具页后自动同步）';
      let emptyColor = 'var(--text-dim)';
      if (!nativeReady) {
        emptyHint = '⚠ 原生通道未绑定（请先在上方或高级设置中绑定通道）';
        emptyColor = 'var(--amber)';
      } else if (!p.extension_installed) {
        emptyHint = '⚠ 当前工作区尚未加载扩展，加载后即可自动同步额度';
        emptyColor = 'var(--amber)';
      } else if (p.running) {
        emptyHint = '● 运行中 · 等待网页采集并同步额度快照';
      }
      return (
        <div style={{ fontSize: 10, color: emptyColor, marginTop: 6 }}>{emptyHint}</div>
      );
    }
    const quotas = snap.quotas ?? {};
    const usage = snap.usage ?? {};
    const keys = Array.from(new Set([...Object.keys(quotas), ...Object.keys(usage)]));
    if (keys.length === 0) return null;

    const ageSecs = Math.max(0, Math.floor(Date.now() / 1000) - snap.updatedAt);
    const isStale = ageSecs > 3600;

    return (
      <div style={{ marginTop: 8, paddingTop: 7, borderTop: '1px solid var(--border-subtle)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {keys.map((k) => {
            const q = quotas[k];
            const u = usage[k];
            const label = TOOL_LABELS[k] || k;
            const summary = q?.text
              ? `${label}: ${q.text}`
              : `${label}: 今日 ${u?.todayCount ?? 0} 次`;
            return (
              <span
                key={k}
                style={{
                  fontSize: 10,
                  padding: '2px 7px',
                  borderRadius: 5,
                  background: q?.status === 'ok' ? 'var(--green-bg)' : 'var(--surface-2)',
                  color: q?.status === 'ok' ? 'var(--green)' : 'var(--text-muted)'
                }}
              >
                {summary}
                {u?.todayCount ? ` · 今日${u.todayCount}次` : ''}
              </span>
            );
          })}
        </div>
        {snap.updatedAt > 0 && (
          <div
            style={{
              fontSize: 10,
              color: !nativeReady || isStale ? 'var(--amber)' : 'var(--text-dim)',
              marginTop: 4
            }}
          >
            已同步于 {new Date(snap.updatedAt * 1000).toLocaleTimeString()}
            {!nativeReady
              ? ' · ⚠ 通道当前未绑定，后续无法自动更新'
              : isStale
              ? ' · 快照超过 1 小时，打开工具页可刷新'
              : ''}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="dl-root">
      {/* 顶部栏 */}
      <div className="dl-header">
        <div className="dl-title-group">
          <h2 className="dl-title">Google AI Pro 工作台</h2>
          {nativeReady ? (
            <span className="dl-badge dl-badge-ok" title="Native Messaging 通道已就绪">
              ● 通道已就绪
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setShowAdvanced(true)}
              className="dl-badge dl-badge-warn"
              title="点击展开高级配置并绑定扩展通道"
            >
              ⚠ 通道未绑定
            </button>
          )}
          <span
            className={`dl-badge ${ffmpegAvailable ? 'dl-badge-ok' : 'dl-badge-muted'}`}
            title={
              ffmpegAvailable
                ? '本机已安装 FFmpeg，支持侧边栏一键合成短视频'
                : '未检测到本机 FFmpeg，视频合成可使用 Colab AI 剪辑，或 brew install ffmpeg'
            }
          >
            {ffmpegAvailable ? '🎬 FFmpeg 就绪' : 'FFmpeg 未装'}
          </span>
          {driveStatus?.sync_enabled && (
            <button
              type="button"
              onClick={() => setShowAdvanced(true)}
              className={`dl-badge ${driveStatus.drive_running ? 'dl-badge-ok' : 'dl-badge-warn'}`}
              title={`当前归档位置：${driveStatus.active_dir}`}
            >
              {driveStatus.drive_running ? '☁ 云盘同步' : '⚠ 云盘未启动'}
            </button>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            onClick={cycleThemeMode}
            className="dl-btn dl-btn-ghost"
            aria-label="切换界面主题"
            title="切换外观主题（跟随系统 / 浅色 / 暗色）"
          >
            {themeButtonLabel}
          </button>
          <button
            type="button"
            onClick={handleOpenArchiveDir}
            className="dl-btn"
            style={{ color: 'var(--green)' }}
          >
            归档目录
          </button>
          <button
            type="button"
            onClick={() => void init(true)}
            className="dl-btn dl-btn-ghost"
            aria-label="强制刷新全量状态"
            title="强制刷新运行状态、环境健康状态与额度快照"
          >
            ↻
          </button>
        </div>
      </div>

      {/* 环境检查与一键引导卡片（全部就绪后自动隐藏） */}
      {showHealthWizard && (
        <div className="dl-health-card">
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--amber)', marginBottom: 4 }}>
            首次使用环境检查
          </div>
          {!chromeInstalled && (
            <div className="dl-health-row">
              <span style={{ color: 'var(--red)' }}>✗ 未检测到标准版 Google Chrome，请先安装</span>
            </div>
          )}
          {!nativeReady && (
            <div className="dl-health-row">
              <span style={{ color: 'var(--text)' }}>⚠ 原生通信通道尚未绑定</span>
              <button
                type="button"
                onClick={handleBindNative}
                className="dl-btn dl-btn-green dl-btn-sm"
              >
                一键绑定通道
              </button>
            </div>
          )}
          {anyProfileNeedsExtension && (
            <div className="dl-health-row" style={{ flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>
                ⚠ 有工作区尚未加载扩展（在 Chrome 打开 chrome://extensions → 开发者模式 → 加载已解压的扩展程序）
              </span>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  type="button"
                  onClick={handleCopyExtPath}
                  className="dl-btn dl-btn-sm"
                  style={{ color: 'var(--accent)' }}
                >
                  复制扩展路径
                </button>
                <button
                  type="button"
                  onClick={handleOpenExtDir}
                  className="dl-btn dl-btn-sm"
                >
                  打开扩展目录
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 主区域：一键账号启动卡片 */}
      <div style={{ flex: 1 }}>
        {profiles.map((p) => {
          const isEditing = editingId === p.id;
          const isConfirmingDelete = confirmDeleteId === p.id;
          return (
            <div key={p.id} className={`dl-card${p.running ? ' is-running' : ''}`}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  {isEditing ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="dl-input"
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleRenameSave(p.id);
                          if (e.key === 'Escape') {
                            setEditingId(null);
                            setEditingName('');
                          }
                        }}
                        autoFocus
                        style={{ flex: 1, fontSize: 13 }}
                      />
                      <button
                        type="button"
                        onClick={() => handleRenameSave(p.id)}
                        className="dl-btn dl-btn-primary"
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditingName('');
                        }}
                        className="dl-btn dl-btn-ghost"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span
                          title={`工作区 ID: ${p.id}`}
                          style={{
                            fontWeight: 600,
                            fontSize: 14,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {p.name}
                        </span>
                        {p.running && (
                          <span className="dl-badge dl-badge-ok">● 运行中</span>
                        )}
                        {p.running_state === 'unknown' && (
                          <span
                            className="dl-badge dl-badge-warn"
                            title="无法可靠检测该工作区进程状态，已禁止删除本地数据"
                          >
                            ⚠ 状态未知
                          </span>
                        )}
                        {!p.extension_installed && (
                          <button
                            type="button"
                            onClick={() => setShowAdvanced(true)}
                            className="dl-badge dl-badge-warn"
                            title="未在此工作区检测到插件，点击查看快速加载步骤"
                          >
                            待加载扩展
                          </button>
                        )}
                        {p.extension_version_mismatch && (
                          <button
                            type="button"
                            onClick={() => setShowAdvanced(true)}
                            className="dl-badge dl-badge-warn"
                            title={`工作区已加载版本 ${p.loaded_extension_version || '未知'}，与启动器内置版本 ${expectedExtVersion || '最新'} 不一致（目录：${p.loaded_extension_path || '未知'}），建议在 chrome://extensions 点击刷新`}
                          >
                            ⚠ 扩展版本不一致
                          </button>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 5 }}>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setEditingId(p.id);
                            setEditingName(p.name);
                          }}
                          className="dl-btn dl-btn-ghost dl-btn-sm"
                        >
                          重命名
                        </button>
                        {p.id !== 'default-pro' &&
                          (isConfirmingDelete ? (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="dl-btn dl-btn-ghost dl-btn-sm"
                            >
                              取消删除
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(p.id)}
                              className="dl-btn dl-btn-danger dl-btn-sm"
                            >
                              删除
                            </button>
                          ))}
                      </div>
                    </>
                  )}
                </div>

                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => handleLaunch(p.id)}
                    className={`dl-btn ${p.running ? 'dl-btn-primary' : 'dl-btn-green'}`}
                    style={{ padding: '8px 15px', fontSize: 12, flexShrink: 0 }}
                  >
                    {p.running ? '聚焦窗口' : '一键启动'}
                  </button>
                )}
              </div>

              {!isEditing && isConfirmingDelete && p.id !== 'default-pro' && (
                <div
                  style={{
                    marginTop: 9,
                    padding: '9px 10px',
                    borderRadius: 7,
                    background: 'rgba(239, 68, 68, 0.08)',
                    border: '1px solid rgba(239, 68, 68, 0.32)'
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--red)', marginBottom: 4 }}>
                    ⚠ 确认移除或删除工作区「{p.name}」
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.45, marginBottom: 6 }}>
                    <div>
                      「仅从列表移除」会保留磁盘中的登录状态与数据；「删除工作区及全部本地浏览器数据」将清空以下目录内的 Google 登录态、Cookie、已加载扩展及本地浏览器数据（操作不可撤销，日后再次使用需重新登录并加载扩展）：
                    </div>
                    <div
                      style={{
                        marginTop: 4,
                        padding: '3px 6px',
                        borderRadius: 4,
                        background: 'var(--surface-2)',
                        color: 'var(--text-dim)',
                        wordBreak: 'break-all',
                        fontFamily: 'monospace'
                      }}
                    >
                      {p.data_dir}
                    </div>
                  </div>
                  {p.running_state !== 'stopped' && (
                    <div style={{ fontSize: 10, color: 'var(--amber)', marginBottom: 6 }}>
                      {p.running_state === 'running'
                        ? '⚠ 该工作区 Chrome 正在运行，请先完全关闭窗口后再执行彻底删除。'
                        : '⚠ 当前无法确认该工作区运行状态，已禁止清空本地数据，可先选择「仅从列表移除」。'}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => handleDelete(p.id, false)}
                      className="dl-btn dl-btn-warn dl-btn-sm"
                    >
                      仅从列表移除
                    </button>
                    <button
                      type="button"
                      disabled={p.running_state !== 'stopped'}
                      onClick={() => handleDelete(p.id, true)}
                      className="dl-btn dl-btn-danger-solid dl-btn-sm"
                      title={
                        p.running_state !== 'stopped'
                          ? '需先确认关闭对应工作区 Chrome 窗口'
                          : `将删除目录：${p.data_dir}`
                      }
                    >
                      删除工作区及全部本地浏览器数据
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="dl-btn dl-btn-ghost dl-btn-sm"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}

              {!isEditing && (
                <>
                  <div className="dl-quick-tools">
                    {QUICK_LAUNCH_TOOLS.map((tool) => (
                      <button
                        key={tool.key}
                        type="button"
                        onClick={() => handleLaunch(p.id, tool.key)}
                        className={`dl-tool-pill${tool.isAll ? ' is-all' : ''}`}
                        title={
                          tool.isAll
                            ? `在该工作区一次性打开 Gemini / NotebookLM / Flow / Flow Music`
                            : `在该工作区直达 ${tool.label}`
                        }
                      >
                        ↗ {tool.label}
                      </button>
                    ))}
                  </div>
                  {renderSnapshotPills(p)}
                </>
              )}
            </div>
          );
        })}

        {/* 底部渐进式操作栏 */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginTop: 6
          }}
        >
          <button
            type="button"
            onClick={() => setShowAddProfile((v) => !v)}
            className={`dl-btn ${showAddProfile ? 'dl-btn-primary' : 'dl-btn-ghost'}`}
          >
            {showAddProfile ? '收起新建' : '+ 新建账号'}
          </button>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="dl-btn dl-btn-ghost"
          >
            {showAdvanced ? '收起设置 ▴' : '首次配置 / 高级 ▾'}
          </button>
        </div>

        {showAddProfile && (
          <div className="dl-card" style={{ marginTop: 8, padding: 10 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="dl-input"
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCreate();
                  if (e.key === 'Escape') {
                    setShowAddProfile(false);
                    setNewName('');
                  }
                }}
                placeholder="输入新账号工作区名称（如：副号 / 团队号）"
                style={{ flex: 1 }}
              />
              <button type="button" onClick={handleCreate} className="dl-btn dl-btn-primary">
                创建
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddProfile(false);
                  setNewName('');
                }}
                className="dl-btn dl-btn-ghost"
              >
                取消
              </button>
            </div>
          </div>
        )}

        {showAdvanced && (
          <div className="dl-card" style={{ marginTop: 8, padding: 11 }}>
            <div style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, marginBottom: 8 }}>
              扩展加载与原生通道绑定
            </div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <button
                type="button"
                onClick={handleOpenExtDir}
                className="dl-btn"
                style={{ flex: 1 }}
              >
                打开扩展目录
              </button>
              <button
                type="button"
                onClick={handleCopyExtPath}
                className="dl-btn"
                style={{ flex: 1, color: 'var(--accent)' }}
              >
                复制扩展路径
              </button>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="dl-input"
                value={extIdState.draftValue}
                onChange={(e) =>
                  setExtIdState((prev) => updateExtensionIdDraft(prev, e.target.value))
                }
                placeholder="32 位扩展 ID（已预设固定 ID）"
                style={{ flex: 1, fontSize: 11 }}
              />
              {extIdState.dirty && (
                <button
                  type="button"
                  onClick={() => setExtIdState((prev) => resetExtensionIdDraft(prev))}
                  className="dl-btn dl-btn-ghost"
                  title="放弃当前修改并恢复已保存的扩展 ID"
                >
                  恢复
                </button>
              )}
              <button type="button" onClick={handleBindNative} className="dl-btn dl-btn-green">
                绑定通道
              </button>
            </div>
            {extIdState.dirty && (
              <div style={{ fontSize: 10, color: 'var(--amber)', marginTop: 4 }}>
                当前扩展 ID 有未保存修改（自动刷新不会覆盖输入，点击「绑定通道」保存并生效）
              </div>
            )}
            <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 7, lineHeight: 1.4 }}>
              提示：Chrome 137+ 首次在新工作区使用时，打开 chrome://extensions → 开发者模式 → 加载已解压的扩展程序（在文件窗按 {goToPathHint} 粘贴复制的路径）即可在当前工作区目录持续生效（删除该工作区本地数据后需重新加载）。
            </div>
            {(expectedExtVersion || expectedExtDir) && (
              <div
                style={{
                  fontSize: 10,
                  color: 'var(--text-dim)',
                  marginTop: 5,
                  lineHeight: 1.4,
                  wordBreak: 'break-all'
                }}
              >
                {expectedExtVersion ? `当前扩展版本：${expectedExtVersion}` : ''}
                {expectedExtVersion && expectedExtDir ? ' · ' : ''}
                {expectedExtDir ? `推荐加载目录：${expectedExtDir}` : ''}
              </div>
            )}

            <div
              style={{
                marginTop: 10,
                paddingTop: 10,
                borderTop: '1px solid var(--border-subtle)'
              }}
            >
              <div style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, marginBottom: 6 }}>
                启动偏好
              </div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: 'var(--text)',
                  cursor: 'pointer'
                }}
              >
                <input
                  type="checkbox"
                  checked={openAllOnLaunch}
                  onChange={(e) => void handleToggleOpenAll(e.target.checked)}
                />
                <span>一键启动时自动打开四大核心工具（Gemini / NotebookLM / Flow / Flow Music）</span>
              </label>
            </div>

            <div
              style={{
                marginTop: 10,
                paddingTop: 10,
                borderTop: '1px solid var(--border-subtle)'
              }}
            >
              <div style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, marginBottom: 6 }}>
                Google 云盘自动同步
              </div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: 'var(--text)',
                  cursor: 'pointer',
                  marginBottom: 5
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(driveStatus?.sync_enabled)}
                  onChange={(e) =>
                    void handleToggleDriveSync(
                      e.target.checked,
                      Boolean(driveStatus?.move_downloads)
                    )
                  }
                />
                <span>同步归档与下载素材到 Google 云盘</span>
              </label>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  marginBottom: 6
                }}
              >
                <input
                  type="checkbox"
                  disabled={!driveStatus?.sync_enabled}
                  checked={Boolean(driveStatus?.move_downloads)}
                  onChange={(e) =>
                    void handleToggleDriveSync(
                      Boolean(driveStatus?.sync_enabled),
                      e.target.checked
                    )
                  }
                />
                <span>同步后移出浏览器“下载”目录（避免双份占用）</span>
              </label>
              {driveStatus && (
                <div style={{ fontSize: 10, color: 'var(--text-dim)', lineHeight: 1.45, wordBreak: 'break-all' }}>
                  <div>
                    云盘状态：
                    {driveStatus.drive_running
                      ? '运行中（已连接桌面端）'
                      : driveStatus.detected_mount
                      ? '检测到历史挂载，桌面端当前未运行'
                      : '未检测到官方 Google Drive 桌面端'}
                  </div>
                  <div>当前目录：{driveStatus.active_dir}</div>
                </div>
              )}
            </div>
          </div>
        )}

        {status && (
          <div className={`dl-status-bar${statusIsError ? ' is-error' : ''}`}>
            <span>{status}</span>
            <button
              type="button"
              onClick={() => setStatus('')}
              className="dl-btn dl-btn-ghost dl-btn-sm"
            >
              ×
            </button>
          </div>
        )}
      </div>

      <div style={{ marginTop: 12, fontSize: 10, color: 'var(--text-dim)', textAlign: 'center' }}>
        {globalShortcutText} 随时呼出 · 关闭窗口将最小化到顶部菜单栏
      </div>
    </div>
  );
}