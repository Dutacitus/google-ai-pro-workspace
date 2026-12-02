import { Fragment, useMemo, useRef, useState } from 'react';
import {
  BriefPreset,
  evaluatePromptQuality,
  inferTemplateMediaType,
  inferTemplateOutputLang,
  PromptQualityReport,
  PromptTemplate,
  renderTemplate,
  StoryboardItem,
  TEMPLATE_ASPECT_OPTIONS,
  TEMPLATE_AVOID_PRESETS,
  TEMPLATE_MOOD_PRESETS,
  TEMPLATE_MUSIC_AVOID_PRESETS,
  TEMPLATE_MUSIC_STYLE_PRESETS,
  TEMPLATE_STYLE_PRESETS,
  TemplateAspectRatio,
  TemplateBrief,
  TemplateCategory,
  TemplateMediaType,
  templateNeedsTopic,
  ToolConfig,
  ToolId
} from '@workspace/shared';

type TemplateDomainFilter = 'all' | 'pinned' | TemplateMediaType | 'custom';
type TemplateSubCategoryFilter = 'all' | TemplateCategory;
type StylePresetMode = 'auto' | 'visual' | 'music';
type OutputLangOption = 'auto' | 'zh' | 'en';

const DOMAIN_OPTIONS: Array<{ value: TemplateMediaType; label: string; badge: string }> = [
  { value: 'video', label: '🎬 视频', badge: '🎬' },
  { value: 'music', label: '🎵 音乐', badge: '🎵' },
  { value: 'image', label: '🖼 图片', badge: '🖼' },
  { value: 'text', label: '📝 文案资料', badge: '📝' }
];

const DOMAIN_BADGE_MAP: Record<TemplateMediaType, string> = {
  video: '🎬',
  music: '🎵',
  image: '🖼',
  text: '📝'
};

const DOMAIN_DEFAULT_CATEGORY: Record<TemplateMediaType, TemplateCategory> = {
  video: 'storyboard',
  music: 'music-direct',
  image: 'image',
  text: 'audio'
};

const DOMAIN_DEFAULT_TOOL: Record<TemplateMediaType, ToolId> = {
  video: 'gemini',
  music: 'flowmusic',
  image: 'flow',
  text: 'gemini'
};

const CATEGORY_OPTIONS: Array<{
  value: TemplateCategory;
  mediaType: TemplateMediaType;
  label: string;
  shortLabel: string;
}> = [
  { value: 'storyboard', mediaType: 'video', label: '连贯分镜', shortLabel: '连贯分镜' },
  { value: 'continuity', mediaType: 'video', label: '衔接润色', shortLabel: '衔接润色' },
  { value: 'flow', mediaType: 'video', label: 'Flow 单镜', shortLabel: 'Flow单镜' },
  { value: 'music-prompt', mediaType: 'music', label: '✨ Gemini 写乐词', shortLabel: 'Gemini写词' },
  { value: 'music-direct', mediaType: 'music', label: '🎵 Flow Music 直出', shortLabel: 'Music直出' },
  { value: 'image-prompt', mediaType: 'image', label: '✨ Gemini 写图词', shortLabel: 'Gemini写图' },
  { value: 'image', mediaType: 'image', label: '🖼 Flow 生图', shortLabel: 'Flow生图' },
  { value: 'audio', mediaType: 'text', label: '口播旁白', shortLabel: '配音旁白' },
  { value: 'research', mediaType: 'text', label: '资料提炼', shortLabel: '资料提炼' }
];

const SUBFILTER_GROUPS: Partial<
  Record<TemplateMediaType, Array<{ key: TemplateSubCategoryFilter; label: string }>>
> = {
  video: [
    { key: 'all', label: '全部视频' },
    { key: 'storyboard', label: '连贯分镜' },
    { key: 'continuity', label: '衔接润色' },
    { key: 'flow', label: 'Flow 单镜' }
  ],
  music: [
    { key: 'all', label: '全部音乐' },
    { key: 'music-prompt', label: '✨ Gemini 写提示词' },
    { key: 'music-direct', label: '🎵 Flow Music 直出' }
  ],
  image: [
    { key: 'all', label: '全部图片' },
    { key: 'image-prompt', label: '✨ Gemini 写图词' },
    { key: 'image', label: '🖼 Flow 生图' }
  ]
};

