import { useEffect, useState } from 'react';
import { ProjectMediaEntry } from '@workspace/shared';
import { formatMediaDetails } from '../media-helpers';

interface HiddenMediaListProps {
  currentProject: string;
  hiddenMedia: ProjectMediaEntry[];
  onRestoreHiddenMedia: (project: string, filename?: string) => void;
  onRevealArchiveFile: (project: string, filename: string) => void;
}

export function HiddenMediaList({
  currentProject,
  hiddenMedia,
  onRestoreHiddenMedia,
  onRevealArchiveFile
}: HiddenMediaListProps) {
  const [showHiddenMedia, setShowHiddenMedia] = useState(false);
  useEffect(() => setShowHiddenMedia(false), [currentProject]);
  if (hiddenMedia.length === 0) return null;
  return (
    <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 7, paddingTop: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <button
          type="button"
          onClick={() => setShowHiddenMedia((v) => !v)}
          className="sp-btn sp-btn-ghost sp-btn-icon"
          style={{ flex: 1, textAlign: 'left' }}
        >
          {showHiddenMedia ? '▾ 收起' : '▸ 查看'}已移出列表的素材（{hiddenMedia.length} · 均保留本地文件）
        </button>
        <button
          type="button"
          onClick={() => onRestoreHiddenMedia(currentProject)}
          className="sp-btn sp-btn-primary sp-btn-icon"
          title="将本项目全部已移出素材恢复回列表"
        >
          全部恢复
        </button>
      </div>
      {showHiddenMedia && (
        <div style={{ marginTop: 5, maxHeight: 120, overflowY: 'auto' }}>
          {hiddenMedia.map((m) => {
            const icon = m.isOutput
              ? '🎞 '
              : m.kind === 'audio'
              ? '🎵 '
              : m.kind === 'image'
              ? '🖼 '
              : '🎬 ';
            return (
              <div key={m.filename} className="media-composer-row">
                <span className="media-composer-name" style={{ flex: 1 }} title={m.filename}>
                  {icon}
                  {m.filename} ({formatMediaDetails(m)})
                </span>
                <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => onRestoreHiddenMedia(currentProject, m.filename)}
                    className="sp-btn sp-btn-primary sp-btn-icon"
                    title="恢复到当前项目列表"
                  >
                    恢复
                  </button>
                  <button
                    type="button"
                    aria-label={`在访达中定位已移出素材 ${m.filename}`}
                    onClick={() => onRevealArchiveFile(currentProject, m.filename)}
                    className="sp-btn sp-btn-ghost sp-btn-icon"
                    title="在访达中定位本地文件"
                  >
                    📂
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
