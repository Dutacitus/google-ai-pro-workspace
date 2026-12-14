import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BriefPreset,
  DirectPromptLang,
  evaluatePromptQuality,
  inferTemplateMediaType,
  MAX_TEMPLATE_PACK_BYTES,
  PromptQualityReport,
  PromptTemplate,
  QueueTargetTool,
  renderTemplate,
  resolveTemplateVariant,
  StoryboardItem,
  TemplateBrief,
  TemplateCategory,
  TemplateMediaType,
  templateNeedsTopic,
  ToolConfig,
  ToolId
} from '@workspace/shared';
import {
  DOMAIN_DEFAULT_CATEGORY,
  DOMAIN_DEFAULT_TOOL,
  matchesSubCategory,
  OutputLangOption,
  StylePresetMode,
  SUBFILTER_GROUPS,
  TemplateDomainFilter,
  TemplateSubCategoryFilter
} from './storyboard/constants';
import { CreativeBriefPanel } from './storyboard/CreativeBriefPanel';
import { StoryboardQueueSection } from './storyboard/StoryboardQueueSection';
import { RenderedTemplateItem, TemplateCard } from './storyboard/TemplateCard';
import { TemplateFormFields } from './storyboard/TemplateFormFields';
import type { BatchQueueRunnerController } from '../hooks/useBatchQueueRunner';

interface StoryboardTemplatesTabProps {
  draft: string;
  templateBrief: TemplateBrief;
  briefPresets?: BriefPreset[];
  pinnedTemplateIds: string[];
  storyboardItems: StoryboardItem[];
  queueTargetTool?: QueueTargetTool;
  directPromptLang?: DirectPromptLang;
  focusSearchToken?: number;
  templates: PromptTemplate[];
  isLoadingTemplates?: boolean;
  tools: ToolConfig[];
  autoSubmitOnDispatch: boolean;
  isWorking: boolean;
  batchRunner?: BatchQueueRunnerController;
  onPullStoryboardInbox?: () => void;
  onDirectPromptLangChange?: (lang: DirectPromptLang) => void;
  onUpdateTemplateBrief: (patch: Partial<TemplateBrief>) => void;
  onBriefBlur?: () => void;
  onResetBriefExtras: () => void;
  onSaveBriefPreset?: (name: string) => void;
  onApplyBriefPreset?: (presetId: string) => void;
  onDeleteBriefPreset?: (presetId: string) => void;
  onTogglePinTemplate: (id: string) => void;
  onCopyTemplateText: (renderedText: string) => void;
  onTranslateBriefWithGemini?: (
    tpl: PromptTemplate,
    renderedText: string,
    autoSubmit?: boolean
  ) => void;
  onExportTemplates?: () => void;
  onImportTemplates?: (jsonText: string) => void;
  onWarnToast: (message: string) => void;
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
  onAddTemplate: (
    name: string,
    content: string,
    targetToolId?: ToolId,
    category?: TemplateCategory,
    description?: string,
    outputLang?: 'zh' | 'en',
    mediaType?: TemplateMediaType
  ) => void;
  onUpdateTemplate: (
    id: string,
    name: string,
    content: string,
    targetToolId?: ToolId,
    category?: TemplateCategory,
    description?: string,
    outputLang?: 'zh' | 'en',
    mediaType?: TemplateMediaType,
    enContent?: string
  ) => void;
  onDeleteTemplate: (id: string) => void;
  onResetDefaultTemplates: () => void;
}

