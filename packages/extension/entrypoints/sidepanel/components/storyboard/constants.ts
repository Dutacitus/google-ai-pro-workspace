import {
  PromptTemplate,
  TemplateCategory,
  TemplateMediaType,
  ToolId
} from '@workspace/shared';

export type TemplateDomainFilter = 'all' | 'pinned' | TemplateMediaType | 'custom';
export type TemplateSubCategoryFilter = 'all' | TemplateCategory;
export type StylePresetMode = 'auto' | 'visual' | 'music';
export type OutputLangOption = 'auto' | 'zh' | 'en';

export const DOMAIN_OPTIONS: Array<{ value: TemplateMediaType; label: string; badge: string }> = [
  { value: 'video', label: '🎬 视频', badge: '🎬' },
  { value: 'music', label: '🎵 音乐', badge: '🎵' },
  { value: 'image', label: '🖼 图片', badge: '🖼' },
  { value: 'text', label: '📝 文案资料', badge: '📝' }
];

export const DOMAIN_BADGE_MAP: Record<TemplateMediaType, string> = {
  video: '🎬',
  music: '🎵',
  image: '🖼',
  text: '📝'
};

export const DOMAIN_DEFAULT_CATEGORY: Record<TemplateMediaType, TemplateCategory> = {
  video: 'storyboard',
  music: 'music-direct',
  image: 'image',
  text: 'audio'
};

export const DOMAIN_DEFAULT_TOOL: Record<TemplateMediaType, ToolId> = {
  video: 'gemini',
  music: 'flowmusic',
  image: 'flow',
  text: 'gemini'
};

export const CATEGORY_OPTIONS: Array<{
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

export const SUBFILTER_GROUPS: Partial<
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

export const SHOT_COUNT_OPTIONS = [2, 3, 4, 5, 6, 8, 10, 12] as const;

export const PLACEHOLDER_SNIPPETS: Array<{ label: string; snippet: string }> = [
  { label: '+主题', snippet: '{{主题}}' },
  { label: '+风格', snippet: '{{风格}}' },
  { label: '+主体', snippet: '{{#主体}}，主体：{{主体}}{{/主体}}' },
  { label: '+场景', snippet: '{{#场景}}，场景：{{场景}}{{/场景}}' },
  { label: '+情绪', snippet: '{{#情绪}}，情绪：{{情绪}}{{/情绪}}' },
  { label: '+画幅', snippet: '{{#画幅}}，画幅 {{画幅}}{{/画幅}}' },
  { label: '+镜头数', snippet: '{{#镜头数}}，共 {{镜头数}} 个镜头{{/镜头数}}' },
  { label: '+避坑', snippet: '{{#避坑}}，避坑：{{避坑}}{{/避坑}}' }
];

export function matchesSubCategory(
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

export function resolveCategoryBadgeText(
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

export function toggleDelimitedItem(current: string | undefined, target: string): string {
  const parts = (current ?? '')
    .split(/[、,，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const exists = parts.includes(target);
  const next = exists ? parts.filter((item) => item !== target) : [...parts, target];
  return next.join('、');
}
