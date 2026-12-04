import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error)
    };
  }

  private handleResetCorruptState = async () => {
    try {
      await chrome.storage.local.remove([
        'customToolsState',
        'remoteRules',
        'remoteRulesUrl',
        'storyboardItems',
        'storyboardByProject'
      ]);
    } catch {
      // 忽略清理异常，直接刷新面板
    }
    this.setState({ hasError: false, message: '' });
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        style={{
          padding: 16,
          color: 'var(--text, #e3e3e3)',
          background: 'var(--bg, #131314)',
          minHeight: '100vh',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: 13,
          lineHeight: 1.55
        }}
      >
        <div
          style={{
            background: 'var(--surface, #1e1f20)',
            border: '1px solid var(--red-border, #4d2e2b)',
            borderRadius: 10,
            padding: 14
          }}
        >
          <div style={{ fontWeight: 700, color: 'var(--red, #f28b82)', marginBottom: 6 }}>
            工作台界面发生异常
          </div>
          <div
            style={{
              fontSize: 11,
              color: 'var(--text-dim, #9aa0a6)',
              marginBottom: 12,
              wordBreak: 'break-word'
            }}
          >
            {this.state.message || '渲染状态异常'}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: 'none',
                background: 'var(--accent, #a8c7fa)',
                color: 'var(--accent-ink, #062e6f)',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              重试渲染
            </button>
            <button
              type="button"
              onClick={() => void this.handleResetCorruptState()}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: '1px solid var(--border, #333537)',
                background: 'var(--surface-2, #282a2c)',
                color: 'var(--text, #e3e3e3)',
                cursor: 'pointer'
              }}
            >
              重置扩展缓存状态（不影响本地归档）
            </button>
          </div>
        </div>
      </div>
    );
  }
}
