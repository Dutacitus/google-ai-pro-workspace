import { ProfileDashboardItem, QUICK_LAUNCH_TOOLS, TOOL_LABELS } from '../types';

interface ProfileCardProps {
  profile: ProfileDashboardItem;
  nativeReady: boolean;
  expectedExtVersion: string | null;
  isEditing: boolean;
  editingName: string;
  isConfirmingDelete: boolean;
  onEditingNameChange: (name: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveRename: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: (deleteData: boolean) => void;
  onOpenAdvanced: () => void;
  onLaunch: (targetTool?: string) => void;
}

export function ProfileCard({
  profile: p,
  nativeReady,
  expectedExtVersion,
  isEditing,
  editingName,
  isConfirmingDelete,
  onEditingNameChange,
  onStartEdit,
  onCancelEdit,
  onSaveRename,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
  onOpenAdvanced,
  onLaunch
}: ProfileCardProps) {
  const renderSnapshotPills = () => {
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
      return <div style={{ fontSize: 10, color: emptyColor, marginTop: 6 }}>{emptyHint}</div>;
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
    <div className={`dl-card${p.running ? ' is-running' : ''}`}>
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
                onChange={(e) => onEditingNameChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSaveRename();
                  if (e.key === 'Escape') onCancelEdit();
                }}
                autoFocus
                style={{ flex: 1, fontSize: 13 }}
              />
              <button type="button" onClick={onSaveRename} className="dl-btn dl-btn-primary">
                保存
              </button>
              <button type="button" onClick={onCancelEdit} className="dl-btn dl-btn-ghost">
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
                {p.running && <span className="dl-badge dl-badge-ok">● 运行中</span>}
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
                    onClick={onOpenAdvanced}
                    className="dl-badge dl-badge-warn"
                    title="未在此工作区检测到插件，点击查看快速加载步骤"
                  >
                    待加载扩展
                  </button>
                )}
                {p.extension_version_mismatch && (
                  <button
                    type="button"
                    onClick={onOpenAdvanced}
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
                  onClick={onStartEdit}
                  className="dl-btn dl-btn-ghost dl-btn-sm"
                >
                  重命名
                </button>
                {p.id !== 'default-pro' &&
                  (isConfirmingDelete ? (
                    <button
                      type="button"
                      onClick={onCancelDelete}
                      className="dl-btn dl-btn-ghost dl-btn-sm"
                    >
                      取消删除
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onRequestDelete}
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
            onClick={() => onLaunch()}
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
            background: 'var(--red-bg)',
            border: '1px solid var(--red-border)'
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
              onClick={() => onConfirmDelete(false)}
              className="dl-btn dl-btn-warn dl-btn-sm"
            >
              仅从列表移除
            </button>
            <button
              type="button"
              disabled={p.running_state !== 'stopped'}
              onClick={() => onConfirmDelete(true)}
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
              onClick={onCancelDelete}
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
                onClick={() => onLaunch(tool.key)}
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
          {renderSnapshotPills()}
        </>
      )}
    </div>
  );
}