function matchesSubCategory(
  tpl: PromptTemplate,
  resolvedMediaType: TemplateMediaType,
  subKey: TemplateSubCategoryFilter
): boolean {
  if (subKey === 'all') return true;
  if (tpl.category === subKey) return true;
  if (subKey === 'music-direct' && resolvedMediaType === 'music' && tpl.category === 'audio') {
    return true;
  }
  return false;
}

function resolveCategoryBadgeText(
  tpl: PromptTemplate,
  resolvedMediaType: TemplateMediaType
): string {
  const icon = DOMAIN_BADGE_MAP[resolvedMediaType];
  if (tpl.category === 'audio' && resolvedMediaType === 'music') {
    return `${icon} Music直出`;
  }
  const found = CATEGORY_OPTIONS.find((opt) => opt.value === tpl.category);
  if (found) return `${icon} ${found.shortLabel}`;
  if (!tpl.id.startsWith('tpl-')) return `${icon} 自定义`;
  const domainOpt = DOMAIN_OPTIONS.find((d) => d.value === resolvedMediaType);
  return domainOpt ? domainOpt.label : icon;
}

const SHOT_COUNT_OPTIONS = [4, 5, 6, 8, 10, 12] as const;

const PLACEHOLDER_SNIPPETS: Array<{ label: string; snippet: string }> = [
  { label: '+主题', snippet: '{{主题}}' },
  { label: '+风格', snippet: '{{风格}}' },
  { label: '+主体', snippet: '{{#主体}}，主体：{{主体}}{{/主体}}' },
  { label: '+场景', snippet: '{{#场景}}，场景：{{场景}}{{/场景}}' },
  { label: '+情绪', snippet: '{{#情绪}}，情绪：{{情绪}}{{/情绪}}' },
  { label: '+画幅', snippet: '{{#画幅}}，画幅 {{画幅}}{{/画幅}}' },
  { label: '+镜头数', snippet: '{{#镜头数}}，共 {{镜头数}} 个镜头{{/镜头数}}' },
  { label: '+避坑', snippet: '{{#避坑}}，避坑：{{避坑}}{{/避坑}}' }
];

