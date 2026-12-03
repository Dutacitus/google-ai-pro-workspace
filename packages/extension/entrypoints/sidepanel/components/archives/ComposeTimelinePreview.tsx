import { formatDuration } from '@workspace/shared';
import { ComposeTimelineSummary, formatSubtitleTimestamp } from './media-helpers';

interface ComposeTimelinePreviewProps {
  timeline: ComposeTimelineSummary | null;
  mode: 'video' | 'image';
  hasVoiceover: boolean;
  hasBgm: boolean;
}

export function ComposeTimelinePreview({
  timeline,
  mode,
  hasVoiceover,
  hasBgm
}: ComposeTimelinePreviewProps) {
  if (!timeline || timeline.segments.length === 0) return null;

  return (
    <div className="compose-timeline-box" aria-label="分段时间轴预览">
      <div className="compose-timeline-head">
        <span>
          时间轴预览 · {timeline.segments.length}
          {mode === 'video' ? ' 段视频' : ' 张图片'} · 总长约{' '}
          {formatDuration(timeline.totalDurationSec)}
        </span>
        {timeline.effectiveCrossfadeSec > 0 && (
          <span style={{ color: 'var(--accent)' }}>
            转场重叠 {timeline.effectiveCrossfadeSec.toFixed(1)}s
          </span>
        )}
      </div>

      <div className="compose-timeline-track">
        {timeline.segments.map((seg) => (
          <div
            key={`${seg.index}-${seg.label}`}
            className={`compose-timeline-seg${seg.index % 2 === 0 ? ' is-alt' : ''}`}
            style={{ flexGrow: Math.max(0.5, seg.durationSec) }}
            title={`#${seg.index} ${seg.label} (${formatSubtitleTimestamp(seg.startSec)} - ${formatSubtitleTimestamp(seg.endSec)}, ${seg.durationSec.toFixed(1)}s)`}
          >
            <span>#{seg.index}</span>
            <span className="compose-timeline-seg-dur">{seg.durationSec.toFixed(1)}s</span>
          </div>
        ))}
      </div>

      {(hasVoiceover || hasBgm) && (
        <div className="compose-timeline-audio-row">
          {hasVoiceover && (
            <span className={timeline.voiceoverExceedsVideo ? 'is-warn' : ''}>
              旁白轨：
              {timeline.voiceoverSec !== undefined
                ? `${formatDuration(timeline.voiceoverSec)}`
                : '已启用'}
              {timeline.voiceoverExceedsVideo ? '（长于画面，末尾将被裁切）' : ''}
            </span>
          )}
          {hasBgm && (
            <span>
              配乐轨：
              {timeline.bgmSec !== undefined
                ? `${formatDuration(timeline.bgmSec)}（自动循环并淡出）`
                : '已启用（自动循环并淡出）'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
