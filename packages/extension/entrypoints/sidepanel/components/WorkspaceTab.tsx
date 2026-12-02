import React, { useMemo, useState } from 'react';
import {
  CreditHistoryEntry,
  QueueTargetTool,
  QuotaState,
  QuotaSyncStatus,
  RecentPromptEntry,
  splitStoryboardPrompts,
  StoryboardItem,
  ToolConfig,
  ToolId,
  UsageStats
} from '@workspace/shared';

interface WorkspaceTabProps {
  tools: ToolConfig[];
  quotas: Partial<Record<ToolId, QuotaState>>;
  quotaSyncStatus: QuotaSyncStatus | null;
  usage: Record<string, UsageStats>;
  creditHistory: CreditHistoryEntry[];
  recentPrompts: RecentPromptEntry[];
  storyboardItems: StoryboardItem[];
  queueTargetTool?: QueueTargetTool;
  rawVideoCount: number;
  audioCount: number;
  outputCount: number;
  activeToolId: ToolId | null;
  lastDispatchedToolId: ToolId | null;
  openToolIds: Set<ToolId>;
  lowCreditThreshold: number;
  autoSubmitOnDispatch: boolean;
  draft: string;
  archiveTitle: string;
  isWorking: boolean;
  onDraftChange: (value: string) => void;
  onArchiveTitleChange: (value: string) => void;
  onClearDraft: () => void;
  onSwitchTool: (toolId: ToolId) => void;
  onRefreshQuota: (e: React.MouseEvent, toolId: ToolId) => void;
  onRefreshAllQuotas: () => void;
  onGrabLatestResponse: () => void;
  onGrabSelection: () => void;
  onGrabAndSplit: () => void;
  onCopyDraft: () => void;
  onDispatchTo: (toolId: ToolId, autoSubmit?: boolean) => void;
  onDispatchTextTo: (
    toolId: ToolId,
    text: string,
    opts?: { markStoryboardId?: string; autoSubmit?: boolean }
  ) => void;
  onToggleAutoSubmit: (v: boolean) => void;
  onArchiveLocally: () => void;
  onSplitAndOpenStoryboard: () => void;
  onOpenStoryboardTab: () => void;
  onOpenArchivesTab: () => void;
}

