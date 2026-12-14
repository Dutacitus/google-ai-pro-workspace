import { useEffect, useState } from 'react';
import { ClipTrimRange, formatDuration } from '@workspace/shared';
import type { ContactSheetState } from '../../../hooks/useProjectMedia';

interface ContactSheetModalProps {
  sheet: ContactSheetState;
  currentTrim?: ClipTrimRange;
  onUpdateTrim: (filename: string, range: ClipTrimRange | null) => void;
  onOpenArchiveFile: (project: string, filename: string) => void;
  onClose: () => void;
}

type ClickPickTarget = 'start' | 'end';

function formatSecOrEmpty(val?: number): string {
  return typeof val === 'number' && Number.isFinite(val) ? String(val) : '';
}

function parseOptionalSec(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

/** 12帧（或9宫格成片终审）抽帧接触表弹窗：支持逐帧点选裁剪入出点 */
export function ContactSheetModal({
  sheet,
  currentTrim,
  onUpdateTrim,
  onOpenArchiveFile,
  onClose
}: ContactSheetModalProps) {
  const [pickTarget, setPickTarget] = useState<ClickPickTarget>('start');
  const [startInput, setStartInput] = useState(() => formatSecOrEmpty(currentTrim?.startSec));
  const [endInput, setEndInput] = useState(() => formatSecOrEmpty(currentTrim?.endSec));

  useEffect(() => {
    setStartInput(formatSecOrEmpty(currentTrim?.startSec));
    setEndInput(formatSecOrEmpty(currentTrim?.endSec));
  }, [sheet.filename, currentTrim?.startSec, currentTrim?.endSec]);

  const result = sheet.result;
  const totalFrames = result?.frameTimestamps.length ?? 0;

  const handleFrameClick = (ts: number) => {
    if (!sheet.editable) return;
    const rounded = Math.round(ts * 100) / 100;
    if (pickTarget === 'start') {
      setStartInput(String(rounded));
      setPickTarget('end');
    } else {
      setEndInput(String(rounded));
    }
  };

  const handleApplyTrim = () => {
    const startSec = parseOptionalSec(startInput);
    const endSec = parseOptionalSec(endInput);
    if (startSec === undefined && endSec === undefined) {
      onUpdateTrim(sheet.filename, null);
      onClose();
      return;
    }
    const maxDur = result?.durationSec;
    const safeStart =
      startSec !== undefined && maxDur !== undefined
        ? Math.min(startSec, Math.max(0, maxDur - 0.1))
        : startSec;
    let safeEnd =
      endSec !== undefined && maxDur !== undefined ? Math.min(endSec, maxDur) : endSec;
    if (safeStart !== undefined && safeEnd !== undefined && safeEnd <= safeStart + 0.05) {
      safeEnd = Math.round((safeStart + 0.2) * 100) / 100;
    }
    onUpdateTrim(sheet.filename, {
      ...(safeStart !== undefined ? { startSec: safeStart } : {}),
      ...(safeEnd !== undefined ? { endSec: safeEnd } : {})
    });
    onClose();
  };

  const handleResetTrim = () => {
    setStartInput('');
    setEndInput('');
    onUpdateTrim(sheet.filename, null);
    onClose();
  };

  return (
    <div
      className="contact-sheet-modal"
      role="dialog"
      aria-label={`抽帧检视 ${sheet.filename}`}
    >
      <div className="contact-sheet-head">
        <span className="contact-sheet-title" title={sheet.filename}>
          🎞 {sheet.filename}
          {result
            ? ` · ${result.cols}×${result.rows}（${totalFrames}帧 / ${formatDuration(
                result.durationSec
              )} / ${result.width}×${result.height}）`
            : ''}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="sp-btn sp-btn-ghost sp-btn-icon"
          aria-label="关闭抽帧预览"
        >
          关闭
        </button>
      </div>

      {sheet.loading && (
        <div className="contact-sheet-status">正在抽取视频关键帧接触表...</div>
      )}

      {!sheet.loading && sheet.error && (
        <div className="contact-sheet-error">{sheet.error}</div>
      )}

      {!sheet.loading && result && (
        <>
          <img
            src={`data:${result.mimeType};base64,${result.base64}`}
            alt={`${sheet.filename} 抽帧接触表`}
            className="contact-sheet-img"
          />

          <div className="contact-sheet-frames" role="group" aria-label="关键帧时间点">
            {result.frameTimestamps.map((ts, idx) => (
              <button
                key={idx}
                type="button"
                disabled={!sheet.editable}
                onClick={() => handleFrameClick(ts)}
                className="sp-btn sp-btn-ghost sp-btn-icon contact-frame-btn"
                title={sheet.editable ? `点击填入${pickTarget === 'start' ? '起点' : '终点'}：${ts}s` : `${ts}s`}
              >
                #{idx + 1} {ts.toFixed(1)}s
              </button>
            ))}
          </div>

          {sheet.editable ? (
            <div className="contact-sheet-trim-bar">
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  aria-pressed={pickTarget === 'start'}
                  onClick={() => setPickTarget('start')}
                  className={`brief-mode-btn${pickTarget === 'start' ? ' is-active' : ''}`}
                >
                  点帧设起点
                </button>
                <button
                  type="button"
                  aria-pressed={pickTarget === 'end'}
                  onClick={() => setPickTarget('end')}
                  className={`brief-mode-btn${pickTarget === 'end' ? ' is-active' : ''}`}
                >
                  点帧设终点
                </button>
                <label className="batch-cfg-field">
                  <span>起点(s)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    aria-label="裁剪起点秒数"
                    value={startInput}
                    onChange={(e) => setStartInput(e.target.value)}
                  />
                </label>
                <label className="batch-cfg-field">
                  <span>终点(s)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    aria-label="裁剪终点秒数"
                    value={endInput}
                    onChange={(e) => setEndInput(e.target.value)}
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={handleResetTrim}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                >
                  还原全片
                </button>
                <button
                  type="button"
                  onClick={handleApplyTrim}
                  className="sp-btn sp-btn-green sp-btn-icon"
                >
                  确认裁剪
                </button>
              </div>
            </div>
          ) : (
            <div className="contact-sheet-trim-bar">
              <span style={{ fontSize: 10, color: 'var(--text-dim)' }}>
                成片终审视角：检查画面连贯性、物理细节与文字无畸变后可直接交付。
              </span>
              <button
                type="button"
                onClick={() => onOpenArchiveFile(sheet.project, sheet.filename)}
                className="sp-btn sp-btn-primary sp-btn-icon"
              >
                ▶ 打开播放
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
