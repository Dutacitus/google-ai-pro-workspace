import { useEffect, useState } from 'react';
import { ProcessAudioPayload, ProjectMediaEntry } from '@workspace/shared';
import type { AudioPreviewState } from '../../hooks/useProjectMedia';
import { formatMediaDetails } from './media-helpers';

interface AudioToolsSectionProps {
  currentProject: string;
  audios: ProjectMediaEntry[];
  audioPreview?: AudioPreviewState | null;
  isProcessingAudio?: boolean;
  onLoadAudioPreview?: (project: string, filename: string) => void;
  onCloseAudioPreview?: () => void;
  onProcessAudio?: (payload: ProcessAudioPayload) => void;
}

export function AudioToolsSection({
  currentProject,
  audios,
  audioPreview,
  isProcessingAudio = false,
  onLoadAudioPreview,
  onCloseAudioPreview,
  onProcessAudio
}: AudioToolsSectionProps) {
  const [showEditor, setShowEditor] = useState(false);
  const [targetFilename, setTargetFilename] = useState('');
  const [startSecText, setStartSecText] = useState('0');
  const [endSecText, setEndSecText] = useState('');
  const [fadeInText, setFadeInText] = useState('0.5');
  const [fadeOutText, setFadeOutText] = useState('1.0');
  const [format, setFormat] = useState<'mp3' | 'wav'>('mp3');

  useEffect(() => {
    if (audios.length === 0) {
      setTargetFilename('');
      return;
    }
    setTargetFilename((prev) =>
      prev && audios.some((a) => a.filename === prev) ? prev : audios[0].filename
    );
  }, [audios]);

  const handleApplyProcess = () => {
    if (!onProcessAudio || !targetFilename) return;
    const parseOpt = (raw: string): number | undefined => {
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      const num = Number(trimmed);
      return Number.isFinite(num) && num >= 0 ? num : undefined;
    };
    onProcessAudio({
      project: currentProject,
      filename: targetFilename,
      startSec: parseOpt(startSecText),
      endSec: parseOpt(endSecText),
      fadeInSec: parseOpt(fadeInText),
      fadeOutSec: parseOpt(fadeOutText),
      format
    });
  };

  if (audios.length === 0 && !audioPreview) {
    return null;
  }

  return (
    <div style={{ marginBottom: 7 }}>
      {audioPreview && (
        <div className="audio-preview-box">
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
                fontSize: 11,
                fontWeight: 600,
                color: 'var(--accent)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}
              title={audioPreview.filename}
            >
              🎧 {audioPreview.loading ? `正在加载 ${audioPreview.filename}...` : audioPreview.filename}
            </span>
            {onCloseAudioPreview && (
              <button
                type="button"
                aria-label="关闭音频试听"
                onClick={onCloseAudioPreview}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                ×
              </button>
            )}
          </div>
          {!audioPreview.loading && audioPreview.url && (
            <audio
              controls
              src={audioPreview.url}
              style={{ width: '100%', height: 32, display: 'block' }}
            />
          )}
        </div>
      )}

      {audios.length > 0 && onProcessAudio && (
        <div>
          <button
            type="button"
            aria-expanded={showEditor}
            onClick={() => setShowEditor((v) => !v)}
            className="sp-btn sp-btn-ghost sp-btn-icon"
            style={{ padding: '2px 4px', fontSize: 11 }}
          >
            {showEditor ? '▾ 收起' : '▸ 音频裁剪 / 淡入淡出处理'}
          </button>

          {showEditor && (
            <div className="import-drawer" style={{ marginTop: 5, marginBottom: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
                <select
                  className="sp-select"
                  aria-label="选择要处理的音频"
                  value={targetFilename}
                  onChange={(e) => setTargetFilename(e.target.value)}
                  style={{ flex: 1, padding: '4px 6px', fontSize: 11 }}
                >
                  {audios.map((a) => (
                    <option key={a.filename} value={a.filename}>
                      {a.filename} ({formatMediaDetails(a)})
                    </option>
                  ))}
                </select>
                {onLoadAudioPreview && targetFilename && (
                  <button
                    type="button"
                    aria-label={`页内试听 ${targetFilename}`}
                    onClick={() => onLoadAudioPreview(currentProject, targetFilename)}
                    className="sp-btn sp-btn-icon"
                    title="在扩展内直接试听"
                  >
                    🎧 试听
                  </button>
                )}
              </div>

              <div className="audio-editor-grid">
                <label className="audio-editor-field">
                  <span>开始(秒)</span>
                  <input
                    className="sp-input"
                    aria-label="音频裁剪开始秒"
                    type="number"
                    min={0}
                    step={0.5}
                    value={startSecText}
                    onChange={(e) => setStartSecText(e.target.value)}
                  />
                </label>
                <label className="audio-editor-field">
                  <span>结束(秒)</span>
                  <input
                    className="sp-input"
                    aria-label="音频裁剪结束秒"
                    type="number"
                    min={0}
                    step={0.5}
                    placeholder="结尾"
                    value={endSecText}
                    onChange={(e) => setEndSecText(e.target.value)}
                  />
                </label>
                <label className="audio-editor-field">
                  <span>淡入(秒)</span>
                  <input
                    className="sp-input"
                    aria-label="音频淡入秒数"
                    type="number"
                    min={0}
                    max={15}
                    step={0.1}
                    value={fadeInText}
                    onChange={(e) => setFadeInText(e.target.value)}
                  />
                </label>
                <label className="audio-editor-field">
                  <span>淡出(秒)</span>
                  <input
                    className="sp-input"
                    aria-label="音频淡出秒数"
                    type="number"
                    min={0}
                    max={15}
                    step={0.1}
                    value={fadeOutText}
                    onChange={(e) => setFadeOutText(e.target.value)}
                  />
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6 }}>
                <select
                  className="sp-select"
                  aria-label="导出音频格式"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'mp3' | 'wav')}
                  style={{ width: 76, padding: '4px 6px', fontSize: 11 }}
                >
                  <option value="mp3">MP3</option>
                  <option value="wav">WAV</option>
                </select>
                <button
                  type="button"
                  disabled={isProcessingAudio || !targetFilename}
                  onClick={handleApplyProcess}
                  className="sp-btn sp-btn-green"
                  style={{ flex: 1 }}
                >
                  {isProcessingAudio ? '正在处理音频...' : '✂️ 导出处理后音频'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
