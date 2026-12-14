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
import { AdvancedSettingsCard } from './components/AdvancedSettingsCard';
import { DoctorPanel } from './components/DoctorPanel';
import { HealthWizardCard } from './components/HealthWizardCard';
import { ProfileCard } from './components/ProfileCard';
import {
  AppSettings,
  DashboardState,
  DoctorReport,
  GoogleDriveStatus,
  McpConfigSnippet,
  ProfileDashboardItem,
  RuntimeStatus,
  ThemeMode
} from './types';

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
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [doctorLoading, setDoctorLoading] = useState(false);
  const [doctorReport, setDoctorReport] = useState<DoctorReport | null>(null);
  const [mcpSnippet, setMcpSnippet] = useState<McpConfigSnippet | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [status, setStatus] = useState('');
  const [statusIsError, setStatusIsError] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadStoredThemeMode());

  const didInitRef = useRef(false);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const needsExtCheckRef = useRef(false);
  needsExtCheckRef.current = profiles.some(
    (p) => !p.extension_installed || Boolean(p.extension_version_mismatch)
  );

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

  const report = useCallback((msg: string, isError = false, sticky = false) => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setStatus(msg);
    setStatusIsError(isError);
    if (!isError && !sticky) {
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
    const onFocus = () => {
      if (needsExtCheckRef.current) {
        void init(false);
      } else {
        void refreshRuntimeStatus();
      }
    };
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
      // 手动加载扩展的步骤较长，保留在状态栏直到用户关闭
      const needsManualLoad = profiles.some((p) => p.id === profileId && !p.extension_installed);
      report(msg, false, needsManualLoad);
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
      setMcpSnippet(null);
      report(msg);
    } catch (err) {
      report(String(err), true);
    }
  };

  const handleLoadMcpSnippet = useCallback(async () => {
    try {
      const snippet = await invoke<McpConfigSnippet>('get_mcp_config_snippet');
      setMcpSnippet(snippet);
    } catch (err) {
      report(`获取 MCP 配置失败：${String(err)}`, true);
    }
  }, [report]);

  useEffect(() => {
    if (!showAdvanced || mcpSnippet) return;
    void handleLoadMcpSnippet();
  }, [handleLoadMcpSnippet, mcpSnippet, showAdvanced]);

  const handleCopyMcpSnippet = async () => {
    if (!mcpSnippet) return;
    try {
      await navigator.clipboard.writeText(mcpSnippet.jsonSnippet);
      report('已复制本地 MCP Server 配置 JSON');
    } catch {
      report('剪贴板写入失败，请手动复制配置片段', true);
    }
  };

  const handleRunDoctor = async () => {
    setDoctorOpen(true);
    setDoctorLoading(true);
    try {
      const res = await invoke<DoctorReport>('run_workspace_doctor');
      setDoctorReport(res);
      if (res.summary.errorCount > 0) {
        report(
          `体检发现 ${res.summary.errorCount} 项异常、${res.summary.warnCount} 项警告`,
          true
        );
      } else if (res.summary.warnCount > 0) {
        report(`体检完成：${res.summary.okCount} 项正常，${res.summary.warnCount} 项警告`);
      } else {
        report(`体检全部通过（${res.summary.okCount} 项正常）`);
      }
    } catch (err) {
      report(`执行体检失败：${String(err)}`, true);
    } finally {
      setDoctorLoading(false);
    }
  };

  const handleCopyDoctorReport = async () => {
    if (!doctorReport) return;
    try {
      await navigator.clipboard.writeText(doctorReport.markdownReport);
      report('已复制脱敏体检报告（Markdown）');
    } catch {
      report('剪贴板写入失败，请手动复制', true);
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
            onClick={() => {
              if (doctorOpen && doctorReport) {
                setDoctorOpen(false);
              } else {
                void handleRunDoctor();
              }
            }}
            className={`dl-btn ${doctorOpen ? 'dl-btn-primary' : 'dl-btn-ghost'}`}
            title="运行全链路环境体检（支持一键复制脱敏报告）"
          >
            🩺 体检
          </button>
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
        <HealthWizardCard
          chromeInstalled={chromeInstalled}
          nativeReady={nativeReady}
          anyProfileNeedsExtension={anyProfileNeedsExtension}
          onBindNative={handleBindNative}
          onCopyExtPath={handleCopyExtPath}
          onOpenExtDir={handleOpenExtDir}
        />
      )}

      {doctorOpen && (
        <DoctorPanel
          report={doctorReport}
          loading={doctorLoading}
          onRefresh={() => void handleRunDoctor()}
          onCopyReport={() => void handleCopyDoctorReport()}
          onClose={() => setDoctorOpen(false)}
        />
      )}

      {/* 主区域：一键账号启动卡片 */}
      <div style={{ flex: 1 }}>
        {profiles.map((p) => (
          <ProfileCard
            key={p.id}
            profile={p}
            nativeReady={nativeReady}
            expectedExtVersion={expectedExtVersion}
            isEditing={editingId === p.id}
            editingName={editingName}
            isConfirmingDelete={confirmDeleteId === p.id}
            onEditingNameChange={setEditingName}
            onStartEdit={() => {
              setConfirmDeleteId(null);
              setEditingId(p.id);
              setEditingName(p.name);
            }}
            onCancelEdit={() => {
              setEditingId(null);
              setEditingName('');
            }}
            onSaveRename={() => void handleRenameSave(p.id)}
            onRequestDelete={() => setConfirmDeleteId(p.id)}
            onCancelDelete={() => setConfirmDeleteId(null)}
            onConfirmDelete={(deleteData) => void handleDelete(p.id, deleteData)}
            onOpenAdvanced={() => setShowAdvanced(true)}
            onLaunch={(toolKey) => void handleLaunch(p.id, toolKey)}
          />
        ))}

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
          <AdvancedSettingsCard
            extIdState={extIdState}
            goToPathHint={goToPathHint}
            expectedExtVersion={expectedExtVersion}
            expectedExtDir={expectedExtDir}
            openAllOnLaunch={openAllOnLaunch}
            driveStatus={driveStatus}
            mcpSnippet={mcpSnippet}
            onOpenExtDir={() => void handleOpenExtDir()}
            onCopyExtPath={() => void handleCopyExtPath()}
            onExtIdDraftChange={(val) =>
              setExtIdState((prev) => updateExtensionIdDraft(prev, val))
            }
            onResetExtIdDraft={() => setExtIdState((prev) => resetExtensionIdDraft(prev))}
            onBindNative={() => void handleBindNative()}
            onToggleOpenAll={(nextVal) => void handleToggleOpenAll(nextVal)}
            onToggleDriveSync={(syncEnabled, moveDownloads) =>
              void handleToggleDriveSync(syncEnabled, moveDownloads)
            }
            onLoadMcpSnippet={() => void handleLoadMcpSnippet()}
            onCopyMcpSnippet={() => void handleCopyMcpSnippet()}
          />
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