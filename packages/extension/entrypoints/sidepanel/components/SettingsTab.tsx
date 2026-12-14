import { useMemo, useRef, useState } from 'react';
import {
  DEFAULT_QUICK_PRESET_TOOLS,
  DirectPromptLang,
  DoctorReport,
  MAX_BACKUP_FILE_BYTES,
  PageCompatibilityReport,
  StorageStatus,
  ThemeMode,
  ToolConfig,
  ToolId
} from '@workspace/shared';

type ChromeInternalUrl =
  | 'chrome://extensions/shortcuts'
  | 'chrome://downloads'
  | 'chrome://extensions';

interface SettingsTabProps {
  allTools: ToolConfig[];
  extensionVersion: string;
  compatReport: PageCompatibilityReport | null;
  nativeDoctorReport?: DoctorReport | null;
  lowCreditThreshold: number;
  autoOrganizeDownloads: boolean;
  autoSubmitOnDispatch: boolean;
  floatingDockEnabled: boolean;
  themeMode?: ThemeMode;
  directPromptLang?: DirectPromptLang;
  remoteUrl: string;
  storageStatus: StorageStatus | null;
  isWorking: boolean;
  onThresholdChange: (value: number) => void;
  onAutoOrganizeChange: (value: boolean) => void;
  onAutoSubmitChange: (value: boolean) => void;
  onFloatingDockChange: (value: boolean) => void;
  onThemeModeChange?: (mode: ThemeMode) => void;
  onDirectPromptLangChange?: (lang: DirectPromptLang) => void;
  onToggleToolVisibility: (toolId: ToolId) => void;
  onMoveTool: (toolId: ToolId, direction: -1 | 1) => void;
  onAddCustomTool: (
    name: string,
    url: string,
    urlPrefixes?: string[],
    supportsPromptDispatch?: boolean
  ) => void;
  onDeleteCustomTool: (toolId: ToolId) => void;
  onRemoteUrlChange: (url: string) => void;
  onSyncRules: () => void;
  onUpdateStorageSettings: (syncEnabled: boolean, moveDownloads: boolean) => void;
  onRefreshStorageStatus: () => void;
  onBackfillDrive?: () => void;
  onOpenChromeUrl: (url: ChromeInternalUrl) => void;
  onDiagnoseActiveTab: () => void;
  onRunFullDoctor?: () => void;
  onReloadExtension: () => void;
  onCopyCompatReport: () => void;
  onCopySanitizedDoctorPack?: () => void;
  onExportBackup: () => void;
  onImportBackup: (jsonText: string) => void;
  onImportRejected?: (reason: string) => void;
  pendingImportedRulesUrl?: string | null;
  onConfirmImportedRulesUrl?: () => void;
  onDismissImportedRulesUrl?: () => void;
}

