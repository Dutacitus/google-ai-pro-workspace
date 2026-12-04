import { useState } from 'react';
import { ProjectMediaEntry } from '@workspace/shared';
import { formatMediaDetails } from '../media-helpers';

interface SourceAssetListProps {
  currentProject: string;
  images: ProjectMediaEntry[];
  audios: ProjectMediaEntry[];
  onLoadAudioPreview?: (project: string, filename: string) => void;
  onOpenArchiveFile: (project: string, filename: string) => void;
  onRevealArchiveFile: (project: string, filename: string) => void;
  onHideMedia: (project: string, filename: string) => void;
}

export function SourceAssetList({
  currentProject,
  images,
  audios,
  onLoadAudioPreview,
  onOpenArchiveFile,
  onRevealArchiveFile,
  onHideMedia
}: SourceAssetListProps) {
  const [showExtraMedia, setShowExtraMedia] = useState(false);
  if (images.length === 0 && audios.length === 0) return null;
  return (
    <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 7, paddingTop: 6 }}>
      <button
        type="button"
        onClick={() => setShowExtraMedia((v) => !v)}
        className="sp-btn sp-btn-ghost sp-btn-icon"
        style={{ width: '100%', textAlign: 'left' }}
      >
        {showExtraMedia ? '▾ 收起' : '▸ 查看'}图片与配乐原素材（图片 {images.length} · 音频{' '}
        {audios.length}）
      </button>
      {showExtraMedia && (
        <div style={{ marginTop: 5, maxHeight: 110, overflowY: 'auto' }}>
          {[...images, ...audios].map((m) => (
            <div key={m.filename} className="media-composer-row">
              <span className="media-composer-name" style={{ flex: 1 }} title={m.filename}>
                {m.kind === 'audio' ? '🎵 ' : '🖼 '}
                {m.filename} ({formatMediaDetails(m)})
              </span>
              <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                {m.kind === 'audio' && onLoadAudioPreview && (
                  <button
                    type="button"
                    aria-label={`页内试听 ${m.filename}`}
                    onClick={() => onLoadAudioPreview(currentProject, m.filename)}
                    className="sp-btn sp-btn-ghost sp-btn-icon"
                    title="扩展内试听"
                  >
                    🎧
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`打开原素材 ${m.filename}`}
                  onClick={() => onOpenArchiveFile(currentProject, m.filename)}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                >
                  ↗
                </button>
                <button
                  type="button"
                  aria-label={`在访达中定位 ${m.filename}`}
                  onClick={() => onRevealArchiveFile(currentProject, m.filename)}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="在访达中定位"
                >
                  📂
                </button>
                <button
                  type="button"
                  aria-label={`从当前列表移出 ${m.filename}`}
                  onClick={() => onHideMedia(currentProject, m.filename)}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="从当前列表移出（保留本地原文件）"
                >
                  ×
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
