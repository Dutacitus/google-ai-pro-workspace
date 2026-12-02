import {
  TEMPLATE_ASPECT_OPTIONS,
  TEMPLATE_AVOID_PRESETS,
  TEMPLATE_MOOD_PRESETS,
  TEMPLATE_MUSIC_AVOID_PRESETS,
  TEMPLATE_MUSIC_STYLE_PRESETS,
  TEMPLATE_STYLE_PRESETS,
  TemplatePresetOption
} from './default-rules';
import {
  BriefPreset,
  CustomToolsState,
  ProjectMediaEntry,
  PromptQualityReport,
  PromptTemplate,
  RecentPromptEntry,
  StoryboardItem,
  TemplateAspectRatio,
  TemplateBrief,
  TemplateBriefExtras,
  TemplateCategory,
  TemplateMediaType,
  ToolConfig,
  ToolId,
  UsageStats
} from './types';

/** 合并用户自定义工具、显隐状态与排序 */
export function applyCustomTools(
  baseTools: ToolConfig[],
  custom?: CustomToolsState | null
): ToolConfig[] {
  const hiddenSet = new Set<ToolId>(custom?.hiddenIds ?? []);
  const byId = new Map<ToolId, ToolConfig>();

  for (const tool of baseTools) {
    byId.set(tool.id, {
      ...tool,
      enabled: !hiddenSet.has(tool.id)
    });
  }

  for (const customTool of custom?.customTools ?? []) {
    if (!customTool?.id || !customTool.name || !customTool.defaultUrl) continue;
    const urlPrefixes =
      customTool.urlPrefixes?.length > 0 ? customTool.urlPrefixes : [customTool.defaultUrl];
    byId.set(customTool.id, {
      ...customTool,
      urlPrefixes,
      isCustom: true,
      enabled: !hiddenSet.has(customTool.id),
      quotaRule: customTool.quotaRule ?? { fallbackText: '自定义在线' }
    });
  }

  const ordered: ToolConfig[] = [];
  const seen = new Set<ToolId>();

  for (const id of custom?.order ?? []) {
    const found = byId.get(id);
    if (found && !seen.has(id)) {
      ordered.push(found);
      seen.add(id);
    }
  }

  for (const [id, tool] of byId.entries()) {
    if (!seen.has(id)) {
      ordered.push(tool);
      seen.add(id);
    }
  }

  return ordered;
}

/** 从文本中解析数值余额（兼容 "1,250"、"剩余: 1,250 积分" 等） */
export function parseNumericBalance(raw: string): number | undefined {
  const match = raw.match(/\d[\d,]*(?:\.\d+)?/);
  if (!match) return undefined;
  const num = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(num) ? num : undefined;
}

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
      if (
        nextMediaType !== existing.mediaType ||
        nextCategory !== existing.category ||
        nextDescription !== existing.description ||
        nextTags !== existing.tags ||
        nextOutputLang !== existing.outputLang
      ) {
        migrated = true;
      }
      mergedBuiltIns.push({
        ...existing,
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
  const validItems = items.map((item) => item.text.trim()).filter(Boolean);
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

export function formatLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 记录单次工具使用，维护今日计数与滚动 7 天计数 */
export function recordDailyUsage(
  prev: UsageStats | undefined,
  now: Date = new Date()
): UsageStats {
  const todayKey = formatLocalDateKey(now);
  const nextDaily: Record<string, number> = { ...(prev?.dailyCounts ?? {}) };
  nextDaily[todayKey] = (nextDaily[todayKey] ?? 0) + 1;

  // 仅保留最近 7 天（含今天）
  const allowedKeys = new Set<string>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    allowedKeys.add(formatLocalDateKey(d));
  }

  let weekCount = 0;
  for (const key of Object.keys(nextDaily)) {
    if (!allowedKeys.has(key)) {
      delete nextDaily[key];
    } else {
      weekCount += nextDaily[key];
    }
  }

  return {
    todayDate: todayKey,
    todayCount: nextDaily[todayKey],
    weekCount,
    dailyCounts: nextDaily
  };
}

/** 清洗项目名或文件名片段，防止路径穿越与非法字符 */
export function sanitizePathSegment(raw: string, fallback = 'default'): string {
  const base = raw
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .pop() ?? '';
  const cleaned = base
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned.slice(0, 80);
}

/** 清洗文件名并保留扩展名（截断超长文件名时不切掉 .mp4 / .md 等后缀） */
export function sanitizeFilenamePreserveExt(
  raw: string,
  fallback = 'output.bin',
  maxLen = 120
): string {
  const base = raw
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .pop() ?? '';
  const cleaned = base
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  if (cleaned.length <= maxLen) return cleaned;

  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot > 0) {
    const ext = cleaned.slice(lastDot + 1);
    if (/^[A-Za-z0-9]{1,10}$/.test(ext)) {
      const extWithDot = `.${ext}`;
      if (maxLen > extWithDot.length) {
        const rawStem = cleaned.slice(0, lastDot).replace(/[.\s]+$/g, '');
        const maxStemLen = maxLen - extWithDot.length;
        const safeStem = rawStem.slice(0, maxStemLen).replace(/[.\s]+$/g, '');
        if (safeStem) {
          return `${safeStem}${extWithDot}`;
        }
      }
    }
  }

  const truncated = cleaned.slice(0, maxLen).replace(/[.\s]+$/g, '');
  return truncated || fallback;
}

