import React from 'react';
import { ClipTrimRange, ProjectMediaEntry } from '@workspace/shared';
import { formatMediaDetails, moveNameInList, toggleNameInSet } from '../media-helpers';

interface SortableMediaListProps {
  currentProject: string;
  names: string[];
  selectedSet: Set<string>;
  metaMap: Map<string, ProjectMediaEntry>;
  setOrder: React.Dispatch<React.SetStateAction<string[]>>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  previewTitle: string;
  isWorking?: boolean;
  clipTrims?: Record<string, ClipTrimRange>;
  mutedVideos?: Set<string>;
  onToggleMute?: (filename: string) => void;
  onInspectFrames?: (filename: string) => void;
  onOpenArchiveFile: (project: string, filename: string) => void;
  onRevealArchiveFile: (project: string, filename: string) => void;
  onHideMedia: (project: string, filename: string) => void;
}

function formatTrimBadge(trim?: ClipTrimRange): string | null {
  if (!trim || (trim.startSec === undefined && trim.endSec === undefined)) return null;
  const startText = trim.startSec !== undefined ? trim.startSec.toFixed(1) : '0';
  const endText = trim.endSec !== undefined ? `${trim.endSec.toFixed(1)}s` : '尾';
  return `✂ ${startText}-${endText}`;
}

export function SortableMediaList({
  currentProject,
  names,
  selectedSet,
  metaMap,
  setOrder,
  setSelected,
  previewTitle,
  isWorking = false,
  clipTrims,
  mutedVideos,
  onToggleMute,
  onInspectFrames,
  onOpenArchiveFile,
  onRevealArchiveFile,
  onHideMedia
}: SortableMediaListProps) {
  return (
    <div style={{ maxHeight: 150, overflowY: 'auto', marginBottom: 7 }}>
      {names.map((name, idx) => {
        const entry = metaMap.get(name);
        const trimBadge = entry?.kind === 'video' ? formatTrimBadge(clipTrims?.[name]) : null;
        const isMuted = Boolean(mutedVideos?.has(name));
        return (
          <div key={name} className="media-composer-row">
            <label>
              <input
                type="checkbox"
                checked={selectedSet.has(name)}
                onChange={() => setSelected((prev) => toggleNameInSet(prev, name))}
              />
              <span className="media-composer-name" title={name}>
                {idx + 1}. {name}
              </span>
              {entry && (
                <span style={{ fontSize: 9, color: 'var(--text-dim)', flexShrink: 0 }}>
                  {formatMediaDetails(entry)}
                </span>
              )}
              {trimBadge && (
                <span className="trim-badge" title="已设定该片段裁剪入出点">
                  {trimBadge}
                </span>
              )}
            </label>
            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
              {entry?.kind === 'video' && onInspectFrames && (
                <button
                  type="button"
                  aria-label={`抽帧检视 ${name}`}
                  disabled={isWorking}
                  onClick={() => onInspectFrames(name)}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="抽取 12 帧接触表并裁剪入出点"
                >
                  🎞
                </button>
              )}
              {entry?.kind === 'video' && onToggleMute && (
                <button
                  type="button"
                  aria-pressed={isMuted}
                  aria-label={isMuted ? `取消静音 ${name}` : `静音片段 ${name}`}
                  onClick={() => onToggleMute(name)}
                  className={`sp-btn sp-btn-ghost sp-btn-icon${isMuted ? ' is-muted' : ''}`}
                  title={isMuted ? '当前已静音该片段原声（点击恢复）' : '保留原声（点击静音本片段）'}
                >
                  {isMuted ? '🔇' : '🔊'}
                </button>
              )}
              <button
                type="button"
                aria-label={`${previewTitle} ${name}`}
                onClick={() => onOpenArchiveFile(currentProject, name)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title={previewTitle}
              >
                ▶
              </button>
              <button
                type="button"
                aria-label={`在访达中定位 ${name}`}
                onClick={() => onRevealArchiveFile(currentProject, name)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="在访达中定位"
              >
                📂
              </button>
              <button
                type="button"
                aria-label={`上移素材 ${name}`}
                disabled={idx === 0}
                onClick={() => setOrder((prev) => moveNameInList(prev, name, -1))}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`下移素材 ${name}`}
                disabled={idx === names.length - 1}
                onClick={() => setOrder((prev) => moveNameInList(prev, name, 1))}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                ↓
              </button>
              <button
                type="button"
                aria-label={`从当前列表移出 ${name}`}
                onClick={() => onHideMedia(currentProject, name)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="从当前列表移出（保留本地原文件）"
              >
                ×
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