export function SettingsTab({
  allTools,
  extensionVersion,
  compatReport,
  nativeDoctorReport = null,
  lowCreditThreshold,
  autoOrganizeDownloads,
  autoSubmitOnDispatch,
  floatingDockEnabled,
  themeMode = 'system',
  directPromptLang = 'zh',
  remoteUrl,
  storageStatus,
  isWorking,
  onThresholdChange,
  onAutoOrganizeChange,
  onAutoSubmitChange,
  onFloatingDockChange,
  onThemeModeChange,
  onDirectPromptLangChange,
  onToggleToolVisibility,
  onMoveTool,
  onAddCustomTool,
  onDeleteCustomTool,
  onRemoteUrlChange,
  onSyncRules,
  onUpdateStorageSettings,
  onRefreshStorageStatus,
  onBackfillDrive,
  onOpenChromeUrl,
  onDiagnoseActiveTab,
  onRunFullDoctor,
  onReloadExtension,
  onCopyCompatReport,
  onCopySanitizedDoctorPack,
  onExportBackup,
  onImportBackup,
  onImportRejected,
  pendingImportedRulesUrl,
  onConfirmImportedRulesUrl,
  onDismissImportedRulesUrl
}: SettingsTabProps) {
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
  const shortcutPrefix = isMac ? 'Option (⌥)' : 'Alt';

  const availablePresets = useMemo(
    () =>
      DEFAULT_QUICK_PRESET_TOOLS.filter(
        (preset) =>
          !allTools.some((existing) =>
            existing.urlPrefixes.some((p) => preset.urlPrefixes.includes(p))
          )
      ),
    [allTools]
  );

  const handleAdd = () => {
    if (!customName.trim() || !customUrl.trim()) return;
    onAddCustomTool(customName.trim(), customUrl.trim());
    setCustomName('');
    setCustomUrl('');
  };

  return (
    <div style={{ fontSize: 12 }}>
      {/* 0. 页面兼容性诊断与扩展版本 */}
      <div style={{ marginBottom: 11 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 6,
            marginBottom: 5
          }}
        >
          <span style={{ color: 'var(--accent)', fontWeight: 600 }}>页面兼容与全链路体检</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            <button
              type="button"
              disabled={isWorking}
              onClick={onDiagnoseActiveTab}
              className="sp-btn sp-btn-ghost sp-btn-icon"
              title="检查当前激活标签页匹配的规则、输入框与发送按钮探测情况"
            >
              检测当前页
            </button>
            {onRunFullDoctor && (
              <button
                type="button"
                disabled={isWorking}
                onClick={onRunFullDoctor}
                className="sp-btn sp-btn-solid sp-btn-icon"
                title="联动 Native Host 检查 FFmpeg、通道清单、云盘与最近日志"
              >
                🩺 全链路体检
              </button>
            )}
            <button
              type="button"
              onClick={onReloadExtension}
              className="sp-btn sp-btn-ghost sp-btn-icon"
              title="重新加载本地扩展脚本（覆盖更新磁盘文件后点此立即生效）"
            >
              ↻ 重载扩展
            </button>
          </div>
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-dim)', marginBottom: compatReport ? 6 : 0 }}>
          运行版本：{extensionVersion}
        </div>
        {compatReport && (
          <div
            className="sp-card"
            style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.5 }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 6,
                marginBottom: 4
              }}
            >
              <span
                style={{
                  fontWeight: 600,
                  color: compatReport.bestInputSummary
                    ? 'var(--green)'
                    : compatReport.contentScriptAlive
                    ? 'var(--amber)'
                    : 'var(--red)'
                }}
              >
                {compatReport.bestInputSummary
                  ? '✓ 输入框已就绪'
                  : compatReport.contentScriptAlive
                  ? '⚠ 未定位到可见输入框'
                  : '✗ 内容脚本未连接'}
              </span>
              <button
                type="button"
                onClick={onCopyCompatReport}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                复制报告
              </button>
            </div>
            <div>诊断：{compatReport.diagnosis}</div>
            <div>
              匹配工具：{compatReport.matchedToolName || '未匹配'} · 候选节点：
              {compatReport.candidates.length}
            </div>
            <div style={{ wordBreak: 'break-all', color: 'var(--text-dim)' }}>
              URL：{compatReport.url || '(无)'}
            </div>
            {compatReport.bestInputSummary && (
              <div style={{ wordBreak: 'break-all' }}>输入框：{compatReport.bestInputSummary}</div>
            )}
            {compatReport.submitButtonSummary && (
              <div style={{ wordBreak: 'break-all' }}>
                发送按钮：{compatReport.submitButtonSummary}
              </div>
            )}
            {compatReport.quotaSummary && <div>额度采集：{compatReport.quotaSummary}</div>}
            {compatReport.candidates.length > 0 && (
              <div style={{ marginTop: 4, borderTop: '1px solid var(--border)', paddingTop: 4 }}>
                {compatReport.candidates.slice(0, 4).map((c, idx) => (
                  <div key={idx} style={{ color: 'var(--text-dim)', wordBreak: 'break-all' }}>
                    {idx + 1}. {c.tag}
                    {c.contentEditable !== undefined ? `[ce=${c.contentEditable || '""'}]` : ''}
                    {c.role ? `[role=${c.role}]` : ''} ·{' '}
                    {c.visible && c.editable ? '可用' : c.reason || '不可用'}（分值 {c.score}）
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {nativeDoctorReport && (
          <div className="sp-card doctor-panel-card">
            <div className="doctor-panel-head">
              <span style={{ fontWeight: 600, color: 'var(--accent)' }}>
                Native Host 体检：正常 {nativeDoctorReport.summary.okCount} / 警告{' '}
                {nativeDoctorReport.summary.warnCount} / 异常{' '}
                {nativeDoctorReport.summary.errorCount}
              </span>
              {onCopySanitizedDoctorPack && (
                <button
                  type="button"
                  onClick={onCopySanitizedDoctorPack}
                  className="sp-btn sp-btn-primary sp-btn-icon"
                >
                  复制脱敏诊断包
                </button>
              )}
            </div>
            <div className="doctor-panel-list">
              {nativeDoctorReport.checks.map((chk) => (
                <div key={chk.id} className={`doctor-check-item is-${chk.status}`}>
                  <div style={{ fontWeight: 600 }}>
                    [{chk.status.toUpperCase()}] {chk.label}
                  </div>
                  <div style={{ color: 'var(--text-dim)' }}>{chk.summary}</div>
                  {chk.fixHint && <div className="doctor-check-hint">建议：{chk.fixHint}</div>}
                </div>
              ))}
            </div>
            {nativeDoctorReport.recentLogs.length > 0 && (
              <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 4 }}>
                已附带最近 {nativeDoctorReport.recentLogs.length} 行脱敏日志（复制诊断包查看完整内容）
              </div>
            )}
          </div>
        )}

        {!nativeDoctorReport && compatReport && onCopySanitizedDoctorPack && (
          <div style={{ marginTop: 5, display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={onCopySanitizedDoctorPack}
              className="sp-btn sp-btn-ghost sp-btn-icon"
            >
              复制脱敏诊断包
            </button>
          </div>
        )}
      </div>

      {/* 1. 快捷键与浏览器快捷入口 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginBottom: 11 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 4
          }}
        >
          <span style={{ color: 'var(--accent)', fontWeight: 600 }}>快捷键切换</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              onClick={() => onOpenChromeUrl('chrome://extensions/shortcuts')}
              className="sp-btn sp-btn-ghost sp-btn-icon"
            >
              设置快捷键
            </button>
            <button
              type="button"
              onClick={() => onOpenChromeUrl('chrome://downloads')}
              className="sp-btn sp-btn-ghost sp-btn-icon"
            >
              下载管理
            </button>
          </div>
        </div>
        <div style={{ color: 'var(--text-dim)', lineHeight: 1.5, fontSize: 11 }}>
          {shortcutPrefix}+1 Gemini · {shortcutPrefix}+2 Gemini Notebook · {shortcutPrefix}+3 Flow ·{' '}
          {shortcutPrefix}+4 Flow Music；面板内支持 {isMac ? '⌘K' : 'Ctrl+K'} 搜模板、
          {isMac ? '⌘↵' : 'Ctrl+Enter'} 派发草稿。
        </div>
      </div>

      {/* 1.5 外观主题与直发模板语言 */}
      {(onThemeModeChange || onDirectPromptLangChange) && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginBottom: 11 }}>
          {onThemeModeChange && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 6,
                marginBottom: onDirectPromptLangChange ? 8 : 0
              }}
            >
              <span style={{ color: 'var(--accent)', fontWeight: 600 }}>外观主题</span>
              <div className="theme-segment" role="radiogroup" aria-label="界面主题">
                {(
                  [
                    { value: 'system', label: '跟随系统' },
                    { value: 'dark', label: '暗色' },
                    { value: 'light', label: '浅色' }
                  ] as Array<{ value: ThemeMode; label: string }>
                ).map((opt) => {
                  const active = themeMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`theme-seg-btn${active ? ' is-active' : ''}`}
                      onClick={() => onThemeModeChange(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {onDirectPromptLangChange && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 6
              }}
            >
              <span style={{ color: 'var(--accent)', fontWeight: 600 }}>直发模板语言</span>
              <div className="theme-segment" role="radiogroup" aria-label="直发模板默认语言">
                {(
                  [
                    { value: 'zh', label: '中文（默认）' },
                    { value: 'en', label: 'EN 纯英文' }
                  ] as Array<{ value: DirectPromptLang; label: string }>
                ).map((opt) => {
                  const active = directPromptLang === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`theme-seg-btn${active ? ' is-active' : ''}`}
                      onClick={() => onDirectPromptLangChange(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Google 云盘自动同步 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginBottom: 11 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 6
          }}
        >
          <span style={{ color: 'var(--accent)', fontWeight: 600 }}>Google 云盘自动同步</span>
          <button
            type="button"
            onClick={onRefreshStorageStatus}
            className="sp-btn sp-btn-ghost sp-btn-icon"
          >
            刷新状态
          </button>
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: 'var(--text)',
            cursor: 'pointer',
            fontSize: 11,
            marginBottom: 5
          }}
        >
          <input
            type="checkbox"
            disabled={isWorking}
            checked={Boolean(storageStatus?.syncEnabled)}
            onChange={(e) =>
              onUpdateStorageSettings(
                e.target.checked,
                Boolean(storageStatus?.moveDownloads)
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
            color: 'var(--text-muted)',
            cursor: 'pointer',
            fontSize: 11,
            marginBottom: 6
          }}
        >
          <input
            type="checkbox"
            disabled={isWorking || !storageStatus?.syncEnabled}
            checked={Boolean(storageStatus?.moveDownloads)}
            onChange={(e) =>
              onUpdateStorageSettings(
                Boolean(storageStatus?.syncEnabled),
                e.target.checked
              )
            }
          />
          <span>同步后移出浏览器「下载」目录（避免双份占用）</span>
        </label>

        {storageStatus && (
          <div
            className="sp-card"
            style={{ fontSize: 10, color: 'var(--text-dim)', lineHeight: 1.45, wordBreak: 'break-all' }}
          >
            <div
              style={{
                color:
                  storageStatus.syncEnabled && !storageStatus.driveRunning
                    ? 'var(--amber)'
                    : storageStatus.driveRunning
                    ? 'var(--green)'
                    : 'var(--text-muted)'
              }}
            >
              {storageStatus.driveRunning
                ? '✓ 检测到 Google Drive 桌面版正在运行'
                : storageStatus.detectedMount
                ? '检测到历史云盘目录，但 Google Drive 桌面版未运行或未安装（素材暂存本地，启动后可补传）'
                : '未检测到 Google Drive 桌面版（请先安装并登录官方客户端以启用上云同步）'}
            </div>
            <div>当前写入目录：{storageStatus.activeDir}</div>
          </div>
        )}

        {storageStatus?.syncEnabled && onBackfillDrive && (
          <button
            type="button"
            disabled={isWorking || !storageStatus.driveRunning}
            onClick={onBackfillDrive}
            className="sp-btn"
            style={{ marginTop: 6 }}
            title="把云盘不可用期间留在本机的归档与素材复制到云盘；不删除本机文件，不覆盖云盘同名文件"
          >
            补传本地素材到云盘
          </button>
        )}
      </div>

      {/* 3. 额度预警 & 下载与派发偏好 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginBottom: 11 }}>
        <div style={{ color: 'var(--accent)', fontWeight: 600, marginBottom: 6 }}>
          额度、下载与派发偏好
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8
          }}
        >
          <span style={{ color: 'var(--text-muted)' }}>低额度橙色预警阈值</span>
          <input
            type="number"
            min={0}
            className="sp-input"
            value={lowCreditThreshold}
            onChange={(e) => onThresholdChange(Math.max(0, Number(e.target.value) || 0))}
            style={{ width: 80, padding: '4px 6px', fontSize: 11 }}
          />
        </div>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: 'var(--text-muted)',
            cursor: 'pointer',
            fontSize: 11,
            marginBottom: 6
          }}
        >
          <input
            type="checkbox"
            checked={autoOrganizeDownloads}
            onChange={(e) => onAutoOrganizeChange(e.target.checked)}
          />
          <span>Flow / Flow Music 下载素材自动按项目目录归类</span>
        </label>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: 'var(--text-muted)',
            cursor: 'pointer',
            fontSize: 11,
            marginBottom: 6
          }}
        >
          <input
            type="checkbox"
            checked={autoSubmitOnDispatch}
            onChange={(e) => onAutoSubmitChange(e.target.checked)}
          />
          <span>派发 Prompt 时自动点击发送/生成按钮（Shift+点击可单次反转）</span>
        </label>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            color: 'var(--text-muted)',
            cursor: 'pointer',
            fontSize: 11
          }}
        >
          <input
            type="checkbox"
            checked={floatingDockEnabled}
            onChange={(e) => onFloatingDockChange(e.target.checked)}
          />
          <span>在 AI 工具网页右侧显示悬浮快切胶囊（无需打开侧边栏即可秒切工具与填分镜）</span>
        </label>
      </div>

      {/* 4. 自定义工具管理 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginBottom: 11 }}>
        <div style={{ color: 'var(--accent)', fontWeight: 600, marginBottom: 6 }}>
          自定义工具排序与显隐
        </div>
        {allTools.map((tool, index) => (
          <div
            key={tool.id}
            className="sp-card"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '5px 8px',
              marginBottom: 5
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                flex: 1,
                minWidth: 0
              }}
            >
              <input
                type="checkbox"
                checked={tool.enabled !== false}
                onChange={() => onToggleToolVisibility(tool.id)}
              />
              <span
                style={{
                  color: tool.enabled !== false ? 'var(--text)' : 'var(--text-dim)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                {tool.name}
              </span>
            </label>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                aria-label={`上移工具 ${tool.name}`}
                disabled={index === 0}
                onClick={() => onMoveTool(tool.id, -1)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`下移工具 ${tool.name}`}
                disabled={index === allTools.length - 1}
                onClick={() => onMoveTool(tool.id, 1)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                ↓
              </button>
              {tool.isCustom && (
                <button
                  type="button"
                  aria-label={`删除自定义工具 ${tool.name}`}
                  onClick={() => onDeleteCustomTool(tool.id)}
                  className="sp-btn sp-btn-danger sp-btn-icon"
                >
                  删
                </button>
              )}
            </div>
          </div>
        ))}

        {availablePresets.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 10, color: 'var(--text-dim)', marginBottom: 4 }}>
              常用 AI 工具一键添加：
            </div>
            <div className="chip-row">
              {availablePresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    onAddCustomTool(
                      preset.name,
                      preset.defaultUrl,
                      preset.urlPrefixes,
                      preset.supportsPromptDispatch
                    )
                  }
                  className="preset-chip"
                >
                  + {preset.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>
          <input
            className="sp-input"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="名称（如 Perplexity）"
            style={{ width: 105, padding: '5px 7px', fontSize: 11 }}
          />
          <input
            className="sp-input"
            value={customUrl}
            onChange={(e) => setCustomUrl(e.target.value)}
            placeholder="https://..."
            style={{ flex: 1, padding: '5px 7px', fontSize: 11 }}
          />
          <button type="button" onClick={handleAdd} className="sp-btn sp-btn-green">
            添加
          </button>
        </div>
      </div>

      {/* 5. 远程规则热更新 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginBottom: 11 }}>
        <div style={{ color: 'var(--accent)', fontWeight: 600, marginBottom: 6 }}>远程规则热更新</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="sp-input"
            value={remoteUrl}
            onChange={(e) => onRemoteUrlChange(e.target.value)}
            placeholder="远程 rules.json 地址（https://...，留空用内置）"
            style={{ flex: 1, fontSize: 11 }}
          />
          <button
            type="button"
            disabled={isWorking}
            onClick={onSyncRules}
            className="sp-btn sp-btn-solid"
          >
            同步规则
          </button>
        </div>
        {pendingImportedRulesUrl && (
          <div className="sp-card" role="alert" style={{ marginTop: 6, fontSize: 11 }}>
            <div>导入的备份包含远程规则地址。仅在你信任该来源时启用：</div>
            <div style={{ wordBreak: 'break-all', color: 'var(--text-dim)', margin: '4px 0' }}>
              {pendingImportedRulesUrl}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                disabled={isWorking}
                onClick={onConfirmImportedRulesUrl}
                className="sp-btn sp-btn-solid"
              >
                信任并启用
              </button>
              <button type="button" onClick={onDismissImportedRulesUrl} className="sp-btn sp-btn-ghost">
                忽略
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 6. 配置备份与恢复 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <div style={{ color: 'var(--accent)', fontWeight: 600, marginBottom: 6 }}>
          配置备份与恢复
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" onClick={onExportBackup} className="sp-btn" style={{ flex: 1 }}>
            导出配置 JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="sp-btn"
            style={{ flex: 1 }}
          >
            导入配置 JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > MAX_BACKUP_FILE_BYTES) {
                onImportRejected?.('备份文件超过 5MB 上限，已取消导入');
              } else {
                file.text().then((txt) => onImportBackup(txt));
              }
              e.target.value = '';
            }}
          />
        </div>
      </div>
    </div>
  );
}