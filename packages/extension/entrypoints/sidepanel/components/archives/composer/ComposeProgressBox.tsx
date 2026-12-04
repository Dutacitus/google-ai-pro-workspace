import { ComposeProgressEvent } from '@workspace/shared';

interface ComposeProgressBoxProps {
  composeProgress?: ComposeProgressEvent | null;
  progressPct: number;
  onCancelCompose?: () => void;
}

export function ComposeProgressBox({
  composeProgress,
  progressPct,
  onCancelCompose
}: ComposeProgressBoxProps) {
  return (
    <div className="compose-progress-box" role="status" aria-live="polite">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 6,
          marginBottom: 5,
          fontSize: 11
        }}
      >
        <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
          {composeProgress?.message || '正在进行 FFmpeg 视频合成...'}
        </span>
        <span style={{ color: 'var(--text-dim)', fontSize: 10 }}>
          {progressPct}%
          {composeProgress?.elapsedSec !== undefined
            ? ` · ${composeProgress.elapsedSec.toFixed(1)}s`
            : ''}
        </span>
      </div>
      <div className="compose-progress-track">
        <div className="compose-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>
      {onCancelCompose && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
          <button
            type="button"
            onClick={onCancelCompose}
            className="sp-btn sp-btn-danger sp-btn-icon"
          >
            取消合成
          </button>
        </div>
      )}
    </div>
  );
}
