import type { TabKey } from '../types';

interface TabBarProps {
  activeTab: TabKey;
  pendingStoryboardCount: number;
  rawVideoCount: number;
  onSelect: (tab: TabKey) => void;
}

export function TabBar({
  activeTab,
  pendingStoryboardCount,
  rawVideoCount,
  onSelect
}: TabBarProps) {
  const tabs: { key: TabKey; label: string; badge?: number }[] = [
    { key: 'workspace', label: '工作台' },
    { key: 'storyboard', label: '分镜/模板', badge: pendingStoryboardCount },
    { key: 'archives', label: '素材/合成', badge: rawVideoCount },
    { key: 'settings', label: '设置' }
  ];
  return (
    <div className="tab-bar" role="tablist" aria-label="工作台视图切换">
      {tabs.map(({ key, label, badge }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={activeTab === key}
          className={`tab-btn${activeTab === key ? ' is-active' : ''}`}
          onClick={() => onSelect(key)}
        >
          {badge === undefined ? label : <span>{label}</span>}
          {badge !== undefined && badge > 0 && <span className="tab-badge">{badge}</span>}
        </button>
      ))}
    </div>
  );
}