/** 将字节数格式化为人类可读体积 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** 将秒数格式化为紧凑时长标签（如 4.5s、1:15） */
export function formatDuration(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const totalSec = Math.round(sec);
  const mins = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/** 生成 Flow / Flow Music 下载自动归类相对路径（位于浏览器默认下载目录下） */
export function buildDownloadSubpath(
  project: string,
  toolId: string,
  originalFilename: string,
  now: Date = new Date()
): string {
  const safeProject = sanitizePathSegment(project, '默认项目');
  const safeTool = sanitizePathSegment(toolId, 'ai-tool');
  const safeFile = sanitizeFilenamePreserveExt(originalFilename, 'output.bin', 110);

  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  return `GoogleAIWorkspace/${safeProject}/${safeTool}-${stamp}-${safeFile}`;
}

/** 将新发送的 Prompt 插入最近使用历史（去重并截断上限） */
export function pushRecentPrompt(
  list: RecentPromptEntry[],
  text: string,
  targetToolId: ToolId,
  maxItems = 10,
  now = Date.now()
): RecentPromptEntry[] {
  const trimmed = text.trim();
  if (!trimmed) return list;

  const deduped = list.filter((entry) => entry.text.trim() !== trimmed);
  return [{ id: `rp-${now}`, text: trimmed, targetToolId, sentAt: now }, ...deduped].slice(
    0,
    maxItems
  );
}

/** 根据草稿首行语义自动生成默认归档文件名 */
export function buildDefaultArchiveFilename(
  draft: string,
  activeToolId?: ToolId | null,
  now: Date = new Date()
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const timeStamp = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const fullStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate()
  )}-${timeStamp}`;

  const firstLine =
    draft
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) ?? '';
  const stripped = firstLine.replace(/^[#>*\-\s\d.、]+/, '').slice(0, 24);
  const safeSnippet = sanitizePathSegment(stripped, '__EMPTY__');

  if (safeSnippet !== '__EMPTY__' && /[\p{L}\p{N}]/u.test(safeSnippet)) {
    return `${safeSnippet}-${timeStamp}.md`;
  }

  const safeTool = sanitizePathSegment(activeToolId || 'prompt', 'prompt');
  return `${safeTool}-${fullStamp}.md`;
}

const ALLOWED_TEMPLATE_MEDIA_TYPES = new Set<TemplateMediaType>([
  'video',
  'music',
  'image',
  'text'
]);

const ALLOWED_TEMPLATE_CATEGORIES = new Set<TemplateCategory>([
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

const VALID_ASPECT_RATIOS = new Set<TemplateAspectRatio>(['16:9', '9:16', '1:1', '2.39:1']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeStringList(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, maxLen);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** 推断模板的默认输出语言（Flow / Flow Music 默认纯英文，其余默认中文） */
export function inferTemplateOutputLang(targetToolId?: ToolId): 'zh' | 'en' {
  return targetToolId === 'flow' || targetToolId === 'flowmusic' ? 'en' : 'zh';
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

/** 派发前预检或缺失输入框时，根据目标工具与当前 URL 判断是否明确停在非创作页面 */
export function classifyNonCreationPageHint(toolId: ToolId, url: string): string | null {
  const cleanUrl = url.trim();
  if (!cleanUrl) return null;
  if (cleanUrl.startsWith('https://accounts.google.com')) {
    return '目标工具当前停留在 Google 登录页，请先完成登录后再派发';
  }
  let parsed: URL;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || '/';

  if (
    toolId === 'notebooklm' &&
    (hostname === 'notebook.google.com' || hostname === 'notebooklm.google.com') &&
    (pathname === '/' || pathname === '')
  ) {
    return 'NotebookLM 当前在首页列表，请先打开或新建一个笔记本后再派发';
  }

  if (toolId === 'flow') {
    if (hostname === 'labs.google' && !pathname.includes('/tools/flow')) {
      return '当前 labs.google 页面不是 Flow 创作页，请先进入 Flow 项目后再派发';
    }
    if (
      (hostname === 'flow.google.com' || hostname === 'flow.google') &&
      !pathname.includes('/project/')
    ) {
      return 'Flow 当前停留在项目首页，请先点进一个项目（或点击「新建项目」）进入创作页后再派发';
    }
  }

  if (toolId === 'flowmusic') {
    if (hostname === 'labs.google' && !pathname.includes('/tools/music-fx')) {
      return '当前 labs.google 页面不是 Flow Music 创作页，请先进入音乐创作界面后再派发';
    }
    if (/^\/(?:about|pricing|faq|terms|privacy)\b/i.test(pathname)) {
      return 'Flow Music 当前页面不是创作界面，请先返回音乐创作页后再派发';
    }
  }

  return null;
}

/** 清洗模板简报的扩展细化参数 */
export function sanitizeTemplateBriefExtras(raw: unknown): TemplateBriefExtras {
  if (!isPlainRecord(raw)) return {};
  const next: TemplateBriefExtras = {};
  if (typeof raw.subject === 'string' && raw.subject.trim()) {
    next.subject = raw.subject.slice(0, 500);
  }
  if (typeof raw.scene === 'string' && raw.scene.trim()) {
    next.scene = raw.scene.slice(0, 500);
  }
  if (typeof raw.mood === 'string' && raw.mood.trim()) {
    next.mood = raw.mood.slice(0, 200);
  }
  if (typeof raw.avoid === 'string' && raw.avoid.trim()) {
    next.avoid = raw.avoid.slice(0, 400);
  }
  if (
    typeof raw.aspectRatio === 'string' &&
    VALID_ASPECT_RATIOS.has(raw.aspectRatio as TemplateAspectRatio)
  ) {
    next.aspectRatio = raw.aspectRatio as TemplateAspectRatio;
  }
  if (typeof raw.shotCount === 'number' && Number.isFinite(raw.shotCount) && raw.shotCount >= 2) {
    next.shotCount = Math.min(20, Math.round(raw.shotCount));
  }
  return next;
}

/** 清洗完整 TemplateBrief 对象（支持空主题作为草稿保存，但剔除完全空对象时可由调用方控制） */
export function sanitizeTemplateBrief(raw: unknown): TemplateBrief | null {
  if (!isPlainRecord(raw)) return null;
  const topic = typeof raw.topic === 'string' ? raw.topic.slice(0, 2000) : '';
  const style = typeof raw.style === 'string' && raw.style.trim() ? raw.style.slice(0, 200) : undefined;
  const extras = sanitizeTemplateBriefExtras(raw);
  return {
    topic,
    ...(style !== undefined ? { style } : {}),
    ...extras
  };
}

/** 清洗按项目保存的简报映射表 */
export function sanitizeBriefByProject(raw: unknown): Record<string, TemplateBrief> {
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, TemplateBrief> = {};
  let count = 0;
  for (const key of Object.getOwnPropertyNames(raw)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const cleanProject = key.trim().slice(0, 80);
    if (!cleanProject) continue;
    const brief = sanitizeTemplateBrief(raw[key]);
    if (!brief) continue;
    out[cleanProject] = brief;
    count += 1;
    if (count >= 100) break;
  }
  return out;
}

/** 清洗已保存的创作简报预设列表 */
export function sanitizeBriefPresets(raw: unknown): BriefPreset[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const out: BriefPreset[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item)) continue;
    if (typeof item.id !== 'string' || !item.id.trim()) continue;
    if (typeof item.name !== 'string' || !item.name.trim()) continue;
    const brief = sanitizeTemplateBrief(item.brief);
    if (!brief) continue;
    const cleanId = item.id.trim().slice(0, 80);
    if (seenIds.has(cleanId)) continue;
    seenIds.add(cleanId);
    out.push({
      id: cleanId,
      name: item.name.trim().slice(0, 60),
      brief,
      updatedAt:
        typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt)
          ? item.updatedAt
          : Date.now()
    });
    if (out.length >= 50) break;
  }
  return out;
}

/** 清洗按项目隐藏素材文件名映射表 */
export function sanitizeHiddenMediaByProject(raw: unknown): Record<string, string[]> {
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, string[]> = {};
  let count = 0;
  for (const key of Object.getOwnPropertyNames(raw)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const cleanProject = key.trim().slice(0, 80);
    if (!cleanProject) continue;
    const list = sanitizeStringList(raw[key], 500, 200);
    if (list.length === 0) continue;
    out[cleanProject] = list;
    count += 1;
    if (count >= 100) break;
  }
  return out;
}

function sanitizeTemplateList(raw: unknown): PromptTemplate[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is Record<string, unknown> => {
      if (!isPlainRecord(t)) return false;
      return (
        typeof t.id === 'string' &&
        t.id.trim().length > 0 &&
        typeof t.name === 'string' &&
        t.name.trim().length > 0 &&
        typeof t.content === 'string'
      );
    })
    .slice(0, 200)
    .map((t) => {
      const cleanMediaType =
        typeof t.mediaType === 'string' &&
        ALLOWED_TEMPLATE_MEDIA_TYPES.has(t.mediaType.trim() as TemplateMediaType)
          ? (t.mediaType.trim() as TemplateMediaType)
          : undefined;
      const cleanCategory =
        typeof t.category === 'string' &&
        ALLOWED_TEMPLATE_CATEGORIES.has(t.category.trim() as TemplateCategory)
          ? (t.category.trim() as TemplateCategory)
          : undefined;
      const cleanDesc =
        typeof t.description === 'string' && t.description.trim().length > 0
          ? t.description.trim()
          : undefined;
      const cleanTags = Array.isArray(t.tags)
        ? t.tags
            .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
            .map((tag) => tag.trim())
            .slice(0, 8)
        : undefined;
      const cleanOutputLang: 'zh' | 'en' | undefined =
        t.outputLang === 'zh' || t.outputLang === 'en' ? t.outputLang : undefined;
      return {
        id: String(t.id).trim(),
        name: String(t.name).trim(),
        content: String(t.content),
        ...(typeof t.targetToolId === 'string' && t.targetToolId.trim()
          ? { targetToolId: t.targetToolId.trim() as ToolId }
          : {}),
        ...(cleanMediaType ? { mediaType: cleanMediaType } : {}),
        ...(cleanCategory ? { category: cleanCategory } : {}),
        ...(cleanDesc ? { description: cleanDesc } : {}),
        ...(cleanTags && cleanTags.length > 0 ? { tags: cleanTags } : {}),
        ...(cleanOutputLang ? { outputLang: cleanOutputLang } : {})
      };
    });
}

/** 校验独立导出的模板包 JSON（支持数组或 { templates: [...] } 包装） */
export function sanitizeStandaloneTemplates(raw: unknown): PromptTemplate[] | null {
  const candidate = Array.isArray(raw)
    ? raw
    : isPlainRecord(raw) && Array.isArray(raw.templates)
    ? raw.templates
    : null;
  if (!candidate) return null;
  const valid = sanitizeTemplateList(candidate);
  return valid.length > 0 ? valid : null;
}

/** 将外部导入的模板按 id 合并到现有模板库（同 id 覆盖更新，新 id 追加在后） */
export function mergeImportedTemplates(
  existing: PromptTemplate[],
  imported: PromptTemplate[]
): { templates: PromptTemplate[]; added: number; updated: number } {
  const importedById = new Map<string, PromptTemplate>();
  for (const tpl of imported) {
    importedById.set(tpl.id, tpl);
  }
  const seen = new Set<string>();
  let updated = 0;
  let added = 0;
  const merged = existing.map((item) => {
    const incoming = importedById.get(item.id);
    if (incoming) {
      seen.add(item.id);
      updated += 1;
      return incoming;
    }
    return item;
  });
  for (const tpl of imported) {
    if (!seen.has(tpl.id)) {
      merged.push(tpl);
      added += 1;
    }
  }
  return { templates: merged, added, updated };
}

export interface SanitizedBackupUpdates {
  promptTemplates?: PromptTemplate[];
  pinnedTemplateIds?: string[];
  templateTopic?: string;
  templateStyle?: string;
  templateBriefExtras?: TemplateBriefExtras;
  briefByProject?: Record<string, TemplateBrief>;
  briefPresets?: BriefPreset[];
  hiddenMediaByProject?: Record<string, string[]>;
  customToolsState?: CustomToolsState;
  lowCreditThreshold?: number;
  autoOrganizeDownloads?: boolean;
  autoSubmitOnDispatch?: boolean;
  floatingDockEnabled?: boolean;
  remoteRulesUrl?: string;
}

/** 严格校验导入的工作台配置备份 JSON（兼容 v1 与 v2），丢弃畸形字段与非法 URL 协议 */
export function sanitizeImportedBackup(raw: unknown): SanitizedBackupUpdates | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const parsed = raw;
  const updates: SanitizedBackupUpdates = {};

  const rawTemplates = Array.isArray(parsed.templates)
    ? parsed.templates
    : Array.isArray(parsed.promptTemplates)
    ? parsed.promptTemplates
    : null;
  if (rawTemplates) {
    const valid = sanitizeTemplateList(rawTemplates);
    if (valid.length > 0) {
      updates.promptTemplates = valid;
    }
  }

  if (Array.isArray(parsed.pinnedTemplateIds)) {
    updates.pinnedTemplateIds = sanitizeStringList(parsed.pinnedTemplateIds, 200, 120);
  }
  if (typeof parsed.templateTopic === 'string') {
    updates.templateTopic = parsed.templateTopic.slice(0, 2000);
  }
  if (typeof parsed.templateStyle === 'string') {
    updates.templateStyle = parsed.templateStyle.slice(0, 200);
  }
  if (isPlainRecord(parsed.templateBriefExtras)) {
    updates.templateBriefExtras = sanitizeTemplateBriefExtras(parsed.templateBriefExtras);
  }
  if (isPlainRecord(parsed.briefByProject)) {
    updates.briefByProject = sanitizeBriefByProject(parsed.briefByProject);
  }
  if (Array.isArray(parsed.briefPresets)) {
    updates.briefPresets = sanitizeBriefPresets(parsed.briefPresets);
  }
  if (isPlainRecord(parsed.hiddenMediaByProject)) {
    updates.hiddenMediaByProject = sanitizeHiddenMediaByProject(parsed.hiddenMediaByProject);
  }

  if (isPlainRecord(parsed.customToolsState)) {
    const rawCs = parsed.customToolsState;
    const cleanCs: CustomToolsState = {};
    if (Array.isArray(rawCs.hiddenIds)) {
      cleanCs.hiddenIds = sanitizeStringList(rawCs.hiddenIds, 100, 64) as ToolId[];
    }
    if (Array.isArray(rawCs.order)) {
      cleanCs.order = sanitizeStringList(rawCs.order, 100, 64) as ToolId[];
    }
    if (Array.isArray(rawCs.customTools)) {
      cleanCs.customTools = rawCs.customTools
        .filter((tool): tool is ToolConfig => {
          if (!isPlainRecord(tool)) return false;
          if (
            typeof tool.id !== 'string' ||
            !tool.id.trim() ||
            typeof tool.name !== 'string' ||
            !tool.name.trim() ||
            typeof tool.defaultUrl !== 'string'
          ) {
            return false;
          }
          try {
            const u = new URL(tool.defaultUrl);
            return u.protocol === 'https:' || u.protocol === 'http:';
          } catch {
            return false;
          }
        })
        .slice(0, 50)
        .map((t) => ({
          ...t,
          id: t.id.trim() as ToolId,
          name: t.name.trim(),
          urlPrefixes: Array.isArray(t.urlPrefixes)
            ? t.urlPrefixes.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
            : [t.defaultUrl]
        }));
    }
    updates.customToolsState = cleanCs;
  }

  if (typeof parsed.lowCreditThreshold === 'number' && Number.isFinite(parsed.lowCreditThreshold)) {
    updates.lowCreditThreshold = Math.round(
      Math.min(1_000_000, Math.max(0, parsed.lowCreditThreshold))
    );
  }
  if (typeof parsed.autoOrganizeDownloads === 'boolean') {
    updates.autoOrganizeDownloads = parsed.autoOrganizeDownloads;
  }
  if (typeof parsed.autoSubmitOnDispatch === 'boolean') {
    updates.autoSubmitOnDispatch = parsed.autoSubmitOnDispatch;
  }
  if (typeof parsed.floatingDockEnabled === 'boolean') {
    updates.floatingDockEnabled = parsed.floatingDockEnabled;
  }
  const rawRemoteUrl =
    typeof parsed.remoteUrl === 'string'
      ? parsed.remoteUrl
      : typeof parsed.remoteRulesUrl === 'string'
      ? parsed.remoteRulesUrl
      : undefined;
  if (typeof rawRemoteUrl === 'string') {
    const trimmed = rawRemoteUrl.trim();
    if (trimmed === '' || trimmed.startsWith('https://')) {
      updates.remoteRulesUrl = trimmed;
    }
  }

  return updates;
}

/** 从指定项目的素材列表中移出条目（不删除磁盘文件，去重并保持顺序） */
export function hideProjectMedia(
  map: Record<string, string[]>,
  project: string,
  filename: string
): Record<string, string[]> {
  const cleanProject = project.trim();
  const cleanName = filename.trim();
  if (!cleanProject || !cleanName) return map;
  const prev = Array.isArray(map[cleanProject]) ? map[cleanProject] : [];
  if (prev.includes(cleanName)) return map;
  return {
    ...map,
    [cleanProject]: [...prev, cleanName]
  };
}

/** 恢复指定项目被移出列表的单个或全部素材 */
export function restoreProjectMedia(
  map: Record<string, string[]>,
  project: string,
  filename?: string
): Record<string, string[]> {
  const cleanProject = project.trim();
  if (!cleanProject || !(cleanProject in map)) return map;
  const prev = Array.isArray(map[cleanProject]) ? map[cleanProject] : [];
  if (filename === undefined) {
    const next = { ...map };
    delete next[cleanProject];
    return next;
  }
  const cleanName = filename.trim();
  if (!cleanName || !prev.includes(cleanName)) return map;
  const filtered = prev.filter((name) => name !== cleanName);
  const next = { ...map };
  if (filtered.length === 0) {
    delete next[cleanProject];
  } else {
    next[cleanProject] = filtered;
  }
  return next;
}

/** 按项目隐藏清单将媒体列表拆分为当前可见与已移出两部分（自动忽略磁盘上已不存在的历史条目） */
export function partitionVisibleProjectMedia(
  media: ProjectMediaEntry[],
  hiddenFilenames?: string[]
): { visible: ProjectMediaEntry[]; hidden: ProjectMediaEntry[] } {
  if (!Array.isArray(hiddenFilenames) || hiddenFilenames.length === 0) {
    return { visible: media, hidden: [] };
  }
  const hiddenSet = new Set(hiddenFilenames);
  const visible: ProjectMediaEntry[] = [];
  const hidden: ProjectMediaEntry[] = [];
  for (const entry of media) {
    if (hiddenSet.has(entry.filename)) {
      hidden.push(entry);
    } else {
      visible.push(entry);
    }
  }
  return { visible, hidden };
}
