import { useEffect, useState } from 'react';
import {
  ArchiveFileEntry,
  CreditHistoryEntry,
  formatBytes,
  ToolConfig
} from '@workspace/shared';

interface ArchiveFilesSectionProps {
  currentProject: string;
  files: ArchiveFileEntry[];
  previewText: string;
  previewTarget: ArchiveFileEntry | null;
  creditHistory: CreditHistoryEntry[];
  tools: ToolConfig[];
  isWorking: boolean;
  onReadArchive: (entry: ArchiveFileEntry) => void;
  onDeleteArchive: (entry: ArchiveFileEntry) => void;
  onRevealArchiveFile: (project: string, filename: string) => void;
  onLoadPreviewToDraft: (content: string) => void;
}

export function ArchiveFilesSection({
  currentProject,
  files,
  previewText,
  previewTarget,
  creditHistory,
  tools,
  isWorking,
  onReadArchive,
  onDeleteArchive,
  onRevealArchiveFile,
  onLoadPreviewToDraft
}: ArchiveFilesSectionProps) {
  const [query, setQuery] = useState('');
  const [onlyCurrentProject, setOnlyCurrentProject] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
  }, [previewTarget?.project, previewTarget?.filename]);

  const filteredFiles = files.filter((f) => {
    if (onlyCurrentProject && f.project !== currentProject) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return f.filename.toLowerCase().includes(q) || f.project.toLowerCase().includes(q);
  });

  const getToolName = (id: string) => tools.find((t) => t.id === id)?.name || id;

  return (
    <>
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginBottom: 12 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 5,
            marginBottom: 7
          }}
        >
          <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
            文本归档
          </span>
          <button
            type="button"
            onClick={() => setOnlyCurrentProject((v) => !v)}
            className={`sp-btn ${onlyCurrentProject ? 'sp-btn-primary' : 'sp-btn-ghost'}`}
            title="切换查看全部项目或仅当前项目"
          >
            {onlyCurrentProject ? `仅「${currentProject}」` : '全部项目'}
          </button>
        </div>

        <input
          className="sp-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索历史归档文件名或项目名..."
          style={{ marginBottom: 8, fontSize: 11 }}
        />

        {filteredFiles.length === 0 ? (
          <div className="sp-card" style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5 }}>
            暂无匹配文本归档（在工作台点击「一键归档」自动保存到当前项目目录）。
          </div>
        ) : (
          <div style={{ maxHeight: 170, overflowY: 'auto' }}>
            {filteredFiles.map((f) => {
              const selected =
                previewTarget?.filename === f.filename && previewTarget?.project === f.project;
              return (
                <div
                  key={`${f.project}/${f.filename}`}
                  onClick={() => onReadArchive(f)}
                  className="sp-card"
                  style={{
                    background: selected ? 'var(--accent-bg)' : undefined,
                    borderColor: selected ? 'var(--accent)' : undefined,
                    padding: '7px 9px',
                    marginBottom: 6,
                    cursor: 'pointer'
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 8,
                      fontSize: 12,
                      fontWeight: 600
                    }}
                  >
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {f.filename}
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--green)', flexShrink: 0 }}>
                      {f.project || '根目录'}
                    </span>
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 2 }}>
                    {formatBytes(f.sizeBytes)} · {new Date(f.updatedAt * 1000).toLocaleString()}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {previewTarget && (
          <div
            className="sp-card"
            style={{ marginTop: 8, borderColor: 'var(--accent)' }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 5,
                marginBottom: 6
              }}
            >
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--accent)',
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                {previewTarget.filename}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => onLoadPreviewToDraft(previewText)}
                  className="sp-btn sp-btn-green"
                >
                  载入中转站
                </button>
                <button
                  type="button"
                  aria-label={`在访达中定位归档 ${previewTarget.filename}`}
                  onClick={() => onRevealArchiveFile(previewTarget.project, previewTarget.filename)}
                  className="sp-btn"
                  title="在访达中定位此文件"
                >
                  📂
                </button>
                {confirmDelete ? (
                  <>
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => {
                        onDeleteArchive(previewTarget);
                        setConfirmDelete(false);
                      }}
                      className="sp-btn sp-btn-danger-solid"
                    >
                      确认删
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="sp-btn sp-btn-ghost"
                    >
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="sp-btn sp-btn-danger"
                  >
                    删除
                  </button>
                )}
              </div>
            </div>
            <pre
              style={{
                margin: 0,
                fontSize: 11,
                color: 'var(--text)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                maxHeight: 130,
                overflowY: 'auto',
                fontFamily: 'inherit',
                lineHeight: 1.45
              }}
            >
              {previewText}
            </pre>
          </div>
        )}
      </div>

      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <div style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, marginBottom: 6 }}>
          积分变动记录 ({creditHistory.length})
        </div>
        {creditHistory.length === 0 ? (
          <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
            当 Flow / Flow Music 积分余额发生变化时，将自动记录每次消耗明细。
          </div>
        ) : (
          creditHistory.slice(0, 10).map((item, i) => (
            <div
              key={`${item.timestamp}-${i}`}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 11,
                padding: '5px 0',
                borderBottom: '1px solid var(--border-subtle)',
                color: 'var(--text-muted)'
              }}
            >
              <span>
                {new Date(item.timestamp).toLocaleTimeString()} · {getToolName(item.toolId)}
              </span>
              <span style={{ color: item.delta < 0 ? 'var(--red)' : 'var(--green)' }}>
                {item.before} → {item.after} ({item.delta > 0 ? `+${item.delta}` : item.delta})
              </span>
            </div>
          ))
        )}
      </div>
    </>
  );
}
