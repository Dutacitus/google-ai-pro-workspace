interface HealthWizardCardProps {
  chromeInstalled: boolean;
  nativeReady: boolean;
  anyProfileNeedsExtension: boolean;
  onBindNative: () => void;
  onCopyExtPath: () => void;
  onOpenExtDir: () => void;
}

export function HealthWizardCard({
  chromeInstalled,
  nativeReady,
  anyProfileNeedsExtension,
  onBindNative,
  onCopyExtPath,
  onOpenExtDir
}: HealthWizardCardProps) {
  return (
    <div className="dl-health-card">
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--amber)', marginBottom: 4 }}>
        首次使用环境检查
      </div>
      {!chromeInstalled && (
        <div className="dl-health-row">
          <span style={{ color: 'var(--red)' }}>✗ 未检测到标准版 Google Chrome，请先安装</span>
        </div>
      )}
      {!nativeReady && (
        <div className="dl-health-row">
          <span style={{ color: 'var(--text)' }}>⚠ 原生通信通道尚未绑定</span>
          <button type="button" onClick={onBindNative} className="dl-btn dl-btn-green dl-btn-sm">
            一键绑定通道
          </button>
        </div>
      )}
      {anyProfileNeedsExtension && (
        <div className="dl-health-row" style={{ flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--text-muted)' }}>
            ⚠ 有工作区尚未加载扩展（正式版 Chrome 137+ 需手动加载一次：打开 chrome://extensions →
            开发者模式 → 加载已解压的扩展程序）
          </span>
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              onClick={onCopyExtPath}
              className="dl-btn dl-btn-sm"
              style={{ color: 'var(--accent)' }}
            >
              复制扩展路径
            </button>
            <button type="button" onClick={onOpenExtDir} className="dl-btn dl-btn-sm">
              打开扩展目录
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
