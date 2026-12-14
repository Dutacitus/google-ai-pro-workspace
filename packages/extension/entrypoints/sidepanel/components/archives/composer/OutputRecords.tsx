import { ProjectMediaEntry } from '@workspace/shared';
import { formatMediaDetails } from '../media-helpers';

interface OutputRecordsProps {
  currentProject: string;
  outputs: ProjectMediaEntry[];
  isWorking?: boolean;
  onInspectOutputFrames?: (project: string, filename: string) => void;
  onOpenArchiveFile: (project: string, filename: string) => void;
  onRevealArchiveFile: (project: string, filename: string) => void;
  onHideMedia: (project: string, filename: string) => void;
}

export function OutputRecords({
  currentProject,
  outputs,
  isWorking = false,
  onInspectOutputFrames,
  onOpenArchiveFile,
  onRevealArchiveFile,
  onHideMedia
}: OutputRecordsProps) {
  if (outputs.length === 0) return null;
  return (
    <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 8, paddingTop: 6 }}>
      <div className="media-section-title" style={{ marginTop: 0 }}>
        成片记录 ({outputs.length})
      </div>
      {outputs.slice(0, 5).map((out) => (
        <div key={out.filename} className="media-composer-row">
          <span className="media-composer-name" style={{ flex: 1 }} title={out.filename}>
            🎞 {out.filename} ({formatMediaDetails(out)})
          </span>
          <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
            {onInspectOutputFrames && (
              <button
                type="button"
                aria-label={`成片9宫格终审 ${out.filename}`}
                disabled={isWorking}
                onClick={() => onInspectOutputFrames(currentProject, out.filename)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="生成 3×3 九宫格接触表做视觉终审"
              >
                🎞 9宫格
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenArchiveFile(currentProject, out.filename)}
              className="sp-btn sp-btn-primary sp-btn-icon"
            >
              播放
            </button>
            <button
              type="button"
              aria-label={`在访达中定位成片 ${out.filename}`}
              onClick={() => onRevealArchiveFile(currentProject, out.filename)}
              className="sp-btn sp-btn-ghost sp-btn-icon"
              title="在访达中定位"
            >
              📂
            </button>
            <button
              type="button"
              aria-label={`从成片记录移出 ${out.filename}`}
              onClick={() => onHideMedia(currentProject, out.filename)}
              className="sp-btn sp-btn-ghost sp-btn-icon"
              title="从成片记录移出（保留本地原文件）"
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