export function StoryboardTemplatesTab({
  draft,
  templateBrief,
  briefPresets = [],
  pinnedTemplateIds,
  storyboardItems,
  queueTargetTool = 'flow',
  directPromptLang = 'zh',
  focusSearchToken = 0,
  templates,
  isLoadingTemplates = false,
  tools,
  autoSubmitOnDispatch,
  isWorking,
  batchRunner,
  onPullStoryboardInbox,
  onDirectPromptLangChange,
  onUpdateTemplateBrief,
  onBriefBlur,
  onResetBriefExtras,
  onSaveBriefPreset,
  onApplyBriefPreset,
  onDeleteBriefPreset,
  onTogglePinTemplate,
  onCopyTemplateText,
  onTranslateBriefWithGemini,
  onExportTemplates,
  onImportTemplates,
  onWarnToast,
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
  onApplyTemplateToDraft,
  onAddTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onResetDefaultTemplates
}: StoryboardTemplatesTabProps) {
  const [showAddTpl, setShowAddTpl] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplContent, setTplContent] = useState('');
  const [tplTargetToolId, setTplTargetToolId] = useState<ToolId>('gemini');
  const [tplMediaType, setTplMediaType] = useState<TemplateMediaType>('video');
  const [tplCategory, setTplCategory] = useState<TemplateCategory>('storyboard');
  const [tplDescription, setTplDescription] = useState('');
  const [tplOutputLang, setTplOutputLang] = useState<OutputLangOption>('auto');

  const topicInputRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tplImportInputRef = useRef<HTMLInputElement | null>(null);

  const [activeDomainFilter, setActiveDomainFilter] = useState<TemplateDomainFilter>('all');
  const [activeSubCategory, setActiveSubCategory] = useState<TemplateSubCategoryFilter>('all');
  const [stylePresetMode, setStylePresetMode] = useState<StylePresetMode>('auto');
  const [tplSearch, setTplSearch] = useState('');

  useEffect(() => {
    if (focusSearchToken > 0) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }
  }, [focusSearchToken]);

  const dispatchableTools = useMemo(
    () => tools.filter((t) => t.supportsPromptDispatch !== false),
    [tools]
  );

  const pinnedSet = useMemo(() => new Set(pinnedTemplateIds), [pinnedTemplateIds]);

  const hasBriefInput = Boolean(
    templateBrief.topic.trim() ||
      templateBrief.style?.trim() ||
      templateBrief.subject?.trim() ||
      templateBrief.scene?.trim() ||
      templateBrief.aspectRatio ||
      templateBrief.shotCount ||
      templateBrief.mood?.trim() ||
      templateBrief.avoid?.trim()
  );

  const domainCounts = useMemo(() => {
    const counts: Record<TemplateDomainFilter, number> = {
      all: templates.length,
      pinned: 0,
      video: 0,
      music: 0,
      image: 0,
      text: 0,
      custom: 0
    };
    for (const tpl of templates) {
      if (pinnedSet.has(tpl.id)) {
        counts.pinned += 1;
      }
      const mediaType = inferTemplateMediaType(tpl);
      counts[mediaType] += 1;
      if (!tpl.id.startsWith('tpl-')) {
        counts.custom += 1;
      }
    }
    return counts;
  }, [templates, pinnedSet]);

  const activeSubFilterDefs = useMemo(() => {
    if (
      activeDomainFilter === 'video' ||
      activeDomainFilter === 'music' ||
      activeDomainFilter === 'image'
    ) {
      return SUBFILTER_GROUPS[activeDomainFilter] ?? null;
    }
    return null;
  }, [activeDomainFilter]);

  const subFilterCounts = useMemo(() => {
    if (!activeSubFilterDefs) return {};
    const domain = activeDomainFilter as TemplateMediaType;
    const counts: Record<string, number> = {};
    for (const def of activeSubFilterDefs) {
      counts[def.key] = 0;
    }
    for (const tpl of templates) {
      const mediaType = inferTemplateMediaType(tpl);
      if (mediaType !== domain) continue;
      for (const def of activeSubFilterDefs) {
        if (matchesSubCategory(tpl, mediaType, def.key)) {
          counts[def.key] = (counts[def.key] ?? 0) + 1;
        }
      }
    }
    return counts;
  }, [templates, activeDomainFilter, activeSubFilterDefs]);

  const filteredTemplates = useMemo(() => {
    const q = tplSearch.trim().toLowerCase();
    const matched = templates.filter((tpl) => {
      const mediaType = inferTemplateMediaType(tpl);
      if (activeDomainFilter === 'pinned') {
        if (!pinnedSet.has(tpl.id)) return false;
      } else if (activeDomainFilter === 'custom') {
        if (tpl.id.startsWith('tpl-')) return false;
      } else if (activeDomainFilter !== 'all') {
        if (mediaType !== activeDomainFilter) return false;
        if (activeSubCategory !== 'all' && !matchesSubCategory(tpl, mediaType, activeSubCategory)) {
          return false;
        }
      }
      if (!q) return true;
      const haystack = [
        tpl.name,
        tpl.description ?? '',
        ...(tpl.tags ?? []),
        tpl.content
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (activeDomainFilter === 'pinned' || pinnedSet.size === 0) {
      return matched;
    }
    const pinned: PromptTemplate[] = [];
    const rest: PromptTemplate[] = [];
    for (const tpl of matched) {
      if (pinnedSet.has(tpl.id)) pinned.push(tpl);
      else rest.push(tpl);
    }
    return [...pinned, ...rest];
  }, [templates, activeDomainFilter, activeSubCategory, tplSearch, pinnedSet]);

  const renderedTemplates = useMemo<RenderedTemplateItem[]>(() => {
    return filteredTemplates.map((tpl) => {
      const resolvedMediaType = inferTemplateMediaType(tpl);
      const variant = resolveTemplateVariant(tpl, directPromptLang);
      const activeContent = variant.content;
      const resolvedLang = variant.lang;
      const rendered = renderTemplate(activeContent, templateBrief, undefined, {
        locale: resolvedLang,
        mediaType: resolvedMediaType
      });
      const previewContent = hasBriefInput ? rendered : activeContent;
      const needsTopicGuard = templateNeedsTopic(activeContent) && !templateBrief.topic.trim();
      const hasChineseOnEn =
        resolvedLang === 'en' && hasBriefInput && /[\u4e00-\u9fff]/.test(rendered);
      const quality: PromptQualityReport = evaluatePromptQuality(rendered, resolvedLang);
      return {
        tpl,
        activeContent,
        isBilingual: variant.isBilingual,
        resolvedMediaType,
        resolvedLang,
        rendered,
        previewContent,
        needsTopicGuard,
        hasChineseOnEn,
        quality
      };
    });
  }, [filteredTemplates, templateBrief, hasBriefInput, directPromptLang]);

  const handleAddMediaTypeChange = (nextMediaType: TemplateMediaType) => {
    setTplMediaType(nextMediaType);
    setTplCategory(DOMAIN_DEFAULT_CATEGORY[nextMediaType]);
    setTplTargetToolId(DOMAIN_DEFAULT_TOOL[nextMediaType]);
  };

  const handleToggleAddForm = () => {
    if (!showAddTpl) {
      const defaultDomain: TemplateMediaType =
        activeDomainFilter === 'video' ||
        activeDomainFilter === 'music' ||
        activeDomainFilter === 'image' ||
        activeDomainFilter === 'text'
          ? activeDomainFilter
          : 'video';
      setTplMediaType(defaultDomain);
      setTplCategory(DOMAIN_DEFAULT_CATEGORY[defaultDomain]);
      setTplTargetToolId(DOMAIN_DEFAULT_TOOL[defaultDomain]);
      setShowAddTpl(true);
    } else {
      setShowAddTpl(false);
    }
  };

  const handleSaveTemplate = () => {
    if (!tplName.trim() || !tplContent.trim()) return;
    onAddTemplate(
      tplName.trim(),
      tplContent.trim(),
      tplTargetToolId,
      tplCategory,
      tplDescription.trim() || undefined,
      tplOutputLang === 'auto' ? undefined : tplOutputLang,
      tplMediaType
    );
    setTplName('');
    setTplContent('');
    setTplMediaType('video');
    setTplCategory('storyboard');
    setTplDescription('');
    setTplOutputLang('auto');
    setShowAddTpl(false);
  };

  const focusTopicInput = useCallback(() => {
    topicInputRef.current?.focus();
  }, []);

  const filterPills: Array<{ key: TemplateDomainFilter; label: string; count: number }> = [
    { key: 'all', label: '全部', count: domainCounts.all },
    { key: 'pinned', label: '⭐ 收藏', count: domainCounts.pinned },
    { key: 'video', label: '🎬 视频', count: domainCounts.video },
    { key: 'music', label: '🎵 音乐', count: domainCounts.music },
    { key: 'image', label: '🖼 图片', count: domainCounts.image },
    { key: 'text', label: '📝 文案资料', count: domainCounts.text },
    { key: 'custom', label: '自定义', count: domainCounts.custom }
  ];

  return (
    <div>
      <StoryboardQueueSection
        draft={draft}
        storyboardItems={storyboardItems}
        queueTargetTool={queueTargetTool}
        autoSubmitOnDispatch={autoSubmitOnDispatch}
        isWorking={isWorking}
        batchRunner={batchRunner}
        onPullStoryboardInbox={onPullStoryboardInbox}
        onQueueTargetToolChange={onQueueTargetToolChange}
        onSplitFromDraft={onSplitFromDraft}
        onPolishQueueContinuity={onPolishQueueContinuity}
        onGenerateBridgeShot={onGenerateBridgeShot}
        onToggleStoryboardDone={onToggleStoryboardDone}
        onUpdateStoryboardItem={onUpdateStoryboardItem}
        onMoveStoryboardItem={onMoveStoryboardItem}
        onAddStoryboardItem={onAddStoryboardItem}
        onResetAllStoryboard={onResetAllStoryboard}
        onRemoveStoryboardItem={onRemoveStoryboardItem}
        onClearCompletedStoryboard={onClearCompletedStoryboard}
        onToggleStoryboardKind={onToggleStoryboardKind}
        onCycleStoryboardRepeat={onCycleStoryboardRepeat}
        onUnlinkStoryboardDownload={onUnlinkStoryboardDownload}
        onGrabAndSplit={onGrabAndSplit}
        onDispatchTextTo={onDispatchTextTo}
        onApplyTemplateToDraft={onApplyTemplateToDraft}
      />

      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 11 }}>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
              Prompt 快捷模板
            </span>
            {onDirectPromptLangChange && (
              <div
                className="theme-segment"
                role="radiogroup"
                aria-label="直发模板默认语言"
                title="切换 Flow / Flow Music 直发模板语言（默认纯中文，需要纯英文精度可一键切 EN）"
              >
                {(
                  [
                    { value: 'zh', label: '中文' },
                    { value: 'en', label: 'EN' }
                  ] as Array<{ value: DirectPromptLang; label: string }>
                ).map((opt) => {
                  const active = directPromptLang === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`theme-seg-btn${active ? ' is-active' : ''}`}
                      style={{ padding: '2px 6px' }}
                      onClick={() => onDirectPromptLangChange(opt.value)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {onExportTemplates && (
              <button
                type="button"
                aria-label="导出提示词模板 JSON"
                onClick={onExportTemplates}
                className="sp-btn sp-btn-ghost sp-btn-icon"
                title="单独导出自定义（或全部）提示词模板 JSON 便于备份与分享"
              >
                导出
              </button>
            )}
            {onImportTemplates && (
              <>
                <button
                  type="button"
                  aria-label="导入提示词模板 JSON"
                  onClick={() => tplImportInputRef.current?.click()}
                  className="sp-btn sp-btn-ghost sp-btn-icon"
                  title="导入提示词模板包 JSON（按 ID 增量合并，不覆盖无关模板）"
                >
                  导入
                </button>
                <input
                  ref={tplImportInputRef}
                  type="file"
                  aria-label="选择提示词模板 JSON 文件"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (file.size > MAX_TEMPLATE_PACK_BYTES) {
                      onWarnToast('模板文件超过 2MB 上限，已取消导入');
                    } else {
                      file.text().then((txt) => onImportTemplates(txt));
                    }
                    e.target.value = '';
                  }}
                />
              </>
            )}
            <button
              type="button"
              aria-label="恢复默认内置模板"
              onClick={onResetDefaultTemplates}
              className="sp-btn sp-btn-ghost sp-btn-icon"
              title="恢复内置模板（保留你的自定义模板）"
            >
              恢复默认
            </button>
            <button
              type="button"
              aria-expanded={showAddTpl}
              aria-label={showAddTpl ? '取消新增模板' : '打开新增模板表单'}
              onClick={handleToggleAddForm}
              className="sp-btn sp-btn-ghost"
            >
              {showAddTpl ? '取消' : '+ 新增模板'}
            </button>
          </div>
        </div>

        <CreativeBriefPanel
          draft={draft}
          templateBrief={templateBrief}
          briefPresets={briefPresets}
          activeDomainFilter={activeDomainFilter}
          stylePresetMode={stylePresetMode}
          topicInputRef={topicInputRef}
          onStylePresetModeChange={setStylePresetMode}
          onUpdateTemplateBrief={onUpdateTemplateBrief}
          onBriefBlur={onBriefBlur}
          onResetBriefExtras={onResetBriefExtras}
          onSaveBriefPreset={onSaveBriefPreset}
          onApplyBriefPreset={onApplyBriefPreset}
          onDeleteBriefPreset={onDeleteBriefPreset}
        />

        <div className="tpl-filter-bar" role="group" aria-label="按媒体领域筛选模板">
          {filterPills.map((pill) => {
            const active = activeDomainFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                aria-pressed={active}
                className={`tpl-filter-pill${active ? ' is-active' : ''}`}
                onClick={() => {
                  setActiveDomainFilter(pill.key);
                  setActiveSubCategory('all');
                }}
              >
                {pill.label} ({pill.count})
              </button>
            );
          })}
        </div>

        {activeSubFilterDefs && (
          <div className="tpl-subfilter-bar" role="group" aria-label="细分场景筛选">
            {activeSubFilterDefs.map((sub) => {
              const active = activeSubCategory === sub.key;
              return (
                <button
                  key={sub.key}
                  type="button"
                  aria-pressed={active}
                  className={`tpl-subfilter-pill${active ? ' is-active' : ''}`}
                  onClick={() => setActiveSubCategory(sub.key)}
                >
                  {sub.label} ({subFilterCounts[sub.key] ?? 0})
                </button>
              );
            })}
          </div>
        )}

        {activeDomainFilter === 'music' && (
          <div className="tpl-workflow-tip">
            💡 音乐工作流：先选「✨ Gemini 写词」生成纯英文编曲词 → 抓取回复或拆进队列 → 点「↗ Flow Music」直接做歌；也可直接用下方风格模板直发 Flow Music。
          </div>
        )}

        <input
          ref={searchInputRef}
          className="sp-input"
          aria-label="筛选模板"
          value={tplSearch}
          onChange={(e) => setTplSearch(e.target.value)}
          placeholder="筛选模板名称/用途/标签..."
          style={{ marginBottom: 8, fontSize: 11 }}
        />

        {showAddTpl && (
          <div className="sp-card" style={{ marginBottom: 9, borderColor: 'var(--border-hover)' }}>
            <TemplateFormFields
              name={tplName}
              content={tplContent}
              targetToolId={tplTargetToolId}
              mediaType={tplMediaType}
              category={tplCategory}
              description={tplDescription}
              outputLang={tplOutputLang}
              dispatchableTools={dispatchableTools}
              rows={3}
              onNameChange={setTplName}
              onContentChange={setTplContent}
              onTargetToolIdChange={setTplTargetToolId}
              onMediaTypeChange={handleAddMediaTypeChange}
              onCategoryChange={setTplCategory}
              onDescriptionChange={setTplDescription}
              onOutputLangChange={setTplOutputLang}
            />
            <button
              type="button"
              onClick={handleSaveTemplate}
              className="sp-btn sp-btn-green"
            >
              保存模板
            </button>
          </div>
        )}

        {renderedTemplates.length === 0 ? (
          <div className="sp-card" style={{ fontSize: 11, color: 'var(--text-dim)' }}>
            {isLoadingTemplates && templates.length === 0
              ? '正在加载内置模板库...'
              : '当前筛选条件下暂无匹配模板，可切换分类或清空搜索词。'}
          </div>
        ) : (
          renderedTemplates.map((item) => (
            <TemplateCard
              key={item.tpl.id}
              item={item}
              dispatchableTools={dispatchableTools}
              isPinned={pinnedSet.has(item.tpl.id)}
              autoSubmitOnDispatch={autoSubmitOnDispatch}
              isWorking={isWorking}
              onTogglePinTemplate={onTogglePinTemplate}
              onUpdateTemplate={onUpdateTemplate}
              onDeleteTemplate={onDeleteTemplate}
              onTranslateBriefWithGemini={onTranslateBriefWithGemini}
              onDispatchTextTo={onDispatchTextTo}
              onApplyTemplateToDraft={onApplyTemplateToDraft}
              onCopyTemplateText={onCopyTemplateText}
              onWarnToast={onWarnToast}
              onFocusTopicInput={focusTopicInput}
            />
          ))
        )}
      </div>
    </div>
  );
}
