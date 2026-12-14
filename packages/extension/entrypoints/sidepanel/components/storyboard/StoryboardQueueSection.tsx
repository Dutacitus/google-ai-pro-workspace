import { Fragment, memo, useState } from 'react';
import {
  QueueTargetTool,
  StoryboardItem,
  storyboardItemLabels,
  ToolId
} from '@workspace/shared';
import type { BatchQueueRunnerController } from '../../hooks/useBatchQueueRunner';

interface StoryboardQueueSectionProps {
  draft: string;
  storyboardItems: StoryboardItem[];
  queueTargetTool: QueueTargetTool;
  autoSubmitOnDispatch: boolean;
  isWorking: boolean;
  batchRunner?: BatchQueueRunnerController;
  onPullStoryboardInbox?: () => void;
  onQueueTargetToolChange?: (target: QueueTargetTool) => void;
  onSplitFromDraft: (mode: 'replace' | 'append') => void;
  onPolishQueueContinuity: (autoSubmit?: boolean) => void;
  onGenerateBridgeShot: (prevText: string, nextText: string, autoSubmit?: boolean) => void;
  onToggleStoryboardDone: (id: string) => void;
  onUpdateStoryboardItem: (id: string, text: string) => void;
  onMoveStoryboardItem: (id: string, delta: -1 | 1) => void;
  onAddStoryboardItem: (text: string) => void;
  onResetAllStoryboard: () => void;
  onRemoveStoryboardItem: (id: string) => void;
  onClearCompletedStoryboard: () => void;
  onToggleStoryboardKind?: (id: string) => void;
  onCycleStoryboardRepeat?: (id: string) => void;
  onUnlinkStoryboardDownload?: (id: string) => void;
  onGrabAndSplit?: () => void;
  onDispatchTextTo: (
    toolId: ToolId,
    text: string,
    opts?: { markStoryboardId?: string; autoSubmit?: boolean }
  ) => void;
  onApplyTemplateToDraft: (renderedText: string) => void;
}

