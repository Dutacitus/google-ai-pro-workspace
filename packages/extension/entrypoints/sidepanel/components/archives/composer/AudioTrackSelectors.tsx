import { ProjectMediaEntry } from '@workspace/shared';
import { formatMediaDetails } from '../media-helpers';

interface AudioTrackSelectorsProps {
  currentProject: string;
  audios: ProjectMediaEntry[];
  selectedVoiceover: string;
  setSelectedVoiceover: (name: string) => void;
  selectedAudio: string;
  setSelectedAudio: (name: string) => void;
  bgmVolumePct: number;
  setBgmVolumePct: (value: number) => void;
  onLoadAudioPreview?: (project: string, filename: string) => void;
  onOpenArchiveFile: (project: string, filename: string) => void;
  onOpenVoiceoverTool: () => void;
}

export function AudioTrackSelectors({
  currentProject,
  audios,
  selectedVoiceover,
  setSelectedVoiceover,
  selectedAudio,
  setSelectedAudio,
  bgmVolumePct,
  setBgmVolumePct,
  onLoadAudioPreview,
  onOpenArchiveFile,
  onOpenVoiceoverTool
}: AudioTrackSelectorsProps) {
  return (
    <>
      {/* 旁白轨 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>旁白：</span>
        <select
          className="sp-select"
          value={selectedVoiceover}
          onChange={(e) => setSelectedVoiceover(e.target.value)}
          style={{ flex: 1, padding: '4px 6px', fontSize: 11 }}
        >
          <option value="">无旁白</option>
          {audios.map((a) => (
            <option key={a.filename} value={a.filename}>
              {a.filename} ({formatMediaDetails(a)})
            </option>
          ))}
        </select>
        {selectedVoiceover && onLoadAudioPreview && (
          <button
            type="button"
            aria-label={`页内试听旁白 ${selectedVoiceover}`}
            onClick={() => onLoadAudioPreview(currentProject, selectedVoiceover)}
            className="sp-btn sp-btn-ghost sp-btn-icon"
            title="扩展内试听所选旁白"
          >
            🎧
          </button>
        )}
        {selectedVoiceover && (
          <button
            type="button"
            aria-label={`用系统播放器打开旁白 ${selectedVoiceover}`}
            onClick={() => onOpenArchiveFile(currentProject, selectedVoiceover)}
            className="sp-btn sp-btn-ghost sp-btn-icon"
            title="用本机默认播放器试听"
          >
            ▶
          </button>
        )}
        <button
          type="button"
          onClick={onOpenVoiceoverTool}
          className="sp-btn sp-btn-icon"
          title="打开 Google AI Studio 免费语音合成页面，下载音频后自动归集至此"
        >
          🎙 免费配音
        </button>
      </div>

      {/* 配乐选择 + 试听 + 音量滑块 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>配乐：</span>
        <select
          className="sp-select"
          value={selectedAudio}
          onChange={(e) => setSelectedAudio(e.target.value)}
          style={{ flex: 1, padding: '4px 6px', fontSize: 11 }}
        >
          <option value="">无配乐</option>
          {audios.map((a) => (
            <option key={a.filename} value={a.filename}>
              {a.filename} ({formatMediaDetails(a)})
            </option>
          ))}
        </select>
        {selectedAudio && onLoadAudioPreview && (
          <button
            type="button"
            aria-label={`页内试听配乐 ${selectedAudio}`}
            onClick={() => onLoadAudioPreview(currentProject, selectedAudio)}
            className="sp-btn sp-btn-ghost sp-btn-icon"
            title="扩展内试听所选配乐"
          >
            🎧
          </button>
        )}
        {selectedAudio && (
          <button
            type="button"
            aria-label={`用系统播放器打开配乐 ${selectedAudio}`}
            onClick={() => onOpenArchiveFile(currentProject, selectedAudio)}
            className="sp-btn sp-btn-ghost sp-btn-icon"
            title="用本机默认播放器试听"
          >
            ▶
          </button>
        )}
      </div>

      {selectedAudio && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            marginBottom: 7,
            fontSize: 10,
            color: 'var(--text-dim)'
          }}
        >
          <span style={{ flexShrink: 0 }}>
            {selectedVoiceover ? '背景配乐音量' : '配乐音量'}：{bgmVolumePct}%
          </span>
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            value={bgmVolumePct}
            onChange={(e) => setBgmVolumePct(Number(e.target.value))}
            style={{ flex: 1 }}
          />
        </div>
      )}
    </>
  );
}
