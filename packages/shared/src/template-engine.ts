import {
  TEMPLATE_ASPECT_OPTIONS,
  TEMPLATE_AVOID_PRESETS,
  TEMPLATE_MOOD_PRESETS,
  TEMPLATE_MUSIC_AVOID_PRESETS,
  TEMPLATE_MUSIC_STYLE_PRESETS,
  TEMPLATE_STYLE_PRESETS,
  TemplatePresetOption
} from './template-presets';
import {
  DirectPromptLang,
  PromptQualityReport,
  PromptTemplate,
  QueueTargetTool,
  StoryboardItem,
  TemplateAspectRatio,
  TemplateBrief,
  TemplateCategory,
  TemplateMediaType,
  ToolId
} from './types';

export const ALLOWED_TEMPLATE_MEDIA_TYPES = new Set<TemplateMediaType>([
  'video',
  'music',
  'image',
  'text'
]);

export const ALLOWED_TEMPLATE_CATEGORIES = new Set<TemplateCategory>([
  'storyboard',
  'continuity',
  'flow',
  'image-prompt',
  'image',
  'music-prompt',
  'music-direct',
  'audio',
  'research'
]);

const NUMBERED_SHOT_STARTER_RE =
  /^(?:(?:#{1,6}\s*)|(?:[-*]\s+))?(?:\*{1,2})?(?:(?:(?:镜头|分镜|画面|场景|Shot|Scene)\s*)?\d+(?:\s*(?:\([^)\n]{1,32}\)|（[^）\n]{1,32}）))?\s*[.、:：)）]|(?:镜头|分镜|画面|场景|Shot|Scene)\s*\d+(?:\s*(?:\([^)\n]{1,32}\)|（[^）\n]{1,32}）))?\s*[-–—]+)\s*(?:\*{1,2})?\s*/i;
const CLOSING_CHATTER_RE =
  /^(?:希望|祝您|祝你|如需|如果(?:您|你)需要|随时告诉我|Let me know|Hope this helps|Feel free to)/i;

function trimTrailingChatterParagraph(block: string): string {
  const paras = block
    .split(/\r?\n\s*\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  while (paras.length >= 2 && CLOSING_CHATTER_RE.test(paras[paras.length - 1])) {
    paras.pop();
  }
  return paras.join('\n\n');
}

function splitSingleStoryboardSection(section: string): string[] {
  const trimmed = section.trim();
  if (!trimmed) return [];

  const lines = trimmed.split(/\r?\n/);
  const numberedIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (NUMBERED_SHOT_STARTER_RE.test(line.trim())) numberedIndices.push(idx);
  });

  if (numberedIndices.length >= 2) {
    const chunks: string[] = [];
    for (let i = 0; i < numberedIndices.length; i++) {
      const start = numberedIndices[i];
      const end = i + 1 < numberedIndices.length ? numberedIndices[i + 1] : lines.length;
      const sliceLines = lines.slice(start, end);
      const rawFirst = sliceLines[0]?.trim() ?? '';
      const hadOpeningBold = /^(?:(?:#{1,6}\s*)|(?:[-*]\s+))?\*{1,2}/.test(rawFirst);
      let firstClean = rawFirst.replace(NUMBERED_SHOT_STARTER_RE, '').trim();
      if (hadOpeningBold) {
        const boldMarks = firstClean.match(/\*\*/g)?.length ?? 0;
        if (boldMarks % 2 === 1) {
          firstClean = firstClean.replace(/\*{1,2}$/, '').trim();
        }
      }
      sliceLines[0] = firstClean;

      let block = sliceLines.join('\n').trim();
      if (i === numberedIndices.length - 1 && block) {
        block = trimTrailingChatterParagraph(block);
      }
      if (block) chunks.push(block);
    }
    if (chunks.length > 0) return chunks;
  }

  const paras = trimmed
    .split(/\r?\n\s*\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  while (paras.length >= 2 && CLOSING_CHATTER_RE.test(paras[paras.length - 1])) {
    paras.pop();
  }
  return paras;
}

/** 拆分多段分镜文本：兼容 --- 分区与 Gemini Markdown 编号列表，自动过滤开头客套与结尾寒暄 */
export function splitStoryboardPrompts(input: string): string[] {
  const trimmed = input.trim();
  if (!trimmed) return [];

  if (/^\s*---+\s*$/m.test(trimmed)) {
    return trimmed
      .split(/^\s*---+\s*$/m)
      .flatMap((section) => splitSingleStoryboardSection(section))
      .filter(Boolean);
  }

  return splitSingleStoryboardSection(trimmed);
}

export interface StoryboardPart {
  text: string;
  kind?: 'music';
}

const QUEUE_MUSIC_SCORE_RE =
  /\b(?:bpm|tempo|rhodes|synthwave|chillhop|lo-fi|guzheng|dizi|cello|brass|hi-hats?|slap bass|reverb|outro|intro|chorus|soundtrack|instrumental|chord progression|studio mix|arpeggiated)\b|(?:bpm|配乐|编曲|混响|节奏型|前奏|尾奏|副歌|钢琴|古筝|竹笛|弦乐)/gi;
const QUEUE_VIDEO_SCORE_RE =
  /\b(?:shot|camera|dolly|tracking|close-up|medium shot|wide shot|35mm|50mm|85mm|depth of field|anamorphic|film grain|lighting|rim light|framing)\b|(?:运镜|景别|推镜|拉镜|特写|全景|景深|光影|分镜)/gi;

const MUSIC_HEADING_RE = /^[#*\s【[]{0,6}(?:flow\s*music|配乐提示|背景音乐|music prompt|bgm)/i;
const SECTION_SEPARATOR_RE = /^\s*---+\s*$/m;

function looksLikeMusicPrompt(text: string, afterSeparator: boolean): boolean {
  if (MUSIC_HEADING_RE.test(text)) return true;
  const music = text.match(QUEUE_MUSIC_SCORE_RE)?.length ?? 0;
  const video = text.match(QUEUE_VIDEO_SCORE_RE)?.length ?? 0;
  // 分隔线之后的段落按约定就是配乐，门槛低一些；正文里偶尔提到乐器的分镜不能误判
  return afterSeparator ? music > video : music >= 3 && video === 0;
}

/** 拆分草稿并标出其中的配乐提示词（通常是 --- 之后的段落），避免它被当成分镜发给 Flow */
export function splitStoryboardItems(input: string): StoryboardPart[] {
  return input
    .trim()
    .split(SECTION_SEPARATOR_RE)
    .flatMap((section, sectionIndex) =>
      splitSingleStoryboardSection(section).map((text): StoryboardPart =>
        looksLikeMusicPrompt(text, sectionIndex > 0) ? { text, kind: 'music' } : { text }
      )
    );
}

/** 按分镜条目推断队列主派发工具：只要有画面分镜就以它们为准 */
export function inferQueueTargetForParts(parts: StoryboardPart[]): QueueTargetTool {
  const shots = parts.filter((p) => p.kind !== 'music');
  return shots.length === 0 && parts.length > 0
    ? 'flowmusic'
    : inferQueueTargetTool(shots.map((p) => p.text));
}

/** 根据拆分队列的语义内容推断主派发工具（纯音乐编曲队列优先推荐 flowmusic，视频分镜队列推荐 flow） */
export function inferQueueTargetTool(items: string[]): QueueTargetTool {
  let musicHits = 0;
  let videoHits = 0;
  for (const item of items.slice(0, 12)) {
    const m = item.match(QUEUE_MUSIC_SCORE_RE)?.length ?? 0;
    const v = item.match(QUEUE_VIDEO_SCORE_RE)?.length ?? 0;
    if (m > v) musicHits += 1;
    else if (v > m) videoHits += 1;
  }
  return musicHits > videoHits ? 'flowmusic' : 'flow';
}

const DEFAULT_STYLE_ZH = '电影写实质感（统一胶片色调与自然光影）';
const DEFAULT_STYLE_EN = '35mm cinematic photorealism, balanced filmic color grading';
const DEFAULT_MUSIC_STYLE_ZH = '现代高质感编曲（层次清晰、节奏稳健、自然混响收束）';
const DEFAULT_MUSIC_STYLE_EN =
  'modern studio-grade arrangement, balanced tonal clarity, cohesive dynamic flow';

const ALL_STYLE_PRESETS: TemplatePresetOption[] = [
  ...TEMPLATE_STYLE_PRESETS,
  ...TEMPLATE_MUSIC_STYLE_PRESETS
];
const ALL_AVOID_PRESETS = [...TEMPLATE_AVOID_PRESETS, ...TEMPLATE_MUSIC_AVOID_PRESETS];

function translatePresetOrCustom(
  raw: string | undefined,
  presets: TemplatePresetOption[],
  locale: 'zh' | 'en'
): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return '';

  const exact = presets.find((p) => p.label === trimmed);
  if (exact) {
    return locale === 'en' ? exact.enPrompt : `${exact.label}（${exact.zhHint}）`;
  }

  const segments = trimmed
    .split(/[+、,，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length > 1 && segments.some((seg) => presets.some((p) => p.label === seg))) {
    return segments
      .map((seg) => {
        const hit = presets.find((p) => p.label === seg);
        if (!hit) return seg;
        return locale === 'en' ? hit.enPrompt : `${hit.label}（${hit.zhHint}）`;
      })
      .join(locale === 'en' ? ', ' : '、');
  }

  return trimmed;
}

function translateAvoid(raw: string | undefined, locale: 'zh' | 'en'): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return '';
  if (locale === 'zh') return trimmed;

  return trimmed
    .split(/[、,，]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((seg) => ALL_AVOID_PRESETS.find((p) => p.label === seg)?.enPrompt ?? seg)
    .join(', ');
}

function translateAspect(
  raw: TemplateAspectRatio | undefined,
  locale: 'zh' | 'en'
): { hasExplicit: boolean; text: string } {
  if (!raw) {
    return {
      hasExplicit: false,
      text: locale === 'en' ? '16:9 widescreen cinema framing' : '16:9 横屏电影构图'
    };
  }
  const found = TEMPLATE_ASPECT_OPTIONS.find((opt) => opt.value === raw);
  const text = found ? (locale === 'en' ? found.enPrompt : found.zhHint) : raw;
  return { hasExplicit: true, text };
}

/** 将模板中的 {{主题}}/{{风格}}/{{主体}}/{{场景}}/{{情绪}}/{{画幅}}/{{镜头数}}/{{避坑}} 及条件块替换为具体创意简报内容 */
export function renderTemplate(
  template: string,
  topicOrBrief: string | TemplateBrief,
  style?: string,
  opts?: { locale?: 'zh' | 'en'; mediaType?: TemplateMediaType }
): string {
  const locale: 'zh' | 'en' = opts?.locale === 'en' ? 'en' : 'zh';
  const brief: TemplateBrief =
    typeof topicOrBrief === 'string'
      ? { topic: topicOrBrief, style }
      : { ...topicOrBrief, style: topicOrBrief.style ?? style };

  const rawTopic = brief.topic.trim();
  const cleanTopic = rawTopic || '未命名主题';
  const fallbackStyle =
    opts?.mediaType === 'music'
      ? locale === 'en'
        ? DEFAULT_MUSIC_STYLE_EN
        : DEFAULT_MUSIC_STYLE_ZH
      : locale === 'en'
      ? DEFAULT_STYLE_EN
      : DEFAULT_STYLE_ZH;
  const styleText =
    translatePresetOrCustom(brief.style, ALL_STYLE_PRESETS, locale) || fallbackStyle;
  const cleanSubject = brief.subject?.trim() ?? '';
  const cleanScene = brief.scene?.trim() ?? '';
  const moodText = translatePresetOrCustom(brief.mood, TEMPLATE_MOOD_PRESETS, locale);
  const aspectInfo = translateAspect(brief.aspectRatio, locale);
  const hasExplicitShots = typeof brief.shotCount === 'number' && brief.shotCount > 0;
  const shotsText = String(hasExplicitShots ? brief.shotCount : 4);
  const avoidText = translateAvoid(brief.avoid, locale);

  const presenceMap: Record<string, boolean> = {
    主题: Boolean(rawTopic),
    topic: Boolean(rawTopic),
    风格: Boolean(brief.style?.trim()),
    style: Boolean(brief.style?.trim()),
    主体: Boolean(cleanSubject),
    subject: Boolean(cleanSubject),
    场景: Boolean(cleanScene),
    scene: Boolean(cleanScene),
    情绪: Boolean(moodText),
    mood: Boolean(moodText),
    画幅: aspectInfo.hasExplicit,
    aspect: aspectInfo.hasExplicit,
    镜头数: hasExplicitShots,
    shots: hasExplicitShots,
    避坑: Boolean(avoidText),
    avoid: Boolean(avoidText)
  };

  let out = template.replace(
    /\{\{#\s*(主题|topic|风格|style|主体|subject|场景|scene|情绪|mood|画幅|aspect|镜头数|shots|避坑|avoid)\s*\}\}([\s\S]*?)\{\{\/\s*\1\s*\}\}/gi,
    (_full, rawKey: string, inner: string) => {
      const present = presenceMap[rawKey.toLowerCase()] ?? false;
      return present ? inner : '';
    }
  );

  out = out
    .replace(/\{\{\s*(?:主题|topic)\s*\}\}/gi, cleanTopic)
    .replace(/\{\{\s*(?:风格|style)\s*\}\}/gi, styleText)
    .replace(/\{\{\s*(?:主体|subject)\s*\}\}/gi, cleanSubject)
    .replace(/\{\{\s*(?:场景|scene)\s*\}\}/gi, cleanScene)
    .replace(/\{\{\s*(?:情绪|mood)\s*\}\}/gi, moodText)
    .replace(/\{\{\s*(?:画幅|aspect)\s*\}\}/gi, aspectInfo.text)
    .replace(/\{\{\s*(?:镜头数|shots)\s*\}\}/gi, shotsText)
    .replace(/\{\{\s*(?:避坑|avoid)\s*\}\}/gi, avoidText);

  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([，。；：！？,.;!?])/g, '$1')
    .replace(/,[ \t]*,/g, ',')
    .replace(/，[ \t]*，/g, '，')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 判断模板是否包含必须由用户填写的 {{主题}} / {{topic}} 占位符 */
export function templateNeedsTopic(template: string): boolean {
  return /\{\{\s*(?:主题|topic)\s*\}\}/i.test(template);
}

const PLACEHOLDER_CANONICAL_ORDER: Array<{ canonical: string; pattern: RegExp }> = [
  { canonical: '主题', pattern: /\{\{\s*#?\s*(?:主题|topic)\s*\}\}/i },
  { canonical: '主体', pattern: /\{\{\s*#?\s*(?:主体|subject)\s*\}\}/i },
  { canonical: '场景', pattern: /\{\{\s*#?\s*(?:场景|scene)\s*\}\}/i },
  { canonical: '风格', pattern: /\{\{\s*#?\s*(?:风格|style)\s*\}\}/i },
  { canonical: '情绪', pattern: /\{\{\s*#?\s*(?:情绪|mood)\s*\}\}/i },
  { canonical: '画幅', pattern: /\{\{\s*#?\s*(?:画幅|aspect)\s*\}\}/i },
  { canonical: '镜头数', pattern: /\{\{\s*#?\s*(?:镜头数|shots)\s*\}\}/i },
  { canonical: '避坑', pattern: /\{\{\s*#?\s*(?:避坑|avoid)\s*\}\}/i }
];

/** 提取模板正文中出现过的标准变量名列表（去重并按固定逻辑顺序返回） */
export function extractTemplatePlaceholders(template: string): string[] {
  return PLACEHOLDER_CANONICAL_ORDER.filter((item) => item.pattern.test(template)).map(
    (item) => item.canonical
  );
}

/** 合并内置模板：自动静默升级未魔改的旧版内置模板、补齐新增模板与分类元数据，同时完整保留用户自定义修改与自建模板 */
export function mergeDefaultTemplates(
  stored: PromptTemplate[] | undefined,
  defaults: PromptTemplate[],
  legacyContents: Record<string, string[]> = {}
): { templates: PromptTemplate[]; migrated: boolean } {
  if (!Array.isArray(stored) || stored.length === 0) {
    return { templates: defaults.map((t) => ({ ...t })), migrated: false };
  }

  const storedById = new Map<string, PromptTemplate>();
  for (const item of stored) {
    if (item && typeof item.id === 'string' && item.id.trim() && !storedById.has(item.id)) {
      storedById.set(item.id, item);
    }
  }

  const defaultIds = new Set(defaults.map((d) => d.id));
  let migrated = storedById.size !== stored.length;
  const mergedBuiltIns: PromptTemplate[] = [];

  for (const def of defaults) {
    const existing = storedById.get(def.id);
    if (!existing) {
      mergedBuiltIns.push({ ...def });
      migrated = true;
      continue;
    }

    const trimmedExisting = existing.content.trim();
    const legacyList = legacyContents[def.id] ?? [];
    const isUnmodifiedLegacy = legacyList.some((old) => old.trim() === trimmedExisting);

    if (isUnmodifiedLegacy) {
      mergedBuiltIns.push({ ...def });
      migrated = true;
    } else {
      const isUntouchedPreV4 = !existing.mediaType && trimmedExisting === def.content.trim();
      const nextMediaType = existing.mediaType ?? def.mediaType;
      const nextCategory = isUntouchedPreV4 ? def.category : existing.category ?? def.category;
      const nextDescription = isUntouchedPreV4
        ? def.description
        : existing.description ?? def.description;
      const nextTags = isUntouchedPreV4
        ? def.tags
        : existing.tags && existing.tags.length > 0
        ? existing.tags
        : def.tags;
      const nextOutputLang = isUntouchedPreV4
        ? def.outputLang
        : existing.outputLang ?? def.outputLang;
      const nextEnContent =
        existing.enContent ??
        (def.enContent &&
        (trimmedExisting === def.content.trim() || trimmedExisting === def.enContent.trim())
          ? def.enContent
          : undefined);
      if (
        nextMediaType !== existing.mediaType ||
        nextCategory !== existing.category ||
        nextDescription !== existing.description ||
        nextTags !== existing.tags ||
        nextOutputLang !== existing.outputLang ||
        nextEnContent !== existing.enContent
      ) {
        migrated = true;
      }
      mergedBuiltIns.push({
        ...existing,
        ...(nextEnContent ? { enContent: nextEnContent } : {}),
        ...(nextMediaType ? { mediaType: nextMediaType } : {}),
        ...(nextCategory ? { category: nextCategory } : {}),
        ...(nextDescription ? { description: nextDescription } : {}),
        ...(nextTags ? { tags: nextTags } : {}),
        ...(nextOutputLang ? { outputLang: nextOutputLang } : {})
      });
    }
  }

  const extras: PromptTemplate[] = [];
  const seenExtras = new Set<string>();
  for (const item of stored) {
    const id = item?.id?.trim();
    if (!id || defaultIds.has(id) || seenExtras.has(id)) continue;
    seenExtras.add(id);
    extras.push(item);
  }

  return {
    templates: [...mergedBuiltIns, ...extras],
    migrated
  };
}

function normalizeContinuityBrief(styleOrBrief?: string | Partial<TemplateBrief>): {
  styleLine: string;
  constraintsBlock: string;
} {
  const brief: Partial<TemplateBrief> =
    typeof styleOrBrief === 'string' ? { style: styleOrBrief } : styleOrBrief ?? {};

  const styleLine =
    translatePresetOrCustom(brief.style, ALL_STYLE_PRESETS, 'zh') ||
    '电影写实质感（统一 35mm 胶片色调、主光方向与自然景深）';

  const extraLines: string[] = [];
  if (brief.subject?.trim()) extraLines.push(`【锁定主体特征】${brief.subject.trim()}`);
  if (brief.scene?.trim()) extraLines.push(`【锁定场景光影】${brief.scene.trim()}`);
  if (brief.mood?.trim()) {
    const moodText = translatePresetOrCustom(brief.mood, TEMPLATE_MOOD_PRESETS, 'zh');
    extraLines.push(`【期望氛围情绪】${moodText}`);
  }
  if (brief.aspectRatio) {
    extraLines.push(`【目标画幅构图】${translateAspect(brief.aspectRatio, 'zh').text}`);
  }
  if (brief.avoid?.trim()) {
    extraLines.push(`【严禁避坑】${brief.avoid.trim()}`);
  }

  const constraintsBlock = extraLines.length > 0 ? `\n${extraLines.join('\n')}` : '';
  return { styleLine, constraintsBlock };
}

/** 构造发往 Gemini 的分镜队列整体「丝滑衔接」精修提示词 */
export function buildContinuityPolishPrompt(
  items: StoryboardItem[],
  styleOrBrief?: string | Partial<TemplateBrief>
): string {
  const validItems = items
    .filter((item) => item.kind !== 'music')
    .map((item) => item.text.trim())
    .filter(Boolean);
  const numbered = validItems.map((text, idx) => `${idx + 1}. ${text}`).join('\n\n');
  const { styleLine, constraintsBlock } = normalizeContinuityBrief(styleOrBrief);

  return (
    `下面是我当前的分镜队列草稿（共 ${validItems.length} 个镜头），请结合统一视觉风格「${styleLine}」将其整体润色升级为「高度连贯、可直接逐条发给 Google Flow」的英文分镜脚本：` +
    `${constraintsBlock}\n\n` +
    `${numbered}\n\n` +
    '请严格按以下要求重构每个分镜：\n' +
    '1. 锁定视觉圣经并在每一镜完整复述：人物外貌/发型/服饰/材质、场景陈设、主光源方向与色彩基调。因为 Flow 每条单独渲染，严禁出现 "same person / previous shot / continues from above" 等跨镜指代词。\n' +
    '2. 动作化与单一运镜：把抽象情绪改写为可拍摄的肢体动作与眼神变化，每条聚焦 1 个核心物理动作与 1 个克制稳健的运镜。\n' +
    '3. 建立丝滑头尾衔接：保持 180° 空间轴线与运动方向一致，让第 N 镜片尾 0.5 秒的动作矢量或光线收束自然承接为第 N+1 镜开篇的起始状态。\n' +
    `4. 保持原有镜头数量（共 ${validItems.length} 条）与核心剧情递进；不要输出开场白、总结语、标题、Markdown 加粗或 "Opening beat:" / "Exit bridge cue:" 等标签前缀，直接按 1. 2. 3. ... 格式输出纯英文段落，方便我一键拆分覆盖原分镜队列。`
  );
}

/** 构造发往 Gemini 的两镜头间「过渡桥接镜头」生成提示词 */
export function buildBridgeShotPrompt(
  prevShot: string,
  nextShot: string,
  styleOrBrief?: string | Partial<TemplateBrief>
): string {
  const { styleLine, constraintsBlock } = normalizeContinuityBrief(styleOrBrief);

  return (
    `我在剪辑分镜时，下面前后两个镜头直接拼接略显生硬。请基于统一视觉风格「${styleLine}」${constraintsBlock ? `\n${constraintsBlock.trimStart()}` : ''}，在两镜之间生成 3 个不同方案的 3 秒过渡桥接镜头英文 Google Flow 提示词供我挑选：\n\n` +
    `【前一镜头】\n${prevShot.trim()}\n\n` +
    `【后一镜头】\n${nextShot.trim()}\n\n` +
    '请输出以下 3 个备选过渡镜头：\n' +
    '1. 细节过场缓冲（提取共有材质、手部/局部微距或环境物件动作承前启后）\n' +
    '2. 前景遮挡 / 动势匹配转场（与前后镜头同向运动的虚焦前景划过或甩镜揭示）\n' +
    '3. 光影与情绪呼吸空镜（利用同色系光线流动、倒影或散焦光斑完成平滑转场）\n\n' +
    '要求：每条必须自包含完整画风与光源锚点，片尾预留 0.5s 稳定出点；不要写中文解释、标题、加粗或任何结构标签前缀，直接按 1. 2. 3. 输出 3 段纯英文提示词。'
  );
}

/** 根据显式字段、子分类或目标工具推导模板所属媒体大类（视频 / 音乐 / 图片 / 文案资料） */
export function inferTemplateMediaType(
  tpl: Pick<PromptTemplate, 'mediaType' | 'category' | 'targetToolId'>
): TemplateMediaType {
  if (tpl.mediaType && ALLOWED_TEMPLATE_MEDIA_TYPES.has(tpl.mediaType)) {
    return tpl.mediaType;
  }
  switch (tpl.category) {
    case 'music-prompt':
    case 'music-direct':
      return 'music';
    case 'image-prompt':
    case 'image':
      return 'image';
    case 'audio':
      return tpl.targetToolId === 'flowmusic' ? 'music' : 'text';
    case 'research':
      return 'text';
    case 'storyboard':
    case 'continuity':
    case 'flow':
      return 'video';
    default:
      if (tpl.targetToolId === 'flowmusic') return 'music';
      if (tpl.targetToolId === 'notebooklm' || tpl.targetToolId === 'aistudio') return 'text';
      return 'video';
  }
}

/** 推断模板的默认输出语言（默认全部中文，仅当用户切换为 EN 且目标为 Flow/Flow Music 时默认英文） */
export function inferTemplateOutputLang(
  targetToolId?: ToolId,
  defaultDirectLang: DirectPromptLang = 'zh'
): 'zh' | 'en' {
  return defaultDirectLang === 'en' && (targetToolId === 'flow' || targetToolId === 'flowmusic')
    ? 'en'
    : 'zh';
}

/** 根据用户全局直发语言偏好解析当前模板应使用的文本变体与语言 */
export function resolveTemplateVariant(
  tpl: PromptTemplate,
  directPromptLang: DirectPromptLang = 'zh'
): { content: string; lang: 'zh' | 'en'; isBilingual: boolean } {
  const enText = tpl.enContent?.trim();
  if (enText) {
    return directPromptLang === 'en'
      ? { content: tpl.enContent!, lang: 'en', isBilingual: true }
      : { content: tpl.content, lang: 'zh', isBilingual: true };
  }
  return {
    content: tpl.content,
    lang: tpl.outputLang ?? inferTemplateOutputLang(tpl.targetToolId, directPromptLang),
    isBilingual: false
  };
}

/** 生成「把当前创作简报润色/翻译为纯英文提示词」的 Gemini 派发指令 */
export function buildGeminiTranslatePrompt(
  brief: TemplateBrief,
  targetToolId?: ToolId,
  renderedDraft?: string,
  mediaType?: TemplateMediaType
): string {
  const isMusic = targetToolId === 'flowmusic' || mediaType === 'music';
  const isImage = !isMusic && mediaType === 'image';
  const styleLine =
    translatePresetOrCustom(brief.style, ALL_STYLE_PRESETS, 'en') ||
    (isMusic ? DEFAULT_MUSIC_STYLE_EN : DEFAULT_STYLE_EN);
  const moodLine = translatePresetOrCustom(brief.mood, TEMPLATE_MOOD_PRESETS, 'en');
  const avoidLine = translateAvoid(brief.avoid, 'en');
  const lines: string[] = [];

  if (brief.topic.trim()) lines.push(`- Theme / Idea: ${brief.topic.trim()}`);
  if (brief.subject?.trim()) lines.push(`- Subject / Focus: ${brief.subject.trim()}`);
  if (brief.scene?.trim()) lines.push(`- Setting / Atmosphere: ${brief.scene.trim()}`);
  lines.push(`- Style: ${styleLine}`);
  if (moodLine) lines.push(`- Mood: ${moodLine}`);
  if (!isMusic && brief.aspectRatio) {
    lines.push(`- Aspect Framing: ${translateAspect(brief.aspectRatio, 'en').text}`);
  }
  if (avoidLine) lines.push(`- Strictly Avoid: ${avoidLine}`);
  if (renderedDraft?.trim()) lines.push(`- Current Mixed Draft:\n${renderedDraft.trim()}`);

  if (isMusic) {
    return (
      '请把下面这段创意简报翻译并扩写为 1 段可直接粘贴到 Google Flow Music 生成配乐的纯英文提示词：\n\n' +
      `${lines.join('\n')}\n\n` +
      '要求：写清曲风、情绪递进、主奏乐器编制、节奏/BPM、混音质感与自然淡出尾音；直接输出最终英文段落，不要任何中文解释、标题、引号或编号。'
    );
  }

  if (isImage) {
    return (
      '请把下面这段中文创意简报与草稿翻译并润色为 1 段可直接粘贴到 Google Flow / Whisk 生成高清图片的纯英文提示词：\n\n' +
      `${lines.join('\n')}\n\n` +
      '要求：保留全部主体外观、服饰材质、场景光影与画幅构图信息，写明焦段景深、主光源/轮廓光方向、色彩基调与微细节质感，不要文字水印；直接输出最终英文段落，不要任何中文解释、引号、标题或前缀。'
    );
  }

  return (
    '请把下面这段中文创意简报与草稿翻译并润色为 1 段可直接粘贴到 Google Flow 生成画面的电影级纯英文提示词：\n\n' +
    `${lines.join('\n')}\n\n` +
    '要求：保留全部主体外观、场景光影与画幅信息，聚焦 1 个清晰可见的主体动作 + 1 个稳健可控运镜，写明主光源方向、色彩基调与材质细节，结尾自然留半秒稳定感并附带避坑约束；直接输出最终英文段落，不要任何中文解释、引号、标题或前缀。'
  );
}

const QUALITY_CAMERA_RE =
  /\b(?:shot|frame|framed|lens|dolly|pan|tilt|zoom|track|tracking|orbit|orbital|close-up|medium|wide|establishing|anamorphic|35mm|50mm|85mm|depth of field|dof|bpm|tempo|intro|outro|mix|rhythm|beat|groove|camera|pull-back|push-in|turnaround|three-quarter|composition|framing|pedestal|bridge|chorus|verse|drop|build-up|ostinato|fade-out)\b|(?:运镜|推镜|拉镜|摇镜|环绕|跟拍|特写|近景|中景|远景|全景|航拍|景别|景深|焦段|画幅|镜头|构图|三视图|海报|副歌|前奏|尾奏|段落|鼓点|节奏|编曲|混音)/i;
const QUALITY_LIGHTING_RE =
  /\b(?:light|lighting|rim|neon|golden hour|shadow|chiaroscuro|grain|film|cinematic|photoreal|anime|cel|ink|color|palette|tone|mood|warm|cold|teal|amber|contrast|synth|piano|acoustic|reverb|ambient|stylized|visual|fm|808|rhodes|slap bass|brass|strings|guzheng|flute|dizi|lo-fi|synthwave|city pop|orchestral|indie|jazz|studio mix|saxophone|percussion|soundtrack|instrumental)\b|(?:光线|光源|逆光|侧光|轮廓光|霓虹|阴影|暗部|暖色|冷色|色温|色彩|色调|胶片|风格|画风|质感|氛围|情绪|音色|混响|合成器|钢琴|电钢|贝斯|古筝|竹笛|弦乐|爵士|民谣|棚拍)/i;
const QUALITY_SUBJECT_RE =
  /\b(?:coat|jacket|dress|wear|wearing|hair|face|eye|eyes|hand|hands|rain|wet|puddle|street|alley|forest|mountain|room|window|table|glass|silk|leather|metal|matte|fabric|texture|surface|reflection|wind|mist|walk|walking|run|running|turn|turning|hold|holding|pour|pouring|look|looking|violin|drums?|guitar|vocal|bass|brass|strings|courier|character|product|melody|chords?|arpeggios?|hi-hats?|snare|kick|percussion|flute|guzheng|shaker|saxophone|soundscape|poster|portrait|backdrop|silhouette|key art)\b|(?:主角|人物|角色|穿|雨衣|风衣|外套|发型|眼神|面部|手部|动作|姿态|场景|街道|小巷|森林|山脉|室内|桌面|橱窗|雨水|积水|倒影|雾气|材质|肌理|纹理|质感|细节|器物|乐器|弦乐|鼓组|人声|旋律|和弦|海报|产品|封面)/i;
const QUALITY_NEGATIVE_RE =
  /\b(?:avoid|avoiding|strictly|without|never|no\s+(?:text|watermark|logo|subtitles?|bystanders?|vocals?|lyrics|shaking|embedded|garbled)|prohibit|forbidden|prevent|consistent|stabilized|clean\s+(?:ending|settle|fade-out|breathing)|morphing|distorted|clipping|muddy|resolving|smooth fade-out)\b|(?:避坑|避免|严禁|禁止|不要|无文字|无水印|防人脸|防变形|防穿帮|不要加|一致|稳定|留白|干净|禁止使用|纯器乐|无人声|无失真)/i;

/** 实时评估提示词（渲染结果或草稿）的信息密度与完整性（0-100 分） */
export function evaluatePromptQuality(
  promptText: string,
  lang: 'zh' | 'en' = 'zh'
): PromptQualityReport {
  const trimmed = promptText.trim();
  if (!trimmed) {
    return {
      score: 0,
      level: 'low',
      label: '待补充',
      dimensions: {
        length: false,
        cameraOrStructure: false,
        lightingOrStyle: false,
        subjectOrDetail: false,
        negativeOrConstraint: false
      },
      missingHints: ['补充细节篇幅', '补充运镜/结构', '补充光影/风格', '补充主体/场景细节', '补充避坑约束']
    };
  }

  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const hasLength = lang === 'en' ? wordCount >= 18 || trimmed.length >= 95 : trimmed.length >= 45;
  const cameraOrStructure = QUALITY_CAMERA_RE.test(trimmed);
  const lightingOrStyle = QUALITY_LIGHTING_RE.test(trimmed);
  const subjectOrDetail = QUALITY_SUBJECT_RE.test(trimmed);
  const negativeOrConstraint = QUALITY_NEGATIVE_RE.test(trimmed);

  const missingHints: string[] = [];
  if (!hasLength) missingHints.push('补充细节篇幅');
  if (!cameraOrStructure) missingHints.push('补充运镜/结构');
  if (!lightingOrStyle) missingHints.push('补充光影/风格');
  if (!subjectOrDetail) missingHints.push('补充主体/场景细节');
  if (!negativeOrConstraint) missingHints.push('补充避坑约束');

  const hitCount =
    (hasLength ? 1 : 0) +
    (cameraOrStructure ? 1 : 0) +
    (lightingOrStyle ? 1 : 0) +
    (subjectOrDetail ? 1 : 0) +
    (negativeOrConstraint ? 1 : 0);
  const score = hitCount * 20;
  const level: PromptQualityReport['level'] =
    score >= 80 ? 'high' : score >= 50 ? 'medium' : 'low';
  const label = level === 'high' ? '高密度' : level === 'medium' ? '良好' : '待补充';

  return {
    score,
    level,
    label,
    dimensions: {
      length: hasLength,
      cameraOrStructure,
      lightingOrStyle,
      subjectOrDetail,
      negativeOrConstraint
    },
    missingHints
  };
}
