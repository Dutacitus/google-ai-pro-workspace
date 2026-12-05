interface EmptySelectionHintProps {
  hiddenVideoCount: number;
  visibleVideoCount: number;
  onRestoreAll: () => void;
  onSelectAll: () => void;
  onDismiss: () => void;
}

/** 没有任何视频被选中时拦下 Colab 导出，直接给出补救动作 */
export function EmptySelectionHint({
  hiddenVideoCount,
  visibleVideoCount,
  onRestoreAll,
  onSelectAll,
  onDismiss
}: EmptySelectionHintProps) {
  return (
    <div
      role="alert"
      className="sp-card"
      style={{ fontSize: 11, lineHeight: 1.5, marginBottom: 7, borderColor: 'var(--amber)' }}
    >
      <div>合成列表里没有选中任何视频，Colab 笔记本暂未导出。先勾选或恢复素材，再点一次。</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
        {visibleVideoCount > 0 && (
          <button type="button" className="sp-btn sp-btn-primary" onClick={onSelectAll}>
            全部勾选 ({visibleVideoCount})
          </button>
        )}
        {hiddenVideoCount > 0 && (
          <button type="button" className="sp-btn sp-btn-primary" onClick={onRestoreAll}>
            恢复移出的视频 ({hiddenVideoCount})
          </button>
        )}
        <button type="button" className="sp-btn sp-btn-ghost" onClick={onDismiss}>
          知道了
        </button>
      </div>
    </div>
  );
}
