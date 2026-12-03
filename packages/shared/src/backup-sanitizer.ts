import { ALLOWED_TEMPLATE_CATEGORIES, ALLOWED_TEMPLATE_MEDIA_TYPES } from './template-engine';
import {
  BriefPreset,
  ComposeAspectRatio,
  ComposeExportPreset,
  ComposeTransition,
  CustomToolsState,
  DirectPromptLang,
  PromptTemplate,
  TemplateAspectRatio,
  TemplateBrief,
  TemplateBriefExtras,
  TemplateCategory,
  TemplateMediaType,
  ThemeMode,
  ToolConfig,
  ToolId
} from './types';

const VALID_ASPECT_RATIOS = new Set<TemplateAspectRatio>(['16:9', '9:16', '1:1', '2.39:1']);
const VALID_COMPOSE_ASPECT_RATIOS = new Set<ComposeAspectRatio>(['original', '16:9', '9:16', '1:1']);
const VALID_COMPOSE_TRANSITIONS = new Set<ComposeTransition>([
  'fade',
  'fadeblack',
  'dissolve',
  'smoothleft',
  'zoomin',
  'slideleft',
  'wipeleft',
  'none'
]);
const VALID_THEME_MODES = new Set<ThemeMode>(['system', 'dark', 'light']);
const VALID_DIRECT_LANGS = new Set<DirectPromptLang>(['zh', 'en']);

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
      const cleanEnContent =
        typeof t.enContent === 'string' && t.enContent.trim().length > 0 ? t.enContent : undefined;
      const cleanOutputLang: 'zh' | 'en' | undefined =
        t.outputLang === 'zh' || t.outputLang === 'en' ? t.outputLang : undefined;
      return {
        id: String(t.id).trim(),
        name: String(t.name).trim(),
        content: String(t.content),
        ...(cleanEnContent ? { enContent: cleanEnContent } : {}),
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

/** 清洗自定义合成导出预设列表（用于 storage、界面与配置备份复用） */
export function sanitizeComposeExportPresets(raw: unknown): ComposeExportPreset[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const out: ComposeExportPreset[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item)) continue;
    if (typeof item.id !== 'string' || !item.id.trim()) continue;
    if (typeof item.name !== 'string' || !item.name.trim()) continue;
    const id = item.id.trim().slice(0, 60);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const aspectRatio = VALID_COMPOSE_ASPECT_RATIOS.has(item.aspectRatio as ComposeAspectRatio)
      ? (item.aspectRatio as ComposeAspectRatio)
      : 'original';
    const transition = VALID_COMPOSE_TRANSITIONS.has(item.transition as ComposeTransition)
      ? (item.transition as ComposeTransition)
      : 'fade';
    const crossfadeSec =
      typeof item.crossfadeSec === 'number' && Number.isFinite(item.crossfadeSec)
        ? Math.min(2, Math.max(0, item.crossfadeSec))
        : 0.6;
    const bgmVolumePct =
      typeof item.bgmVolumePct === 'number' && Number.isFinite(item.bgmVolumePct)
        ? Math.min(100, Math.max(10, Math.round(item.bgmVolumePct)))
        : 45;

    out.push({
      id,
      name: item.name.trim().slice(0, 30),
      aspectRatio,
      transition,
      crossfadeSec,
      bgmVolumePct,
      isCustom: true
    });
    if (out.length >= 12) break;
  }
  return out;
}

export interface SanitizedBackupUpdates {
  promptTemplates?: PromptTemplate[];
  pinnedTemplateIds?: string[];
  templateTopic?: string;
  templateStyle?: string;
  templateBriefExtras?: TemplateBriefExtras;
  briefByProject?: Record<string, TemplateBrief>;
  briefPresets?: BriefPreset[];
  composeExportPresets?: ComposeExportPreset[];
  hiddenMediaByProject?: Record<string, string[]>;
  customToolsState?: CustomToolsState;
  lowCreditThreshold?: number;
  autoOrganizeDownloads?: boolean;
  autoSubmitOnDispatch?: boolean;
  floatingDockEnabled?: boolean;
  themeMode?: ThemeMode;
  directPromptLang?: DirectPromptLang;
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
  if (Array.isArray(parsed.composeExportPresets)) {
    updates.composeExportPresets = sanitizeComposeExportPresets(parsed.composeExportPresets);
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
            return u.protocol === 'https:';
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
  if (typeof parsed.themeMode === 'string' && VALID_THEME_MODES.has(parsed.themeMode as ThemeMode)) {
    updates.themeMode = parsed.themeMode as ThemeMode;
  }
  if (
    typeof parsed.directPromptLang === 'string' &&
    VALID_DIRECT_LANGS.has(parsed.directPromptLang as DirectPromptLang)
  ) {
    updates.directPromptLang = parsed.directPromptLang as DirectPromptLang;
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
