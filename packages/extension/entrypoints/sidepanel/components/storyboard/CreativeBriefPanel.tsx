import { useMemo, useState } from 'react';
import {
  BriefPreset,
  TEMPLATE_ASPECT_OPTIONS,
  TEMPLATE_AVOID_PRESETS,
  TEMPLATE_MOOD_PRESETS,
  TEMPLATE_MUSIC_AVOID_PRESETS,
  TEMPLATE_MUSIC_STYLE_PRESETS,
  TEMPLATE_STYLE_PRESETS,
  TemplateAspectRatio,
  TemplateBrief
} from '@workspace/shared';
import {
  SHOT_COUNT_OPTIONS,
  StylePresetMode,
  TemplateDomainFilter,
  toggleDelimitedItem
} from './constants';

interface CreativeBriefPanelProps {
  draft: string;
  templateBrief: TemplateBrief;
  briefPresets: BriefPreset[];
  activeDomainFilter: TemplateDomainFilter;
  stylePresetMode: StylePresetMode;
  topicInputRef: React.RefObject<HTMLTextAreaElement | null>;
  onStylePresetModeChange: (mode: StylePresetMode) => void;
  onUpdateTemplateBrief: (patch: Partial<TemplateBrief>) => void;
  onBriefBlur?: () => void;
  onResetBriefExtras: () => void;
  onSaveBriefPreset?: (name: string) => void;
  onApplyBriefPreset?: (presetId: string) => void;
  onDeleteBriefPreset?: (presetId: string) => void;
}

