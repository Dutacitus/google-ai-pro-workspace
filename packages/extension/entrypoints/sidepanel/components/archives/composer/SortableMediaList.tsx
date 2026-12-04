import React from 'react';
import { ProjectMediaEntry } from '@workspace/shared';
import { formatMediaDetails, moveNameInList, toggleNameInSet } from '../media-helpers';

interface SortableMediaListProps {
  currentProject: string;
  names: string[];
  selectedSet: Set<string>;
  metaMap: Map<string, ProjectMediaEntry>;
  setOrder: React.Dispatch<React.SetStateAction<string[]>>;
  setSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
  previewTitle: string;
  onOpenArchiveFile: (project: string, filename: string) => void;
  onRevealArchiveFile: (project: string, filename: string) => void;
  onHideMedia: (project: string, filename: string) => void;
}

export function SortableMediaList({
  currentProject,
  names,
  selectedSet,
  metaMap,
  setOrder,
  setSelected,
  previewTitle,
  onOpenArchiveFile,
  onRevealArchiveFile,
  onHideMedia
}: SortableMediaListProps) {
  return (
    <div style={{ maxHeight: 150, overflowY: 'auto', marginBottom: 7 }}>
      {names.map((name, idx) => {
        const entry = metaMap.get(name);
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
            </label>
            <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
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
