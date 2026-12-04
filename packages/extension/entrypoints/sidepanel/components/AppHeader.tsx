import { useState } from 'react';

const NEW_PROJECT_SENTINEL = '__NEW__';

interface AppHeaderProps {
  extensionVersion: string;
  currentProject: string;
  knownProjects: string[];
  isWorking: boolean;
  onProjectChange: (project: string) => void;
  onProjectCreated: (project: string) => void;
  onOpenAllTools: () => void;
}

export function AppHeader({
  extensionVersion,
  currentProject,
  knownProjects,
  isWorking,
  onProjectChange,
  onProjectCreated,
  onOpenAllTools
}: AppHeaderProps) {
  const [showNewProjectBar, setShowNewProjectBar] = useState(false);
  const [newProjectDraft, setNewProjectDraft] = useState('');

  const closeNewProjectBar = () => {
    setShowNewProjectBar(false);
    setNewProjectDraft('');
  };

  const confirmNewProject = () => {
    const clean = newProjectDraft.trim();
    if (!clean) return;
    closeNewProjectBar();
    onProjectCreated(clean);
  };

  return (
    <>
      <div className="sp-header">
        <h2 className="sp-title" title={`当前扩展构建版本：${extensionVersion}`}>
          AI Pro 工作台
          <span
            style={{
              fontSize: 9,
              fontWeight: 400,
              color: 'var(--text-dim)',
              marginLeft: 5
            }}
          >
            {extensionVersion.replace(/^3\.0\.0\s*/, '') || `v${extensionVersion}`}
          </span>
        </h2>
        <div className="sp-header-controls">
          <select
            className="sp-project-select"
            aria-label="当前工作项目"
            title="当前项目（归档与下载自动按此目录分类）"
            value={currentProject}
            onChange={(e) => {
              const val = e.target.value;
              if (val === NEW_PROJECT_SENTINEL) {
                setShowNewProjectBar(true);
              } else {
                onProjectChange(val);
              }
            }}
          >
            {knownProjects.map((proj) => (
              <option key={proj} value={proj}>
                {proj}
              </option>
            ))}
            <option value={NEW_PROJECT_SENTINEL}>+ 新建项目...</option>
          </select>
          <button
            type="button"
            aria-label="一键补开全部已启用工具"
            disabled={isWorking}
            onClick={onOpenAllTools}
            title="一键补开所有已启用工具"
            className="sp-btn"
            style={{ color: 'var(--green)' }}
          >
            全开
          </button>
        </div>
      </div>

      {showNewProjectBar && (
        <div style={{ display: 'flex', gap: 5, marginBottom: 8 }}>
          <input
            className="sp-input"
            aria-label="新项目名称"
            autoFocus
            value={newProjectDraft}
            onChange={(e) => setNewProjectDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') confirmNewProject();
              if (e.key === 'Escape') closeNewProjectBar();
            }}
            placeholder="输入新项目名称（如：短片A）"
            style={{ flex: 1, fontSize: 11, padding: '4px 7px' }}
          />
          <button type="button" onClick={confirmNewProject} className="sp-btn sp-btn-solid">
            创建
          </button>
          <button type="button" onClick={closeNewProjectBar} className="sp-btn sp-btn-ghost">
            取消
          </button>
        </div>
      )}
    </>
  );
}