export function CreativeBriefPanel({
  draft,
  templateBrief,
  briefPresets,
  activeDomainFilter,
  stylePresetMode,
  topicInputRef,
  onStylePresetModeChange,
  onUpdateTemplateBrief,
  onBriefBlur,
  onResetBriefExtras,
  onSaveBriefPreset,
  onApplyBriefPreset,
  onDeleteBriefPreset
}: CreativeBriefPanelProps) {
  const [showBriefDrawer, setShowBriefDrawer] = useState(false);
  const [showSavePresetBar, setShowSavePresetBar] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');

  const activeAvoidSet = useMemo(
    () =>
      new Set(
        (templateBrief.avoid ?? '')
          .split(/[、,，]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      ),
    [templateBrief.avoid]
  );

  const extraFilledCount = [
    templateBrief.subject?.trim(),
    templateBrief.scene?.trim(),
    templateBrief.aspectRatio,
    templateBrief.shotCount,
    templateBrief.mood?.trim(),
    templateBrief.avoid?.trim()
  ].filter(Boolean).length;

  const hasBriefInput = Boolean(
    templateBrief.topic.trim() || templateBrief.style?.trim() || extraFilledCount > 0
  );

  const isMusicContext =
    stylePresetMode === 'music' ||
    (stylePresetMode === 'auto' && activeDomainFilter === 'music');

  const activeStylePresets = isMusicContext
    ? TEMPLATE_MUSIC_STYLE_PRESETS
    : TEMPLATE_STYLE_PRESETS;

  const activeAvoidPresets = useMemo(
    () =>
      isMusicContext
        ? [...TEMPLATE_MUSIC_AVOID_PRESETS, ...TEMPLATE_AVOID_PRESETS]
        : TEMPLATE_AVOID_PRESETS,
    [isMusicContext]
  );

  const handleConfirmSavePreset = () => {
    const clean = presetNameInput.trim();
    if (!clean || !onSaveBriefPreset) return;
    onSaveBriefPreset(clean);
    setPresetNameInput('');
    setShowSavePresetBar(false);
  };

  return (
    <div className="brief-panel">
      <div className="brief-header">
        <span className="brief-title">创作简报 · 结构化锁定主体与风格</span>
        <div style={{ display: 'flex', gap: 4 }}>
          {draft.trim() && (
            <button
              type="button"
              aria-label="将当前草稿填入创作简报主题"
              className="sp-btn sp-btn-ghost sp-btn-icon"
              onClick={() => onUpdateTemplateBrief({ topic: draft.trim() })}
              title="把下方或主工作区当前草稿填入主题"
            >
              ← 用草稿
            </button>
          )}
          {onSaveBriefPreset && hasBriefInput && (
            <button
              type="button"
              aria-expanded={showSavePresetBar}
              aria-label="将当前创作简报存为命名方案"
              className="sp-btn sp-btn-ghost sp-btn-icon"
              onClick={() => setShowSavePresetBar((v) => !v)}
              title="把当前主题/风格/主体/场景/避坑存为可复用方案"
            >
              {showSavePresetBar ? '取消' : '+ 存为预设'}
            </button>
          )}
          {(templateBrief.topic.trim() || templateBrief.style?.trim()) && (
            <button
              type="button"
              aria-label="清空主题与风格"
              className="sp-btn sp-btn-ghost sp-btn-icon"
              onClick={() => onUpdateTemplateBrief({ topic: '', style: '' })}
              title="清空主题与风格输入"
            >
              清空
            </button>
          )}
        </div>
      </div>

      {showSavePresetBar && onSaveBriefPreset && (
        <div style={{ display: 'flex', gap: 5, marginBottom: 6 }}>
          <input
            className="sp-input"
            aria-label="简报预设名称"
            autoFocus
            value={presetNameInput}
            onChange={(e) => setPresetNameInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleConfirmSavePreset();
              if (e.key === 'Escape') {
                setShowSavePresetBar(false);
                setPresetNameInput('');
              }
            }}
            placeholder="输入方案名称（如：赛博快递员）"
            style={{ flex: 1, fontSize: 11, background: 'var(--bg)' }}
          />
          <button
            type="button"
            aria-label="保存简报预设"
            className="sp-btn sp-btn-green"
            onClick={handleConfirmSavePreset}
          >
            保存
          </button>
        </div>
      )}

      {briefPresets.length > 0 && (
        <div className="brief-presets-bar" role="group" aria-label="已保存的创作简报方案">
          {briefPresets.map((preset) => (
            <span key={preset.id} className="brief-preset-pill">
              <button
                type="button"
                className="brief-preset-apply"
                aria-label={`套用简报方案 ${preset.name}`}
                onClick={() => onApplyBriefPreset?.(preset.id)}
                title={preset.brief.topic || preset.brief.style || preset.name}
              >
                📌 {preset.name}
              </button>
              {onDeleteBriefPreset && (
                <button
                  type="button"
                  className="brief-preset-del"
                  aria-label={`删除简报方案 ${preset.name}`}
                  onClick={() => onDeleteBriefPreset(preset.id)}
                  title={`删除方案「${preset.name}」`}
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      <textarea
        ref={topicInputRef}
        className="sp-textarea brief-topic-input"
        aria-label="核心创意与主题"
        rows={2}
        value={templateBrief.topic}
        onChange={(e) => onUpdateTemplateBrief({ topic: e.target.value })}
        onBlur={onBriefBlur}
        placeholder={
          isMusicContext
            ? '歌曲主题 / 情绪场景 {{主题}}（如：深夜雨声窗边的温暖咖啡馆学习配乐；先发 Gemini 写词再发 Flow Music）'
            : '核心创意/主题 {{主题}}（如：失眠快递员在暴雨霓虹高架桥下修理摩托车；也可用「灵感澄清」自动反问补全）'
        }
      />

      <input
        className="sp-input"
        aria-label={isMusicContext ? '音乐曲风与音色' : '视觉风格'}
        value={templateBrief.style ?? ''}
        onChange={(e) => onUpdateTemplateBrief({ style: e.target.value })}
        onBlur={onBriefBlur}
        placeholder={
          isMusicContext
            ? '音乐曲风 {{风格}}（如：Lo-Fi 治愈、City Pop 都市，直发 Flow Music 自动转纯正英文）'
            : '视觉风格 {{风格}}（如：王家卫胶片，直发 Flow 时中英文预设自动转纯正英文）'
        }
        style={{ marginBottom: 6, fontSize: 11, background: 'var(--bg)' }}
      />

      <div className="brief-preset-mode-bar">
        <span className="brief-field-label" style={{ marginBottom: 0 }}>
          {isMusicContext ? '🎵 常用音乐曲风：' : '🎬 常用视觉风格：'}
        </span>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            aria-pressed={!isMusicContext}
            className={`brief-mode-btn${!isMusicContext ? ' is-active' : ''}`}
            onClick={() => onStylePresetModeChange('visual')}
          >
            视觉风格
          </button>
          <button
            type="button"
            aria-pressed={isMusicContext}
            className={`brief-mode-btn${isMusicContext ? ' is-active' : ''}`}
            onClick={() => onStylePresetModeChange('music')}
          >
            🎵 音乐曲风
          </button>
        </div>
      </div>

      <div className="chip-row" style={{ marginBottom: 6 }}>
        {activeStylePresets.map((preset) => {
          const active = templateBrief.style === preset.label;
          return (
            <button
              key={preset.label}
              type="button"
              aria-pressed={active}
              title={preset.zhHint}
              className={`preset-chip${active ? ' is-active' : ''}`}
              onClick={() =>
                onUpdateTemplateBrief({
                  style: active ? '' : preset.label
                })
              }
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        aria-expanded={showBriefDrawer}
        className="brief-drawer-toggle"
        onClick={() => setShowBriefDrawer((v) => !v)}
      >
        <span>
          {showBriefDrawer ? '▾' : '▸'} 精准创作细化（主体 · 场景 · 画幅 · 镜头数 · 情绪 · 避坑）
        </span>
        {extraFilledCount > 0 && <span className="brief-count-badge">已设 {extraFilledCount} 项</span>}
      </button>

      {showBriefDrawer && (
        <div className="brief-drawer-body">
          <div className="brief-field-group">
            <label className="brief-field-label">锁定主体特征 {'{{主体}}'}</label>
            <input
              className="sp-input"
              aria-label="锁定主体特征"
              value={templateBrief.subject ?? ''}
              onChange={(e) => onUpdateTemplateBrief({ subject: e.target.value })}
              onBlur={onBriefBlur}
              placeholder="固定外貌/穿搭/材质（如：穿深墨绿防水风衣的短发女摄影师）"
              style={{ fontSize: 11, background: 'var(--bg)' }}
            />
          </div>

          <div className="brief-field-group">
            <label className="brief-field-label">锁定场景光影 {'{{场景}}'}</label>
            <input
              className="sp-input"
              aria-label="锁定场景光影"
              value={templateBrief.scene ?? ''}
              onChange={(e) => onUpdateTemplateBrief({ scene: e.target.value })}
              onBlur={onBriefBlur}
              placeholder="具体环境/时段/主光源方向（如：深夜潮湿老街石板路、冷青霓虹侧逆光）"
              style={{ fontSize: 11, background: 'var(--bg)' }}
            />
          </div>

          <div className="brief-grid-2">
            <div className="brief-field-group">
              <label className="brief-field-label">画幅比例 {'{{画幅}}'}</label>
              <select
                className="sp-select"
                aria-label="画幅比例"
                value={templateBrief.aspectRatio ?? ''}
                onChange={(e) =>
                  onUpdateTemplateBrief({
                    aspectRatio: (e.target.value || undefined) as TemplateAspectRatio | undefined
                  })
                }
                style={{ width: '100%', fontSize: 11, background: 'var(--bg)' }}
              >
                <option value="">随模板默认</option>
                {TEMPLATE_ASPECT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="brief-field-group">
              <label className="brief-field-label">镜头数量 {'{{镜头数}}'}</label>
              <select
                className="sp-select"
                aria-label="镜头数量"
                value={templateBrief.shotCount ? String(templateBrief.shotCount) : ''}
                onChange={(e) =>
                  onUpdateTemplateBrief({
                    shotCount: e.target.value ? Number(e.target.value) : undefined
                  })
                }
                style={{ width: '100%', fontSize: 11, background: 'var(--bg)' }}
              >
                <option value="">随模板默认</option>
                {SHOT_COUNT_OPTIONS.map((count) => (
                  <option key={count} value={count}>
                    {count} 镜
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="brief-field-group">
            <label className="brief-field-label">情绪张力 {'{{情绪}}'}</label>
            <div className="chip-row" style={{ marginBottom: 0 }}>
              {TEMPLATE_MOOD_PRESETS.map((preset) => {
                const active = templateBrief.mood === preset.label;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    aria-pressed={active}
                    title={preset.zhHint}
                    className={`preset-chip${active ? ' is-active' : ''}`}
                    onClick={() =>
                      onUpdateTemplateBrief({
                        mood: active ? '' : preset.label
                      })
                    }
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="brief-field-group">
            <label className="brief-field-label">避坑约束 {'{{避坑}}'}（可多选或手动补充）</label>
            <div className="chip-row" style={{ marginBottom: 5 }}>
              {activeAvoidPresets.map((preset) => {
                const active = activeAvoidSet.has(preset.label);
                return (
                  <button
                    key={preset.label}
                    type="button"
                    aria-pressed={active}
                    title={preset.enPrompt}
                    className={`preset-chip${active ? ' is-active' : ''}`}
                    onClick={() =>
                      onUpdateTemplateBrief({
                        avoid: toggleDelimitedItem(templateBrief.avoid, preset.label)
                      })
                    }
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <input
              className="sp-input"
              aria-label="自定义避坑约束"
              value={templateBrief.avoid ?? ''}
              onChange={(e) => onUpdateTemplateBrief({ avoid: e.target.value })}
              onBlur={onBriefBlur}
              placeholder="可选自定义禁用元素（如：纯器乐无人声、无文字水印、防人脸变形）"
              style={{ fontSize: 11, background: 'var(--bg)' }}
            />
          </div>

          {extraFilledCount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="sp-btn sp-btn-ghost sp-btn-icon"
                onClick={onResetBriefExtras}
              >
                重置细化参数
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