function toggleDelimitedItem(current: string | undefined, target: string): string {
  const parts = (current ?? '')
    .split(/[、,，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const exists = parts.includes(target);
  const next = exists ? parts.filter((item) => item !== target) : [...parts, target];
  return next.join('、');
}

interface TemplateFormFieldsProps {
  name: string;
  content: string;
  targetToolId: ToolId;
  mediaType: TemplateMediaType;
  category: TemplateCategory;
  description: string;
  outputLang: OutputLangOption;
  dispatchableTools: ToolConfig[];
  rows?: number;
  onNameChange: (val: string) => void;
  onContentChange: (val: string) => void;
  onTargetToolIdChange: (val: ToolId) => void;
  onMediaTypeChange: (val: TemplateMediaType) => void;
  onCategoryChange: (val: TemplateCategory) => void;
  onDescriptionChange: (val: string) => void;
  onOutputLangChange: (val: OutputLangOption) => void;
}

function TemplateFormFields({
  name,
  content,
  targetToolId,
  mediaType,
  category,
  description,
  outputLang,
  dispatchableTools,
  rows = 3,
  onNameChange,
  onContentChange,
  onTargetToolIdChange,
  onMediaTypeChange,
  onCategoryChange,
  onDescriptionChange,
  onOutputLangChange
}: TemplateFormFieldsProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const domainCategories = CATEGORY_OPTIONS.filter((opt) => opt.mediaType === mediaType);
  const categoryOptionsForDomain = domainCategories.some((opt) => opt.value === category)
    ? domainCategories
    : CATEGORY_OPTIONS;

  const insertPlaceholder = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      onContentChange(content ? `${content}${snippet}` : snippet);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? start;
    const next = `${content.slice(0, start)}${snippet}${content.slice(end)}`;
    onContentChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + snippet.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <>
      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
        <input
          className="sp-input"
          aria-label="模板名称"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="模板名称"
          style={{ flex: 1, minWidth: 0, fontSize: 11, background: 'var(--bg)' }}
        />
        <select
          className="sp-select"
          aria-label="目标 AI 工具"
          value={targetToolId}
          onChange={(e) => onTargetToolIdChange(e.target.value as ToolId)}
          style={{ width: 96, flexShrink: 0, fontSize: 11, background: 'var(--bg)' }}
        >
          {dispatchableTools.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        <select
          className="sp-select"
          aria-label="所属领域"
          value={mediaType}
          onChange={(e) => onMediaTypeChange(e.target.value as TemplateMediaType)}
          style={{ width: 88, fontSize: 11, background: 'var(--bg)' }}
        >
          {DOMAIN_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          className="sp-select"
          aria-label="模板分类"
          value={category}
          onChange={(e) => onCategoryChange(e.target.value as TemplateCategory)}
          style={{ width: 108, fontSize: 11, background: 'var(--bg)' }}
        >
          {categoryOptionsForDomain.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          className="sp-select"
          aria-label="模板输出语言"
          value={outputLang}
          onChange={(e) => onOutputLangChange(e.target.value as OutputLangOption)}
          style={{ width: 84, fontSize: 11, background: 'var(--bg)' }}
          title="模板输出语言（影响预设词的翻译方式）"
        >
          <option value="auto">自动语言</option>
          <option value="zh">中文脚本文</option>
          <option value="en">EN 纯英文</option>
        </select>
        <input
          className="sp-input"
          aria-label="模板用途说明"
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          placeholder="一句话说明（可选）"
          style={{ flex: 1, minWidth: 120, fontSize: 11, background: 'var(--bg)' }}
        />
      </div>
      <div className="placeholder-chip-row">
        {PLACEHOLDER_SNIPPETS.map((item) => (
          <button
            key={item.label}
            type="button"
            className="placeholder-chip"
            aria-label={`插入占位符 ${item.snippet}`}
            onClick={() => insertPlaceholder(item.snippet)}
            title={`插入 ${item.snippet}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <textarea
        ref={textareaRef}
        className="sp-textarea"
        aria-label="模板正文"
        value={content}
        onChange={(e) => onContentChange(e.target.value)}
        placeholder="模板正文（点击上方按钮可一键插入 {{主题}} / 条件块等占位符）"
        rows={rows}
        style={{ marginBottom: 6, fontSize: 11, background: 'var(--bg)' }}
      />
    </>
  );
}

interface StoryboardTemplatesTabProps {
  draft: string;
  templateBrief: TemplateBrief;
  briefPresets?: BriefPreset[];
  pinnedTemplateIds: string[];
  storyboardItems: StoryboardItem[];
  templates: PromptTemplate[];
  tools: ToolConfig[];
  autoSubmitOnDispatch: boolean;
  isWorking: boolean;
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
    mediaType?: TemplateMediaType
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
  templates,
  tools,
  autoSubmitOnDispatch,
  isWorking,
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

  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [editTplName, setEditTplName] = useState('');
  const [editTplContent, setEditTplContent] = useState('');
  const [editTplTargetToolId, setEditTplTargetToolId] = useState<ToolId>('gemini');
  const [editTplMediaType, setEditTplMediaType] = useState<TemplateMediaType>('video');
  const [editTplCategory, setEditTplCategory] = useState<TemplateCategory>('storyboard');
  const [editTplDescription, setEditTplDescription] = useState('');
  const [editTplOutputLang, setEditTplOutputLang] = useState<OutputLangOption>('auto');

  const [showBriefDrawer, setShowBriefDrawer] = useState(false);
  const [showSavePresetBar, setShowSavePresetBar] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const topicInputRef = useRef<HTMLTextAreaElement | null>(null);
  const tplImportInputRef = useRef<HTMLInputElement | null>(null);

  const [activeDomainFilter, setActiveDomainFilter] = useState<TemplateDomainFilter>('all');
  const [activeSubCategory, setActiveSubCategory] = useState<TemplateSubCategoryFilter>('all');
  const [stylePresetMode, setStylePresetMode] = useState<StylePresetMode>('auto');
  const [tplSearch, setTplSearch] = useState('');
  const [expandedTplIds, setExpandedTplIds] = useState<Set<string>>(() => new Set());

  const [showAddShot, setShowAddShot] = useState(false);
  const [newShotText, setNewShotText] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const dispatchableTools = useMemo(
    () => tools.filter((t) => t.supportsPromptDispatch !== false),
    [tools]
  );

  const pinnedSet = useMemo(() => new Set(pinnedTemplateIds), [pinnedTemplateIds]);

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

  const renderedTemplates = useMemo(() => {
    return filteredTemplates.map((tpl) => {
      const resolvedMediaType = inferTemplateMediaType(tpl);
      const resolvedLang: 'zh' | 'en' = tpl.outputLang ?? inferTemplateOutputLang(tpl.targetToolId);
      const rendered = renderTemplate(tpl.content, templateBrief, undefined, {
        locale: resolvedLang,
        mediaType: resolvedMediaType
      });
      const previewContent = hasBriefInput ? rendered : tpl.content;
      const needsTopicGuard = templateNeedsTopic(tpl.content) && !templateBrief.topic.trim();
      const hasChineseOnEn =
        resolvedLang === 'en' && hasBriefInput && /[\u4e00-\u9fff]/.test(rendered);
      const quality: PromptQualityReport = evaluatePromptQuality(rendered, resolvedLang);
      return {
        tpl,
        resolvedMediaType,
        resolvedLang,
        rendered,
        previewContent,
        needsTopicGuard,
        hasChineseOnEn,
        quality
      };
    });
  }, [filteredTemplates, templateBrief, hasBriefInput]);

  const handleConfirmSavePreset = () => {
    const clean = presetNameInput.trim();
    if (!clean || !onSaveBriefPreset) return;
    onSaveBriefPreset(clean);
    setPresetNameInput('');
    setShowSavePresetBar(false);
  };

  const toggleExpandTemplate = (id: string) => {
    setExpandedTplIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddMediaTypeChange = (nextMediaType: TemplateMediaType) => {
    setTplMediaType(nextMediaType);
    const matchesDomain = CATEGORY_OPTIONS.some(
      (opt) => opt.value === tplCategory && opt.mediaType === nextMediaType
    );
    if (!matchesDomain) {
      setTplCategory(DOMAIN_DEFAULT_CATEGORY[nextMediaType]);
    }
    setTplTargetToolId(DOMAIN_DEFAULT_TOOL[nextMediaType]);
  };

  const handleEditMediaTypeChange = (nextMediaType: TemplateMediaType) => {
    setEditTplMediaType(nextMediaType);
    const matchesDomain = CATEGORY_OPTIONS.some(
      (opt) => opt.value === editTplCategory && opt.mediaType === nextMediaType
    );
    if (!matchesDomain) {
      setEditTplCategory(DOMAIN_DEFAULT_CATEGORY[nextMediaType]);
    }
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

  const handleSaveTemplateEdit = (id: string) => {
    if (!editTplName.trim() || !editTplContent.trim()) return;
    onUpdateTemplate(
      id,
      editTplName.trim(),
      editTplContent.trim(),
      editTplTargetToolId,
      editTplCategory,
      editTplDescription.trim() || undefined,
      editTplOutputLang === 'auto' ? undefined : editTplOutputLang,
      editTplMediaType
    );
    setEditingTplId(null);
  };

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
      {/* 1. 多段分镜队列 */}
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
          <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
            分镜派发队列 ({doneCount}/{storyboardItems.length})
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            <button
              type="button"
              onClick={() => setShowAddShot((v) => !v)}
              className="sp-btn sp-btn-ghost sp-btn-icon"
            >
              {showAddShot ? '取消' : '+ 手动添加'}
            </button>
            {storyboardItems.length >= 2 && (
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
                  清除已完成
                </button>
              </>
            )}
          </div>
        </div>

        {storyboardItems.length > 0 && (
          <div className="progress-bar" title={`完成进度：${doneCount}/${storyboardItems.length}`}>
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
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
            <span>▶ 下一条 (#{nextUndoneIndex + 1})</span>
            <div style={{ display: 'flex', gap: 5 }}>
              <button
                type="button"
                disabled={isWorking}
                onClick={(e) =>
                  onDispatchTextTo('flow', nextUndone.text, {
                    markStoryboardId: nextUndone.id,
                    autoSubmit: e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                  })
                }
                className="sp-btn sp-btn-solid"
              >
                发给 Flow
              </button>
              <button
                type="button"
                disabled={isWorking}
                onClick={(e) =>
                  onDispatchTextTo('flowmusic', nextUndone.text, {
                    markStoryboardId: nextUndone.id,
                    autoSubmit: e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                  })
                }
                className="sp-btn sp-btn-primary"
              >
                Music
              </button>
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
            return (
              <Fragment key={item.id}>
                <div
                  className="sp-card"
                  style={{
                    marginBottom: 7,
                    borderColor: item.done ? '#2c3d32' : undefined,
                    opacity: item.done ? 0.65 : 1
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
                        aria-label={`标记分镜 #${idx + 1} 为已完成`}
                        checked={item.done}
                        onChange={() => onToggleStoryboardDone(item.id)}
                      />
                      <span>
                        分镜 #{idx + 1} {item.done ? '（已发）' : ''}
                      </span>
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                      <button
                        type="button"
                        aria-label={`上移分镜 #${idx + 1}`}
                        disabled={idx === 0}
                        className="sp-btn sp-btn-ghost sp-btn-icon"
                        onClick={() => onMoveStoryboardItem(item.id, -1)}
                        title="上移"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={`下移分镜 #${idx + 1}`}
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
                          aria-label={`编辑分镜 #${idx + 1}`}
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
                        aria-label={`删除分镜 #${idx + 1}`}
                        className="sp-btn sp-btn-ghost sp-btn-icon"
                        onClick={() => onRemoveStoryboardItem(item.id)}
                      >
                        ×
                      </button>
                    </div>
                  </div>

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
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={(e) =>
                            onDispatchTextTo('flow', item.text, {
                              markStoryboardId: item.id,
                              autoSubmit: e.shiftKey
                                ? !autoSubmitOnDispatch
                                : autoSubmitOnDispatch
                            })
                          }
                          className="sp-btn"
                        >
                          ↗ Flow
                        </button>
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={(e) =>
                            onDispatchTextTo('flowmusic', item.text, {
                              markStoryboardId: item.id,
                              autoSubmit: e.shiftKey
                                ? !autoSubmitOnDispatch
                                : autoSubmitOnDispatch
                            })
                          }
                          className="sp-btn"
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

                {nextItem && (
                  <div className="shot-bridge-row">
                    <span className="shot-bridge-line" />
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={(e) =>
                        onGenerateBridgeShot(
                          item.text,
                          nextItem.text,
                          e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                        )
                      }
                      className="shot-bridge-btn"
                      title={`让 Gemini 为第 #${idx + 1} 与 #${idx + 2} 镜之间生成 3 种可选过渡桥接镜头`}
                    >
                      ↕ 衔接 #{idx + 1}→#{idx + 2} · 生成过渡镜
                    </button>
                    <span className="shot-bridge-line" />
                  </div>
                )}
              </Fragment>
            );
          })
        )}
      </div>

      {/* 2. Prompt 模板库 */}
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
          <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
            Prompt 快捷模板
          </span>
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
                    file.text().then((txt) => onImportTemplates(txt));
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
                onClick={() => setStylePresetMode('visual')}
              >
                视觉风格
              </button>
              <button
                type="button"
                aria-pressed={isMusicContext}
                className={`brief-mode-btn${isMusicContext ? ' is-active' : ''}`}
                onClick={() => setStylePresetMode('music')}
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
          className="sp-input"
          aria-label="筛选模板"
          value={tplSearch}
          onChange={(e) => setTplSearch(e.target.value)}
          placeholder="筛选模板名称/用途/标签..."
          style={{ marginBottom: 8, fontSize: 11 }}
        />

        {showAddTpl && (
          <div className="sp-card" style={{ marginBottom: 9, borderColor: '#494c50' }}>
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
            当前筛选条件下暂无匹配模板，可切换分类或清空搜索词。
          </div>
        ) : (
          renderedTemplates.map(
            ({
              tpl,
              resolvedMediaType,
              resolvedLang,
              rendered,
              previewContent,
              needsTopicGuard,
              hasChineseOnEn,
              quality
            }) => {
              const targetTool =
                dispatchableTools.find((t) => t.id === tpl.targetToolId) ??
                dispatchableTools[0] ??
                null;
              const isEditingTpl = editingTplId === tpl.id;
              const isExpanded = expandedTplIds.has(tpl.id);
              const isLongContent = previewContent.length > 130 || previewContent.includes('\n');
              const isPinned = pinnedSet.has(tpl.id);
              const categoryBadgeText = resolveCategoryBadgeText(tpl, resolvedMediaType);
              const qualityTitle =
                quality.missingHints.length > 0
                  ? `提示词信息密度 ${quality.score}/100（${quality.label}）· 建议：${quality.missingHints.join('、')}`
                  : `提示词信息密度 ${quality.score}/100（${quality.label} · 要素完整）`;

              return (
                <div key={tpl.id} className="sp-card" style={{ marginBottom: 7 }}>
                  {isEditingTpl ? (
                    <div>
                      <TemplateFormFields
                        name={editTplName}
                        content={editTplContent}
                        targetToolId={editTplTargetToolId}
                        mediaType={editTplMediaType}
                        category={editTplCategory}
                        description={editTplDescription}
                        outputLang={editTplOutputLang}
                        dispatchableTools={dispatchableTools}
                        rows={4}
                        onNameChange={setEditTplName}
                        onContentChange={setEditTplContent}
                        onTargetToolIdChange={setEditTplTargetToolId}
                        onMediaTypeChange={handleEditMediaTypeChange}
                        onCategoryChange={setEditTplCategory}
                        onDescriptionChange={setEditTplDescription}
                        onOutputLangChange={setEditTplOutputLang}
                      />
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
                        <button
                          type="button"
                          className="sp-btn sp-btn-ghost"
                          onClick={() => setEditingTplId(null)}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          className="sp-btn sp-btn-solid"
                          onClick={() => handleSaveTemplateEdit(tpl.id)}
                        >
                          保存
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="tpl-card-head">
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            minWidth: 0,
                            flex: 1
                          }}
                        >
                          <button
                            type="button"
                            aria-pressed={isPinned}
                            aria-label={
                              isPinned
                                ? `取消收藏置顶模板 ${tpl.name}`
                                : `收藏并置顶模板 ${tpl.name}`
                            }
                            className={`tpl-pin-btn${isPinned ? ' is-pinned' : ''}`}
                            onClick={() => onTogglePinTemplate(tpl.id)}
                            title={isPinned ? '取消收藏置顶' : '收藏并置顶此模板'}
                          >
                            {isPinned ? '★' : '☆'}
                          </button>
                          {categoryBadgeText && (
                            <span className={`tpl-cat-badge is-${resolvedMediaType}`}>
                              {categoryBadgeText}
                            </span>
                          )}
                          {resolvedLang === 'en' && (
                            <span className="tpl-lang-badge" title="预设参数将自动转为纯正英文直发">
                              EN
                            </span>
                          )}
                          <span className={`tpl-quality-badge is-${quality.level}`} title={qualityTitle}>
                            {quality.label} {quality.score}
                          </span>
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: 'var(--text)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap'
                            }}
                            title={tpl.name}
                          >
                            {tpl.name}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            aria-label={`编辑模板 ${tpl.name}`}
                            onClick={() => {
                              setEditingTplId(tpl.id);
                              setEditTplName(tpl.name);
                              setEditTplContent(tpl.content);
                              setEditTplTargetToolId(tpl.targetToolId || 'gemini');
                              setEditTplMediaType(resolvedMediaType);
                              setEditTplCategory(
                                tpl.category ?? DOMAIN_DEFAULT_CATEGORY[resolvedMediaType]
                              );
                              setEditTplDescription(tpl.description ?? '');
                              setEditTplOutputLang(tpl.outputLang ?? 'auto');
                            }}
                            className="sp-btn sp-btn-ghost sp-btn-icon"
                          >
                            改
                          </button>
                          {!tpl.id.startsWith('tpl-') && (
                            <button
                              type="button"
                              aria-label={`删除自定义模板 ${tpl.name}`}
                              onClick={() => onDeleteTemplate(tpl.id)}
                              className="sp-btn sp-btn-danger sp-btn-icon"
                            >
                              删
                            </button>
                          )}
                        </div>
                      </div>
                      {tpl.description && <div className="tpl-desc">{tpl.description}</div>}
                      {hasChineseOnEn && (
                        <div className="tpl-lang-warn">
                          <span>
                            ⚠️ 当前主题/主体/场景含中文字符：直发 {targetTool?.name ?? 'Flow'} 建议改用英文关键词，或先用 Gemini 自动译为纯英文提示词。
                          </span>
                          {onTranslateBriefWithGemini && (
                            <div className="tpl-lang-warn-actions">
                              <button
                                type="button"
                                disabled={isWorking}
                                aria-label="用 Gemini 将当前中文构想润色翻译为英文"
                                className="sp-btn sp-btn-solid sp-btn-icon"
                                onClick={(e) =>
                                  onTranslateBriefWithGemini(
                                    tpl,
                                    rendered,
                                    e.shiftKey ? !autoSubmitOnDispatch : autoSubmitOnDispatch
                                  )
                                }
                              >
                                ✨ 用 Gemini 译为英文
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      <div
                        className={`tpl-preview-body${
                          !isExpanded && isLongContent ? ' tpl-preview-clamped' : ''
                        }`}
                      >
                        {previewContent}
                      </div>
                      {isLongContent && (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          className="tpl-expand-btn"
                          onClick={() => toggleExpandTemplate(tpl.id)}
                        >
                          {isExpanded ? '收起' : '展开全文'}
                        </button>
                      )}
                      <div className="tpl-card-actions">
                        {targetTool && (
                          <button
                            type="button"
                            disabled={isWorking}
                            aria-label={`直发模板 ${tpl.name} 到 ${targetTool.name}`}
                            onClick={(e) => {
                              if (needsTopicGuard) {
                                onWarnToast('请先在上方「创作简报 → 主题」填写内容后再直发');
                                topicInputRef.current?.focus();
                                return;
                              }
                              onDispatchTextTo(targetTool.id, rendered, {
                                autoSubmit: e.shiftKey
                                  ? !autoSubmitOnDispatch
                                  : autoSubmitOnDispatch
                              });
                            }}
                            className="sp-btn sp-btn-primary"
                          >
                            直发 {targetTool.name}
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`将模板 ${tpl.name} 填入工作台草稿`}
                          onClick={() => onApplyTemplateToDraft(rendered)}
                          className="sp-btn"
                        >
                          填草稿
                        </button>
                        <button
                          type="button"
                          aria-label={`复制模板 ${tpl.name} 渲染结果`}
                          onClick={() => onCopyTemplateText(rendered)}
                          className="sp-btn sp-btn-ghost"
                          title="复制渲染后的完整提示词"
                        >
                          复制
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            }
          )
        )}
      </div>
    </div>
  );
}