export const StoryboardQueueSection = memo(function StoryboardQueueSection({
  draft,
  storyboardItems,
  queueTargetTool,
  autoSubmitOnDispatch,
  isWorking,
  batchRunner,
  onPullStoryboardInbox,
  onQueueTargetToolChange,
  onSplitFromDraft,
  onPolishQueueContinuity,
  onGenerateBridgeShot,
  onToggleStoryboardDone,
  onUpdateStoryboardItem,
  onMoveStoryboardItem,
  onAddStoryboardItem,
  onResetAllStoryboard,
  onRemoveStoryboardItem,
  onClearCompletedStoryboard,
  onToggleStoryboardKind,
  onCycleStoryboardRepeat,
  onUnlinkStoryboardDownload,
  onGrabAndSplit,
  onDispatchTextTo,
  onApplyTemplateToDraft
}: StoryboardQueueSectionProps) {
  const [showAddShot, setShowAddShot] = useState(false);
  const [newShotText, setNewShotText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [showBatchConfig, setShowBatchConfig] = useState(false);

  const handleSaveShotEdit = (id: string) => {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    onUpdateStoryboardItem(id, trimmed);
    setEditingId(null);
    setEditingText('');
  };

  const handleConfirmAddShot = () => {
    if (!newShotText.trim()) return;
    onAddStoryboardItem(newShotText.trim());
    setNewShotText('');
    setShowAddShot(false);
  };

  const doneCount = storyboardItems.filter((s) => s.done).length;
  const hasDone = doneCount > 0;
  const nextUndoneIndex = storyboardItems.findIndex((s) => !s.done);
  const nextUndone = nextUndoneIndex >= 0 ? storyboardItems[nextUndoneIndex] : null;
  const progressPct =
    storyboardItems.length > 0 ? Math.round((doneCount / storyboardItems.length) * 100) : 0;
  const isMusicPrimary = queueTargetTool === 'flowmusic';
  const labels = storyboardItemLabels(storyboardItems);
  const downloadedCount = storyboardItems.filter((s) => s.downloadedFile).length;
  const shotCount = storyboardItems.filter((s) => s.kind !== 'music').length;
  const progressText = `${doneCount}/${storyboardItems.length}`;

  const send = (toolId: ToolId, item: StoryboardItem, shiftKey: boolean) =>
    onDispatchTextTo(toolId, item.text, {
      markStoryboardId: item.id,
      autoSubmit: shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
    });
  const nextGoesToMusic = nextUndone?.kind === 'music' || isMusicPrimary;

  return (
    <div style={{ marginBottom: 14 }}>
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
            分镜派发队列 ({progressText}
            {downloadedCount > 0 ? ` · 已下载 ${downloadedCount}` : ''})
          </span>
          {onQueueTargetToolChange && (
            <div
              role="group"
              aria-label="队列默认发往目标工具"
              style={{ display: 'inline-flex', gap: 2 }}
              title="选择本队列「下一条」优先发往 Flow 视频还是 Flow Music 音乐"
            >
              <button
                type="button"
                aria-pressed={!isMusicPrimary}
                className={`brief-mode-btn${!isMusicPrimary ? ' is-active' : ''}`}
                onClick={() => onQueueTargetToolChange('flow')}
              >
                🎬 Flow
              </button>
              <button
                type="button"
                aria-pressed={isMusicPrimary}
                className={`brief-mode-btn${isMusicPrimary ? ' is-active' : ''}`}
                onClick={() => onQueueTargetToolChange('flowmusic')}
              >
                🎵 Music
              </button>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {onPullStoryboardInbox && (
            <button
              type="button"
              disabled={isWorking}
              onClick={onPullStoryboardInbox}
              className="sp-btn sp-btn-ghost sp-btn-icon"
              title="从本地 MCP / Native Host 收件箱拉取外部推送的分镜"
            >
              ↻ 收件箱
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAddShot((v) => !v)}
            className="sp-btn sp-btn-ghost sp-btn-icon"
          >
            {showAddShot ? '取消' : '+ 手动添加'}
          </button>
          {onGrabAndSplit && (
            <button
              type="button"
              disabled={isWorking}
              onClick={onGrabAndSplit}
              className="sp-btn sp-btn-primary sp-btn-icon"
              title="抓取当前网页最新的 AI 回复并拆成分镜（覆盖当前队列）"
            >
              ⚡ 抓回复并拆分
            </button>
          )}
          {shotCount >= 2 && (
            <button
              type="button"
              disabled={isWorking}
              onClick={(e) =>
                onPolishQueueContinuity(
                  e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                )
              }
              className="sp-btn sp-btn-primary sp-btn-icon"
              title="结合视觉风格，一键让 Gemini 优化当前全部分镜的跨镜衔接、动势延续与画风统一"
            >
              ✨ 衔接优化
            </button>
          )}
          {storyboardItems.length > 0 && draft.trim() ? (
            <>
              <button
                type="button"
                onClick={() => onSplitFromDraft('append')}
                className="sp-btn sp-btn-primary sp-btn-icon"
              >
                追加拆分
              </button>
              <button
                type="button"
                onClick={() => onSplitFromDraft('replace')}
                className="sp-btn sp-btn-solid sp-btn-icon"
              >
                覆盖拆分
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={() => onSplitFromDraft('replace')}
              className="sp-btn sp-btn-solid"
            >
              从草稿拆分
            </button>
          )}
          {hasDone && (
            <>
              <button
                type="button"
                onClick={onResetAllStoryboard}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="将全部分镜重新标记为未完成"
              >
                重置状态
              </button>
              <button
                type="button"
                onClick={onClearCompletedStoryboard}
                className="sp-btn sp-btn-ghost sp-btn-icon"
              >
                清除已发
              </button>
            </>
          )}
        </div>
      </div>

      {storyboardItems.length > 0 && (
        <div className="progress-bar" title={`发送进度：${progressText}`}>
          <div className="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      )}

      {batchRunner && storyboardItems.length > 0 && (
        <div className="batch-runner-bar" aria-label="自动批量派发控制台">
          <div className="batch-runner-top">
            <div className="batch-runner-status">
              <span className={`batch-status-dot is-${batchRunner.status}`} />
              <span>
                {batchRunner.status === 'idle' &&
                  `自动批量 · 间隔 ${batchRunner.config.baseDelaySec}~${batchRunner.config.baseDelaySec + batchRunner.config.jitterSec}s`}
                {batchRunner.status === 'running' &&
                  `派发中（第 ${batchRunner.currentIndex + 1} 项${
                    batchRunner.currentTotalAttempts > 1 && batchRunner.currentAttempt > 0
                      ? ` · 第 ${batchRunner.currentAttempt}/${batchRunner.currentTotalAttempts} 抽`
                      : ''
                  }）…`}
                {batchRunner.status === 'waiting_download' &&
                  `等待下载关联（${batchRunner.countdownSec}s 后超时继续）`}
                {batchRunner.status === 'waiting_cooldown' &&
                  `冷却倒计时 ${batchRunner.countdownSec}s…`}
                {batchRunner.status === 'paused' && '已暂停批量派发'}
                {batchRunner.status === 'completed' &&
                  `本轮完成 ${batchRunner.completedInRun} 条`}
              </span>
            </div>

            <div className="batch-runner-actions">
              {(batchRunner.status === 'idle' || batchRunner.status === 'completed') && (
                <button
                  type="button"
                  disabled={!nextUndone || isWorking}
                  onClick={batchRunner.start}
                  className="sp-btn sp-btn-solid sp-btn-icon"
                  title="按顺序自动派发未完成分镜，并在限流/满队/策略拦截时自动暂停"
                >
                  ▶ 自动批量
                </button>
              )}

              {(batchRunner.status === 'running' ||
                batchRunner.status === 'waiting_download' ||
                batchRunner.status === 'waiting_cooldown') && (
                <>
                  {(batchRunner.status === 'waiting_download' ||
                    batchRunner.status === 'waiting_cooldown') && (
                    <button
                      type="button"
                      onClick={batchRunner.advanceNow}
                      className="sp-btn sp-btn-primary sp-btn-icon"
                    >
                      ⏭ 立即下一条
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => batchRunner.pause()}
                    className="sp-btn sp-btn-ghost sp-btn-icon"
                  >
                    ⏸ 暂停
                  </button>
                  <button
                    type="button"
                    onClick={batchRunner.stop}
                    className="sp-btn sp-btn-ghost sp-btn-icon"
                  >
                    ⏹ 停止
                  </button>
                </>
              )}

              {batchRunner.status === 'paused' && (
                <>
                  <button
                    type="button"
                    disabled={!nextUndone || isWorking}
                    onClick={batchRunner.resume}
                    className="sp-btn sp-btn-solid sp-btn-icon"
                  >
                    ▶ 继续
                  </button>
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={batchRunner.skipCurrent}
                    className="sp-btn sp-btn-ghost sp-btn-icon"
                  >
                    ⏭ 跳过当前
                  </button>
                  <button
                    type="button"
                    onClick={batchRunner.stop}
                    className="sp-btn sp-btn-ghost sp-btn-icon"
                  >
                    ⏹ 停止
                  </button>
                </>
              )}

              <button
                type="button"
                aria-expanded={showBatchConfig}
                aria-label="批量冷却与并发设置"
                onClick={() => setShowBatchConfig((v) => !v)}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="调整批量发送间隔、随机抖动、自动提交与下载等待"
              >
                ⚙
              </button>
            </div>
          </div>

          {batchRunner.pauseReason && (
            <div className="batch-runner-alert">{batchRunner.pauseReason}</div>
          )}

          {showBatchConfig && (
            <div className="batch-runner-config">
              <label className="batch-cfg-field">
                <span>基准间隔(s)</span>
                <input
                  type="number"
                  min={2}
                  max={300}
                  value={batchRunner.config.baseDelaySec}
                  onChange={(e) =>
                    batchRunner.updateConfig({ baseDelaySec: Number(e.target.value) })
                  }
                />
              </label>
              <label className="batch-cfg-field">
                <span>随机抖动(s)</span>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={batchRunner.config.jitterSec}
                  onChange={(e) => batchRunner.updateConfig({ jitterSec: Number(e.target.value) })}
                />
              </label>
              <label className="batch-cfg-check">
                <input
                  type="checkbox"
                  checked={batchRunner.config.autoSubmit}
                  onChange={(e) => batchRunner.updateConfig({ autoSubmit: e.target.checked })}
                />
                <span>自动提交</span>
              </label>
              <label className="batch-cfg-check">
                <input
                  type="checkbox"
                  checked={batchRunner.config.waitForDownload}
                  onChange={(e) =>
                    batchRunner.updateConfig({ waitForDownload: e.target.checked })
                  }
                />
                <span>等上条下载</span>
              </label>
              {batchRunner.config.waitForDownload && (
                <label className="batch-cfg-field">
                  <span>超时(s)</span>
                  <input
                    type="number"
                    min={15}
                    max={600}
                    value={batchRunner.config.downloadTimeoutSec}
                    onChange={(e) =>
                      batchRunner.updateConfig({ downloadTimeoutSec: Number(e.target.value) })
                    }
                  />
                </label>
              )}
            </div>
          )}
        </div>
      )}

      {showAddShot && (
        <div className="sp-card" style={{ marginBottom: 8 }}>
          <textarea
            className="sp-textarea"
            rows={2}
            autoFocus
            value={newShotText}
            onChange={(e) => setNewShotText(e.target.value)}
            placeholder="输入单条分镜画面描述..."
            style={{ fontSize: 11, marginBottom: 6, background: 'var(--bg)' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
            <button
              type="button"
              className="sp-btn sp-btn-ghost"
              onClick={() => {
                setShowAddShot(false);
                setNewShotText('');
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="sp-btn sp-btn-green"
              onClick={handleConfirmAddShot}
            >
              加入队列
            </button>
          </div>
        </div>
      )}

      {nextUndone && (
        <div className="smart-banner" style={{ marginTop: 0, marginBottom: 8 }}>
          <span>▶ 下一条（{labels[nextUndoneIndex]}）</span>
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              disabled={isWorking}
              onClick={(e) => send(nextGoesToMusic ? 'flowmusic' : 'flow', nextUndone, e.shiftKey)}
              className="sp-btn sp-btn-solid"
            >
              {nextGoesToMusic ? '发给 Music' : '发给 Flow'}
            </button>
            {nextUndone.kind !== 'music' && (
              <button
                type="button"
                disabled={isWorking}
                onClick={(e) => send(nextGoesToMusic ? 'flow' : 'flowmusic', nextUndone, e.shiftKey)}
                className="sp-btn sp-btn-primary"
              >
                {nextGoesToMusic ? 'Flow' : 'Music'}
              </button>
            )}
          </div>
        </div>
      )}

      {storyboardItems.length === 0 ? (
        <div
          className="sp-card"
          style={{ fontSize: 11, color: 'var(--text-dim)', lineHeight: 1.5 }}
        >
          暂无分镜任务。在下方选择「连贯分镜」模板直发 Gemini，或在「工作台」抓取回复后一键拆分；现有零散脚本也可拆分后点右上角「✨ 衔接优化」。
        </div>
      ) : (
        storyboardItems.map((item, idx) => {
          const isEditing = editingId === item.id;
          const nextItem =
            idx < storyboardItems.length - 1 ? storyboardItems[idx + 1] : null;
          const label = labels[idx];
          const isMusicItem = item.kind === 'music';
          const bridgeTo = !isMusicItem && nextItem?.kind !== 'music' ? nextItem : null;
          const status = item.downloadedFile ? '（已下载）' : item.done ? '（已发 · 待下载）' : '';
          return (
            <Fragment key={item.id}>
              <div
                className="sp-card"
                style={{
                  marginBottom: 7,
                  borderColor:
                    batchRunner?.currentItemId === item.id &&
                    batchRunner.status !== 'idle' &&
                    batchRunner.status !== 'completed'
                      ? 'var(--accent)'
                      : item.done
                      ? 'var(--green)'
                      : undefined,
                  opacity: item.done ? 0.78 : 1
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 5
                  }}
                >
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 11,
                      color: item.done ? 'var(--green)' : 'var(--accent)',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      aria-label={`标记${label} 为已发送`}
                      checked={item.done}
                      onChange={() => onToggleStoryboardDone(item.id)}
                    />
                    <span>
                      {isMusicItem ? '🎵 ' : ''}
                      {label} {status}
                    </span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                    {onCycleStoryboardRepeat && !isMusicItem && (
                      <button
                        type="button"
                        aria-label={`切换${label}多抽次数`}
                        className={`sp-btn sp-btn-ghost sp-btn-icon repeat-btn${
                          (item.repeatCount ?? 1) > 1 ? ' is-active' : ''
                        }`}
                        onClick={() => onCycleStoryboardRepeat(item.id)}
                        title="批量抽卡次数（点击切换 ×1 / ×2 / ×3）"
                      >
                        ×{item.repeatCount ?? 1}
                      </button>
                    )}
                    {onToggleStoryboardKind && (
                      <button
                        type="button"
                        aria-label={`将${label} 改为${isMusicItem ? '画面分镜' : '配乐'}`}
                        className="sp-btn sp-btn-ghost sp-btn-icon"
                        onClick={() => onToggleStoryboardKind(item.id)}
                        title={isMusicItem ? '改为画面分镜' : '改为配乐（只发给 Flow Music）'}
                      >
                        {isMusicItem ? '🎬' : '🎵'}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`上移${label}`}
                      disabled={idx === 0}
                      className="sp-btn sp-btn-ghost sp-btn-icon"
                      onClick={() => onMoveStoryboardItem(item.id, -1)}
                      title="上移"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`下移${label}`}
                      disabled={idx === storyboardItems.length - 1}
                      className="sp-btn sp-btn-ghost sp-btn-icon"
                      onClick={() => onMoveStoryboardItem(item.id, 1)}
                      title="下移"
                    >
                      ↓
                    </button>
                    {!isEditing && (
                      <button
                        type="button"
                        aria-label={`编辑${label}`}
                        className="sp-btn sp-btn-ghost sp-btn-icon"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditingText(item.text);
                        }}
                      >
                        编辑
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`删除${label}`}
                      className="sp-btn sp-btn-ghost sp-btn-icon"
                      onClick={() => onRemoveStoryboardItem(item.id)}
                    >
                      ×
                    </button>
                  </div>
                </div>

                {item.downloadedFile && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: 10,
                      color: 'var(--text-dim)',
                      marginBottom: 5
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      ↓ {item.downloadedFile}
                    </span>
                    {onUnlinkStoryboardDownload && (
                      <button
                        type="button"
                        className="sp-btn sp-btn-ghost sp-btn-icon"
                        onClick={() => onUnlinkStoryboardDownload(item.id)}
                        title="这个文件不是本条生成的"
                      >
                        取消关联
                      </button>
                    )}
                  </div>
                )}

                {isEditing ? (
                  <div>
                    <textarea
                      className="sp-textarea"
                      rows={3}
                      autoFocus
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveShotEdit(item.id);
                        } else if (e.key === 'Escape') {
                          setEditingId(null);
                          setEditingText('');
                        }
                      }}
                      style={{ fontSize: 11, marginBottom: 6 }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
                      <button
                        type="button"
                        className="sp-btn sp-btn-ghost"
                        onClick={() => {
                          setEditingId(null);
                          setEditingText('');
                        }}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="sp-btn sp-btn-solid"
                        onClick={() => handleSaveShotEdit(item.id)}
                      >
                        保存
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      onClick={() => {
                        setEditingId(item.id);
                        setEditingText(item.text);
                      }}
                      title="点击直接编辑此条分镜"
                      style={{
                        fontSize: 12,
                        color: 'var(--text)',
                        lineHeight: 1.45,
                        marginBottom: 7,
                        whiteSpace: 'pre-wrap',
                        cursor: 'text'
                      }}
                    >
                      {item.text}
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {!isMusicItem && (
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={(e) => send('flow', item, e.shiftKey)}
                          className={`sp-btn${!isMusicPrimary ? ' sp-btn-primary' : ''}`}
                        >
                          ↗ Flow
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isWorking}
                        onClick={(e) => send('flowmusic', item, e.shiftKey)}
                        className={`sp-btn${isMusicPrimary || isMusicItem ? ' sp-btn-primary' : ''}`}
                      >
                        ↗ Flow Music
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyTemplateToDraft(item.text)}
                        className="sp-btn sp-btn-ghost"
                        style={{ marginLeft: 'auto' }}
                      >
                        填草稿
                      </button>
                    </div>
                  </>
                )}
              </div>

              {bridgeTo && (
                <div className="shot-bridge-row">
                  <span className="shot-bridge-line" />
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={(e) =>
                      onGenerateBridgeShot(
                        item.text,
                        bridgeTo.text,
                        e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                      )
                    }
                    className="shot-bridge-btn"
                    title={`让 Gemini 为${label} 与${labels[idx + 1]} 之间生成 3 种可选过渡桥接镜头`}
                  >
                    ↕ 衔接 {label.replace('分镜 ', '')}→{labels[idx + 1].replace('分镜 ', '')} ·
                    生成过渡镜
                  </button>
                  <span className="shot-bridge-line" />
                </div>
              )}
            </Fragment>
          );
        })
      )}
    </div>
  );
});