export function WorkspaceTab({
  tools,
  quotas,
  quotaSyncStatus,
  usage,
  creditHistory,
  recentPrompts,
  storyboardItems,
  queueTargetTool = 'flow',
  rawVideoCount,
  audioCount,
  outputCount,
  activeToolId,
  lastDispatchedToolId,
  openToolIds,
  lowCreditThreshold,
  autoSubmitOnDispatch,
  draft,
  archiveTitle,
  isWorking,
  onDraftChange,
  onArchiveTitleChange,
  onClearDraft,
  onSwitchTool,
  onRefreshQuota,
  onRefreshAllQuotas,
  onGrabLatestResponse,
  onGrabSelection,
  onGrabAndSplit,
  onCopyDraft,
  onDispatchTo,
  onDispatchTextTo,
  onToggleAutoSubmit,
  onArchiveLocally,
  onSplitAndOpenStoryboard,
  onOpenStoryboardTab,
  onOpenArchivesTab
}: WorkspaceTabProps) {
  const [showRecent, setShowRecent] = useState(false);
  const [showArchiveName, setShowArchiveName] = useState(false);

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
  const altLabel = isMac ? '⌥' : 'Alt+';

  const shortcutHints: Record<string, string> = {
    gemini: `${altLabel}1`,
    notebooklm: `${altLabel}2`,
    flow: `${altLabel}3`,
    flowmusic: `${altLabel}4`
  };

  const dispatchableTools = useMemo(
    () => tools.filter((t) => t.supportsPromptDispatch !== false),
    [tools]
  );

  const quickTargetTool = useMemo(() => {
    if (lastDispatchedToolId) {
      const matchedLast = dispatchableTools.find((t) => t.id === lastDispatchedToolId);
      if (matchedLast) return matchedLast;
    }
    if (activeToolId) {
      const matchedActive = dispatchableTools.find((t) => t.id === activeToolId);
      if (matchedActive) return matchedActive;
    }
    return dispatchableTools[0] ?? null;
  }, [dispatchableTools, lastDispatchedToolId, activeToolId]);

  const detectedShotsCount = useMemo(() => splitStoryboardPrompts(draft).length, [draft]);
  const hasDraft = Boolean(draft.trim());

  const nextUndoneIndex = storyboardItems.findIndex((s) => !s.done);
  const nextUndoneShot = nextUndoneIndex >= 0 ? storyboardItems[nextUndoneIndex] : null;
  const doneShots = storyboardItems.filter((s) => s.done).length;
  const totalShots = storyboardItems.length;

  const hasOpenQuotaTool = tools.some(
    (t) =>
      openToolIds.has(t.id) && Boolean(t.quotaRule.selectors?.length || t.quotaRule.regex)
  );

  const isTextPageActive = activeToolId === 'gemini' || activeToolId === 'notebooklm';

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && hasDraft && !isWorking && quickTargetTool) {
      e.preventDefault();
      onDispatchTo(quickTargetTool.id, e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch);
    }
  };

  return (
    <div>
      {/* 5 步创作流水线指引条 */}
      <div className="pipeline-strip">
        <button
          type="button"
          onClick={() => onSwitchTool('gemini')}
          title="第 1 步：在 Gemini / NotebookLM 构思或抓取脚本"
          className={`pipeline-step${
            activeToolId === 'gemini' || activeToolId === 'notebooklm'
              ? ' is-active'
              : hasDraft || totalShots > 0
              ? ' is-done'
              : ''
          }`}
        >
          <span className="pipeline-step-label">① 脚本</span>
          <span className="pipeline-step-meta">{hasDraft ? `${draft.length}字` : '去构思'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenStoryboardTab}
          title="第 2 步：拆分并管理分镜队列"
          className={`pipeline-step${totalShots > 0 ? ' is-done' : ''}`}
        >
          <span className="pipeline-step-label">② 分镜</span>
          <span className="pipeline-step-meta">
            {totalShots > 0 ? `${doneShots}/${totalShots}` : '待拆分'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTool('flow')}
          title="第 3 步：前往 Flow 生成与下载视频片段"
          className={`pipeline-step${
            activeToolId === 'flow' ? ' is-active' : rawVideoCount > 0 ? ' is-done' : ''
          }`}
        >
          <span className="pipeline-step-label">③ 画面</span>
          <span className="pipeline-step-meta">
            {rawVideoCount > 0 ? `${rawVideoCount}段` : '去生成'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSwitchTool('flowmusic')}
          title="第 4 步：前往 Flow Music 生成并下载配乐"
          className={`pipeline-step${
            activeToolId === 'flowmusic' ? ' is-active' : audioCount > 0 ? ' is-done' : ''
          }`}
        >
          <span className="pipeline-step-label">④ 配乐</span>
          <span className="pipeline-step-meta">
            {audioCount > 0 ? `${audioCount}首` : '去配乐'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenArchivesTab}
          title="第 5 步：前往「素材/合成」一键出片"
          className={`pipeline-step${outputCount > 0 ? ' is-done' : ''}`}
        >
          <span className="pipeline-step-label">⑤ 成片</span>
          <span className="pipeline-step-meta">
            {outputCount > 0 ? `${outputCount}部` : rawVideoCount > 0 ? '可合成' : '待素材'}
          </span>
        </button>
      </div>

      {/* 工具快切状态栏 */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 6,
          marginBottom: 5
        }}
      >
        {(() => {
          if (quotaSyncStatus?.state === 'synced') {
            const timeText = quotaSyncStatus.lastSuccessAt
              ? new Date(quotaSyncStatus.lastSuccessAt).toLocaleTimeString()
              : '';
            return (
              <span
                style={{ fontSize: 10, color: 'var(--green)' }}
                title={`已同步到桌面启动器${
                  quotaSyncStatus.profileId ? `（工作区 ${quotaSyncStatus.profileId}）` : ''
                }`}
              >
                ● 桌面已同步{timeText ? ` ${timeText}` : ''}
              </span>
            );
          }
          if (quotaSyncStatus?.state === 'unbound') {
            return (
              <span
                style={{ fontSize: 10, color: 'var(--amber)' }}
                title={`${quotaSyncStatus.message || '未绑定原生通道'}；请在桌面启动器点击「一键绑定通道」`}
              >
                ⚠ 未绑定桌面通道
              </span>
            );
          }
          if (quotaSyncStatus?.state === 'unidentified') {
            return (
              <span
                style={{ fontSize: 10, color: 'var(--amber)' }}
                title={
                  quotaSyncStatus.message ||
                  '当前 Chrome 未携带工作区标识，请通过桌面启动器启动以同步快照'
                }
              >
                ⚠ 未识别工作区
              </span>
            );
          }
          if (quotaSyncStatus?.state === 'failed') {
            const lastOk = quotaSyncStatus.lastSuccessAt
              ? ` · 上次成功 ${new Date(quotaSyncStatus.lastSuccessAt).toLocaleTimeString()}`
              : '';
            return (
              <span
                style={{ fontSize: 10, color: 'var(--red)' }}
                title={`${quotaSyncStatus.message || '快照同步失败'}${lastOk}`}
              >
                ✗ 桌面同步失败
              </span>
            );
          }
          return (
            <span style={{ fontSize: 10, color: 'var(--text-dim)' }}>
              点击卡片切换 · 待同步桌面
            </span>
          );
        })()}
        {hasOpenQuotaTool && (
          <button
            type="button"
            disabled={isWorking}
            onClick={onRefreshAllQuotas}
            className="sp-btn sp-btn-ghost sp-btn-icon"
            title="立即同步所有已打开工具的实时积分额度"
          >
            ↻ 同步额度
          </button>
        )}
      </div>

      {/* 2x2 紧凑工具卡网格 */}
      <div className="tool-grid">
        {tools.map((tool) => {
          const q = quotas[tool.id];
          const u = usage[tool.id];
          const isActive = activeToolId === tool.id;
          const isOpen = openToolIds.has(tool.id);
          const isLowCredit =
            q?.numericValue !== undefined &&
            lowCreditThreshold > 0 &&
            q.numericValue <= lowCreditThreshold;
          const latestDelta = creditHistory.find((c) => c.toolId === tool.id);
          const shortcutHint = shortcutHints[tool.id];

          let subText = '点击打开';
          let subColor = 'var(--text-dim)';
          if (isLowCredit && q) {
            subText = `${q.text} · 低额度`;
            subColor = 'var(--amber)';
          } else if (q?.text) {
            subText = `${q.text}${u?.todayCount ? ` · 今日${u.todayCount}` : ''}`;
            subColor = q.status === 'ok' ? 'var(--green)' : 'var(--text-muted)';
          } else if (u?.todayCount) {
            subText = `今日 ${u.todayCount} 次`;
            subColor = 'var(--text-muted)';
          }

          const tooltipParts = [tool.name, isActive ? '当前页' : isOpen ? '已打开' : '未打开'];
          if (shortcutHint) tooltipParts.push(`快捷键 ${shortcutHint}`);
          if (q?.text) tooltipParts.push(q.text);
          if (q?.updatedAt) tooltipParts.push(`更新 ${new Date(q.updatedAt).toLocaleTimeString()}`);
          if (u) tooltipParts.push(`今日 ${u.todayCount} / 本周 ${u.weekCount}`);
          if (latestDelta) {
            tooltipParts.push(
              `上次变化 ${latestDelta.delta > 0 ? `+${latestDelta.delta}` : latestDelta.delta}`
            );
          }

          return (
            <div
              key={tool.id}
              onClick={() => onSwitchTool(tool.id)}
              title={tooltipParts.join(' · ')}
              className={`tool-card${isLowCredit ? ' is-low-credit' : isActive ? ' is-active' : ''}`}
            >
              <div className="tool-card-top">
                <span className="tool-card-name">{tool.name}</span>
                <div className="tool-card-actions">
                  {shortcutHint && <kbd className="shortcut-kbd">{shortcutHint}</kbd>}
                  {isOpen && (
                    <button
                      type="button"
                      aria-label={`刷新 ${tool.name} 状态`}
                      className="sp-btn sp-btn-ghost sp-btn-icon"
                      title="刷新该工具状态"
                      onClick={(e) => onRefreshQuota(e, tool.id)}
                    >
                      ↻
                    </button>
                  )}
                  <span
                    style={{
                      fontSize: 10,
                      color: isActive
                        ? 'var(--accent)'
                        : isOpen
                        ? 'var(--green)'
                        : 'var(--text-dim)'
                    }}
                  >
                    {isActive ? '● 当前' : isOpen ? '●' : '↗'}
                  </span>
                </div>
              </div>
              <div className="tool-card-sub" style={{ color: subColor }}>
                {subText}
              </div>
            </div>
          );
        })}
      </div>

      {/* 常驻下一条分镜快捷派发条 */}
      {nextUndoneShot && (
        <div className="smart-banner" style={{ marginTop: 0, marginBottom: 9 }}>
          <span
            style={{
              flex: 1,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
            title={nextUndoneShot.text}
          >
            {queueTargetTool === 'flowmusic' ? '🎵' : '🎬'} #{nextUndoneIndex + 1}/{totalShots}:{' '}
            {nextUndoneShot.text.replace(/\s+/g, ' ')}
          </span>
          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            {queueTargetTool === 'flowmusic' ? (
              <>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={(e) =>
                    onDispatchTextTo('flowmusic', nextUndoneShot.text, {
                      markStoryboardId: nextUndoneShot.id,
                      autoSubmit: e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                    })
                  }
                  className="sp-btn sp-btn-solid"
                  title="直接将下一条分镜发往 Flow Music 并标记已完成"
                >
                  ▶ 发 Music
                </button>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={(e) =>
                    onDispatchTextTo('flow', nextUndoneShot.text, {
                      markStoryboardId: nextUndoneShot.id,
                      autoSubmit: e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                    })
                  }
                  className="sp-btn sp-btn-primary"
                >
                  Flow
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={(e) =>
                    onDispatchTextTo('flow', nextUndoneShot.text, {
                      markStoryboardId: nextUndoneShot.id,
                      autoSubmit: e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                    })
                  }
                  className="sp-btn sp-btn-solid"
                  title="直接将下一条分镜发往 Flow 并标记已完成"
                >
                  ▶ 发 Flow
                </button>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={(e) =>
                    onDispatchTextTo('flowmusic', nextUndoneShot.text, {
                      markStoryboardId: nextUndoneShot.id,
                      autoSubmit: e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                    })
                  }
                  className="sp-btn sp-btn-primary"
                >
                  Music
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onOpenStoryboardTab}
              className="sp-btn sp-btn-ghost"
            >
              队列
            </button>
          </div>
        </div>
      )}

      {/* Prompt 跨工具中转站 */}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 5,
            marginBottom: 7
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
            <button
              type="button"
              className="sp-btn sp-btn-primary"
              disabled={isWorking}
              onClick={onGrabLatestResponse}
            >
              抓取回复
            </button>
            {isTextPageActive && (
              <button
                type="button"
                className="sp-btn sp-btn-solid"
                disabled={isWorking}
                onClick={onGrabAndSplit}
                title="抓取当前页面最新回复并一键拆分成多条分镜"
              >
                ⚡ 抓并拆队列
              </button>
            )}
            <button
              type="button"
              className="sp-btn"
              disabled={isWorking}
              onClick={onGrabSelection}
            >
              抓选中
            </button>
            <button
              type="button"
              className="sp-btn"
              disabled={recentPrompts.length === 0}
              title={
                recentPrompts.length === 0
                  ? '发送提示词后自动保留最近 10 条记录'
                  : '选择最近发送过的提示词'
              }
              onClick={() => setShowRecent((v) => !v)}
            >
              最近{recentPrompts.length > 0 ? ` (${recentPrompts.length})` : ''} ▾
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="sp-btn"
              disabled={!hasDraft}
              onClick={onCopyDraft}
            >
              复制
            </button>
            {draft && (
              <button
                type="button"
                className="sp-btn sp-btn-ghost"
                onClick={onClearDraft}
              >
                清空
              </button>
            )}
          </div>
        </div>

        {showRecent && recentPrompts.length > 0 && (
          <div className="recent-popover">
            {recentPrompts.map((entry) => {
              const targetName =
                tools.find((t) => t.id === entry.targetToolId)?.name ?? entry.targetToolId;
              return (
                <div key={entry.id} className="recent-item-wrap">
                  <button
                    type="button"
                    className="recent-item"
                    onClick={() => {
                      onDraftChange(entry.text);
                      setShowRecent(false);
                    }}
                  >
                    <span className="recent-item-text">{entry.text.replace(/\s+/g, ' ')}</span>
                    <span className="recent-item-tag">{targetName}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isWorking}
                    className="sp-btn sp-btn-ghost sp-btn-icon"
                    title={`直接重发到 ${targetName}`}
                    onClick={(e) => {
                      setShowRecent(false);
                      onDispatchTextTo(entry.targetToolId, entry.text, {
                        autoSubmit: e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                      });
                    }}
                  >
                    ↗
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <textarea
          className="sp-textarea"
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={handleTextareaKeyDown}
          placeholder="粘贴或抓取提示词 / 分镜脚本；多段内容将自动提示拆分成队列..."
          rows={5}
        />

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 6,
            marginTop: 5,
            fontSize: 10,
            color: 'var(--text-dim)'
          }}
        >
          <span>
            {draft.length} 字
            {quickTargetTool
              ? ` · ${isMac ? '⌘↵' : 'Ctrl+↵'} → ${quickTargetTool.name}`
              : ''}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <label
              className={`auto-submit-pill${autoSubmitOnDispatch ? ' is-on' : ''}`}
              title="开启后派发 Prompt 时将自动点击发送/生成按钮；按住 Shift 点击任意发送按钮可单次反转"
            >
              <input
                type="checkbox"
                checked={autoSubmitOnDispatch}
                onChange={(e) => onToggleAutoSubmit(e.target.checked)}
                style={{ margin: 0 }}
              />
              <span>自动发送</span>
            </label>
            <button
              type="button"
              className={`sp-btn sp-btn-icon ${
                showArchiveName || archiveTitle.trim() ? 'sp-btn-primary' : 'sp-btn-ghost'
              }`}
              onClick={() => setShowArchiveName((v) => !v)}
            >
              {archiveTitle.trim() ? '已设文件名 ▾' : '命名归档'}
            </button>
          </div>
        </div>

        {(showArchiveName || archiveTitle.trim()) && (
          <input
            className="sp-input"
            value={archiveTitle}
            onChange={(e) => onArchiveTitleChange(e.target.value)}
            placeholder="可选：自定义归档文件名（留空则按首行自动命名）"
            style={{ marginTop: 6, fontSize: 11 }}
          />
        )}

        {detectedShotsCount >= 2 && (
          <div className="smart-banner">
            <span>检测到 {detectedShotsCount} 段内容</span>
            <button
              type="button"
              className="sp-btn sp-btn-solid"
              onClick={onSplitAndOpenStoryboard}
            >
              一键拆成 {detectedShotsCount} 条分镜 →
            </button>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
          {dispatchableTools.map((t) => {
            const isQuick = quickTargetTool?.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={isWorking || !hasDraft}
                onClick={(e) =>
                  onDispatchTo(t.id, e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch)
                }
                title={`${
                  isQuick ? `默认快捷键发送目标（${isMac ? '⌘+Enter' : 'Ctrl+Enter'}）· ` : ''
                }Shift+点击可临时${autoSubmitOnDispatch ? '仅填充不发送' : '填充并自动发送'}`}
                className={`sp-btn${isQuick && hasDraft ? ' sp-btn-primary' : ''}`}
                style={{ padding: '5px 8px' }}
              >
                {autoSubmitOnDispatch ? '⚡' : '↗'} {t.name}
              </button>
            );
          })}
          <button
            type="button"
            disabled={isWorking || !hasDraft}
            onClick={onArchiveLocally}
            className="sp-btn sp-btn-green"
            style={{ padding: '5px 10px', marginLeft: 'auto' }}
          >
            一键归档
          </button>
        </div>
      </div>
    </div>
  );
}