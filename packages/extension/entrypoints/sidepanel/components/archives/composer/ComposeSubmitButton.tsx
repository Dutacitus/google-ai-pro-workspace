import {
  ClipTrimRange,
  ComposeImageVideoPayload,
  ComposeVideoPayload,
  formatDuration
} from '@workspace/shared';
import { buildComposeOptions, ComposeMode } from '../media-helpers';
import type { ComposeSettings } from './useComposeSettings';

interface ComposeSubmitButtonProps {
  currentProject: string;
  composeMode: ComposeMode;
  videoNames: string[];
  imageNames: string[];
  voiceoverFilename: string;
  audioFilename: string;
  subtitleText: string;
  settings: ComposeSettings;
  clipTrims?: Record<string, ClipTrimRange>;
  mutedVideos?: string[];
  totalDurationSec?: number;
  progressPct: number;
  isComposing: boolean;
  disabled: boolean;
  onComposeVideo: (payload: ComposeVideoPayload) => void;
  onComposeImageVideo: (payload: ComposeImageVideoPayload) => void;
}

export function ComposeSubmitButton({
  currentProject,
  composeMode,
  videoNames,
  imageNames,
  voiceoverFilename,
  audioFilename,
  subtitleText,
  settings,
  clipTrims,
  mutedVideos,
  totalDurationSec,
  progressPct,
  isComposing,
  disabled,
  onComposeVideo,
  onComposeImageVideo
}: ComposeSubmitButtonProps) {
  const isVideo = composeMode === 'video';
  const count = isVideo ? videoNames.length : imageNames.length;

  const submit = () => {
    const shared = {
      project: currentProject,
      ...buildComposeOptions({ ...settings, audioFilename, voiceoverFilename, subtitleText })
    };
    if (isVideo) {
      onComposeVideo({
        ...shared,
        videoFilenames: videoNames,
        ...(clipTrims && Object.keys(clipTrims).length > 0 ? { clipTrims } : {}),
        ...(mutedVideos && mutedVideos.length > 0 ? { mutedVideos } : {})
      });
    } else {
      onComposeImageVideo({
        ...shared,
        imageFilenames: imageNames,
        secondsPerImage:
          settings.secondsPerImageMode === 'auto'
            ? undefined
            : Number(settings.secondsPerImageMode)
      });
    }
  };

  const idleLabel = isVideo
    ? `▶ 一键合成成片 (${count} 段${
        totalDurationSec !== undefined ? ` · 约 ${formatDuration(totalDurationSec)}` : ''
      })`
    : `▶ 一键图文成片 (${count} 张图)`;

  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
      <button
        type="button"
        disabled={disabled || isComposing || count === 0}
        onClick={submit}
        className="sp-btn sp-btn-green"
        style={{ width: '100%', padding: '6px 10px' }}
      >
        {isComposing
          ? `⏳ 正在合成${isVideo ? '' : '图文'}成片 (${progressPct}%)...`
          : idleLabel}
      </button>
    </div>
  );
}
