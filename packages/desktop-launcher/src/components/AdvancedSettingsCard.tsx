import { ExtensionIdDraftState } from '../extension-id-draft';
import { GoogleDriveStatus, McpConfigSnippet } from '../types';

interface AdvancedSettingsCardProps {
  extIdState: ExtensionIdDraftState;
  goToPathHint: string;
  expectedExtVersion: string | null;
  expectedExtDir: string | null;
  openAllOnLaunch: boolean;
  driveStatus: GoogleDriveStatus | null;
  mcpSnippet?: McpConfigSnippet | null;
  onOpenExtDir: () => void;
  onCopyExtPath: () => void;
  onExtIdDraftChange: (value: string) => void;
  onResetExtIdDraft: () => void;
  onBindNative: () => void;
  onToggleOpenAll: (nextVal: boolean) => void;
  onToggleDriveSync: (syncEnabled: boolean, moveDownloads: boolean) => void;
  onLoadMcpSnippet?: () => void;
  onCopyMcpSnippet?: () => void;
}

export function AdvancedSettingsCard({
  extIdState,
  goToPathHint,
  expectedExtVersion,
  expectedExtDir,
  openAllOnLaunch,
  driveStatus,
  mcpSnippet,
  onOpenExtDir,
  onCopyExtPath,
  onExtIdDraftChange,
  onResetExtIdDraft,
  onBindNative,
  onToggleOpenAll,
  onToggleDriveSync,
  onLoadMcpSnippet,
  onCopyMcpSnippet
}: AdvancedSettingsCardProps) {
  return (
    <div className="dl-card" style={{ marginTop: 8, padding: 11 }}>
      <div style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, marginBottom: 8 }}>
        扩展加载与原生通道绑定
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
        <button type="button" onClick={onOpenExtDir} className="dl-btn" style={{ flex: 1 }}>
          打开扩展目录
        </button>
        <button
          type="button"
          onClick={onCopyExtPath}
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
          onChange={(e) => onExtIdDraftChange(e.target.value)}
          placeholder="32 位扩展 ID（已预设固定 ID）"
          style={{ flex: 1, fontSize: 11 }}
        />
        {extIdState.dirty && (
          <button
            type="button"
            onClick={onResetExtIdDraft}
            className="dl-btn dl-btn-ghost"
            title="放弃当前修改并恢复已保存的扩展 ID"
          >
            恢复
          </button>
        )}
        <button type="button" onClick={onBindNative} className="dl-btn dl-btn-green">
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
            onChange={(e) => onToggleOpenAll(e.target.checked)}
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
              onToggleDriveSync(e.target.checked, Boolean(driveStatus?.move_downloads))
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
              onToggleDriveSync(Boolean(driveStatus?.sync_enabled), e.target.checked)
            }
          />
          <span>同步后移出浏览器“下载”目录（避免双份占用）</span>
        </label>
        {driveStatus && (
          <div
            style={{
              fontSize: 10,
              color: 'var(--text-dim)',
              lineHeight: 1.45,
              wordBreak: 'break-all'
            }}
          >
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

      {/* 本地 MCP Server（供外部 Agent 接入） */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginTop: 10 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: 6
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent)' }}>
            本地 MCP Server（stdio）
          </span>
          <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
            {mcpSnippet && (
              <span
                className={`dl-badge ${mcpSnippet.binaryExists ? 'dl-badge-ok' : 'dl-badge-warn'}`}
              >
                {mcpSnippet.binaryExists ? '可执行文件就绪' : '待绑定/构建'}
              </span>
            )}
            {onLoadMcpSnippet && (
              <button
                type="button"
                onClick={onLoadMcpSnippet}
                className="dl-btn dl-btn-sm dl-btn-ghost"
              >
                刷新配置
              </button>
            )}
            {mcpSnippet && onCopyMcpSnippet && (
              <button
                type="button"
                onClick={onCopyMcpSnippet}
                className="dl-btn dl-btn-sm dl-btn-primary"
              >
                复制 MCP 配置
              </button>
            )}
          </div>
        </div>
        {mcpSnippet ? (
          <>
            <div style={{ fontSize: 10, color: 'var(--text-dim)', marginBottom: 6 }}>
              {mcpSnippet.note}
            </div>
            <pre className="dl-mcp-pre">{mcpSnippet.jsonSnippet}</pre>
          </>
        ) : (
          <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
            正在生成 Claude Desktop / Cursor / Codex stdio MCP 配置片段…
          </div>
        )}
      </div>
    </div>
  );
}
