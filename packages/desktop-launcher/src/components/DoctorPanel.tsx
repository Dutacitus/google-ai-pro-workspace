import { useState } from 'react';
import { DoctorCheckStatus, DoctorReport } from '../types';

interface DoctorPanelProps {
  report: DoctorReport | null;
  loading: boolean;
  onRefresh: () => void;
  onCopyReport: () => void;
  onClose: () => void;
}

const STATUS_LABEL: Record<DoctorCheckStatus, string> = {
  ok: '正常',
  warn: '警告',
  error: '异常'
};

/** 桌面端环境体检面板：展示 Chrome / FFmpeg / Native Host / 扩展 / 存储 / 脱敏日志 */
export function DoctorPanel({
  report,
  loading,
  onRefresh,
  onCopyReport,
  onClose
}: DoctorPanelProps) {
  const [showLogs, setShowLogs] = useState(false);

  return (
    <div className="dl-card dl-doctor-card" aria-label="环境体检报告">
      <div className="dl-doctor-header">
        <div className="dl-doctor-title-row">
          <span className="dl-doctor-title">🩺 环境链路体检（已脱敏）</span>
          {report && (
            <div className="dl-doctor-badges">
              <span className="dl-badge dl-badge-ok">正常 {report.summary.okCount}</span>
              {report.summary.warnCount > 0 && (
                <span className="dl-badge dl-badge-warn">警告 {report.summary.warnCount}</span>
              )}
              {report.summary.errorCount > 0 && (
                <span className="dl-badge dl-badge-err">异常 {report.summary.errorCount}</span>
              )}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="dl-btn dl-btn-sm dl-btn-ghost"
          >
            {loading ? '检查中…' : '重新体检'}
          </button>
          <button
            type="button"
            disabled={!report || loading}
            onClick={onCopyReport}
            className="dl-btn dl-btn-sm dl-btn-primary"
          >
            复制脱敏报告
          </button>
          <button
            type="button"
            onClick={onClose}
            className="dl-btn dl-btn-sm dl-btn-ghost"
            aria-label="关闭体检面板"
          >
            ×
          </button>
        </div>
      </div>

      {!report && loading && (
        <div style={{ fontSize: 11, color: 'var(--text-dim)', padding: '6px 0' }}>
          正在检查本机 Chrome、FFmpeg、Native Messaging 清单、扩展版本与存储目录…
        </div>
      )}

      {report && (
        <>
          <div className="dl-doctor-meta">
            <span>
              {report.os}/{report.arch} · 启动器 v{report.nativeHostVersion}
            </span>
            <span style={{ wordBreak: 'break-all' }}>宿主：{report.nativeHostPath}</span>
          </div>

          <div className="dl-doctor-list">
            {report.checks.map((item) => (
              <div key={item.id} className={`dl-doctor-row is-${item.status}`}>
                <div className="dl-doctor-row-head">
                  <span className={`dl-doctor-pill is-${item.status}`}>
                    {STATUS_LABEL[item.status]}
                  </span>
                  <span className="dl-doctor-label">{item.label}</span>
                </div>
                <div className="dl-doctor-summary">{item.summary}</div>
                {item.fixHint && <div className="dl-doctor-hint">建议：{item.fixHint}</div>}
              </div>
            ))}
          </div>

          {report.recentLogs.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setShowLogs((v) => !v)}
                className="dl-btn dl-btn-sm dl-btn-ghost"
              >
                {showLogs
                  ? `收起脱敏日志 ▴`
                  : `查看最近脱敏日志（${report.recentLogs.length} 行）▾`}
              </button>
              {showLogs && (
                <pre className="dl-doctor-log-box">{report.recentLogs.join('\n')}</pre>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
