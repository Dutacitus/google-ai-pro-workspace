import { useMemo } from 'react';
import {
  formatSubtitleTimestamp,
  normalizeSubtitleLines,
  previewSubtitleSegments
} from './media-helpers';

interface SubtitleTimelineDrawerProps {
  open: boolean;
  onToggleOpen: () => void;
  subtitleText: string;
  onChangeSubtitleText: (text: string) => void;
  draft: string;
  estimatedTotalSec: number;
}

export function SubtitleTimelineDrawer({
  open,
  onToggleOpen,
  subtitleText,
  onChangeSubtitleText,
  draft,
  estimatedTotalSec
}: SubtitleTimelineDrawerProps) {
  const segments = useMemo(
    () => previewSubtitleSegments(subtitleText, estimatedTotalSec),
    [subtitleText, estimatedTotalSec]
  );

  const isSrt = subtitleText.includes('-->');

  return (
    <div style={{ marginBottom: 7 }}>
      <button
        type="button"
        onClick={onToggleOpen}
        className="sp-btn sp-btn-ghost sp-btn-icon"
        style={{ padding: '2px 4px', fontSize: 11 }}
      >
        {open ? '▾ 收起' : '▸ 添加'}字幕烧录与校对（可选）
        {subtitleText.trim() ? ` · ${segments.length} 句 ✓` : ''}
      </button>

      {open && (
        <div className="subtitle-drawer-box">
          <div className="subtitle-drawer-toolbar">
            <span>每行一句（自动均分时长）或粘贴 .srt</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                disabled={!draft.trim()}
                onClick={() => onChangeSubtitleText(draft.trim())}
                className="sp-btn sp-btn-icon"
              >
                📥 载入草稿
              </button>
              {subtitleText.trim() && !isSrt && (
                <button
                  type="button"
                  onClick={() => onChangeSubtitleText(normalizeSubtitleLines(subtitleText))}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="按句号/问号/感叹号自动拆分为逐行字幕"
                >
                  ✂ 按标点断句
                </button>
              )}
              {subtitleText && (
                <button
                  type="button"
                  onClick={() => onChangeSubtitleText('')}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                >
                  清空
                </button>
              )}
            </div>
          </div>

          <textarea
            className="sp-textarea"
            rows={3}
            value={subtitleText}
            onChange={(e) => onChangeSubtitleText(e.target.value)}
            placeholder="输入旁白文案（逐行显示）或粘贴标准 SRT 字幕..."
            style={{ fontSize: 11, minHeight: 54 }}
          />

          {segments.length > 0 && (
            <div className="subtitle-preview-list" aria-label="多段字幕时间轴校对">
              <div className="subtitle-preview-head">
                字幕分段校对（共 {segments.length} 段 · 按约 {estimatedTotalSec.toFixed(1)}s 分配）
              </div>
              {segments.slice(0, 12).map((seg) => (
                <div key={seg.index} className="subtitle-preview-row">
                  <span className="subtitle-preview-time">
                    {formatSubtitleTimestamp(seg.startSec)}-{formatSubtitleTimestamp(seg.endSec)}
                  </span>
                  <span className="subtitle-preview-text" title={seg.text}>
                    {seg.text}
                  </span>
                </div>
              ))}
              {segments.length > 12 && (
                <div style={{ fontSize: 9, color: 'var(--text-dim)', paddingTop: 2 }}>
                  还有 {segments.length - 12} 段字幕...
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
