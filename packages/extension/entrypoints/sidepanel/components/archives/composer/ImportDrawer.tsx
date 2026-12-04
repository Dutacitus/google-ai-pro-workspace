import { formatBytes, RecentDownloadCandidate } from '@workspace/shared';

interface ImportDrawerProps {
  recentDownloads: RecentDownloadCandidate[];
  isWorking: boolean;
  onScanRecentDownloads: () => void;
  onImportDownload: (sourcePath: string, moveFile: boolean) => void;
}

export function ImportDrawer({
  recentDownloads,
  isWorking,
  onScanRecentDownloads,
  onImportDownload
}: ImportDrawerProps) {
  return (
    <div className="import-drawer">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 5,
          fontSize: 11,
          color: 'var(--text-muted)'
        }}
      >
        <span>最近下载的可导入素材 ({recentDownloads.length})</span>
        <button
          type="button"
          disabled={isWorking}
          onClick={onScanRecentDownloads}
          className="sp-btn sp-btn-ghost sp-btn-icon"
        >
          重新扫描
        </button>
      </div>
      {recentDownloads.length === 0 ? (
        <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>
          下载目录近 72 小时暂无未归集的视频 / 音频 / 图片文件。
        </div>
      ) : (
        <div style={{ maxHeight: 110, overflowY: 'auto' }}>
          {recentDownloads.map((item) => (
            <div key={item.path} className="media-composer-row">
              <span className="media-composer-name" style={{ flex: 1 }} title={item.path}>
                {item.kind === 'audio' ? '🎵 ' : item.kind === 'image' ? '🖼 ' : '🎬 '}
                {item.filename} ({formatBytes(item.sizeBytes)})
              </span>
              <button
                type="button"
                disabled={isWorking}
                onClick={() => onImportDownload(item.path, false)}
                className="sp-btn sp-btn-green sp-btn-icon"
              >
                导入
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
