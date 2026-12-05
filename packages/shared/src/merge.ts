import { DEFAULT_TOOLS } from './default-tools';
import { isSafeRegexPattern } from './regex-safety';
import { BUILTIN_TOOL_IDS, isTrustedBuiltinUrl } from './tool-safety';
import { QuotaRule, RemoteRulesConfig, ToolConfig, ToolId } from './types';

const FORBIDDEN_RULE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type RemoteRulesValidationResult =
  | { ok: true; data: RemoteRulesConfig }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidNonEmptyString(value: unknown, maxLen: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLen;
}

export function isValidHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('https://')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function validateStringArrayField(
  value: unknown,
  fieldLabel: string,
  maxItemLen: number
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) {
    return { ok: false, error: `${fieldLabel} 必须是字符串数组` };
  }
  const out: string[] = [];
  for (const item of value) {
    if (!isValidNonEmptyString(item, maxItemLen)) {
      return { ok: false, error: `${fieldLabel} 包含空值、非字符串或超长项` };
    }
    out.push(item.trim());
  }
  return { ok: true, value: out };
}

function sanitizeStringArray(value: unknown, maxItemLen: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .filter((item): item is string => isValidNonEmptyString(item, maxItemLen))
    .map((item) => item.trim());
  return items;
}

function sanitizeQuotaRulePatch(rawRule: unknown): Partial<QuotaRule> {
  if (!isPlainObject(rawRule)) return {};
  const clean: Partial<QuotaRule> = {};
  const selectors = sanitizeStringArray(rawRule.selectors, 512);
  if (selectors) clean.selectors = selectors;
  const exact = sanitizeStringArray(rawRule.exactSelectors, 512);
  if (exact) clean.exactSelectors = exact;
  const fallbacks = sanitizeStringArray(rawRule.fallbackContainerSelectors, 512);
  if (fallbacks) clean.fallbackContainerSelectors = fallbacks;
  if (isValidNonEmptyString(rawRule.regex, 256) && isSafeRegexPattern(rawRule.regex)) {
    clean.regex = rawRule.regex;
  }
  if (typeof rawRule.format === 'string' && rawRule.format.trim().length <= 128) {
    clean.format = rawRule.format;
  }
  if (isValidNonEmptyString(rawRule.fallbackText, 128)) {
    clean.fallbackText = rawRule.fallbackText.trim();
  }
  return clean;
}

export function validateRemoteRulesConfig(raw: unknown): RemoteRulesValidationResult {
  if (!isPlainObject(raw)) {
    return { ok: false, error: '远程规则格式无效（根节点必须是对象）' };
  }

  let version = '未知';
  if (raw.version !== undefined) {
    if (!isValidNonEmptyString(raw.version, 64)) {
      return { ok: false, error: '远程规则格式无效（version 必须为 1-64 字符的非空字符串）' };
    }
    version = raw.version.trim();
  }

  if (!isPlainObject(raw.tools)) {
    return { ok: false, error: '远程规则格式无效（缺少 tools 对象）' };
  }

  const builtInIds = new Set<string>(DEFAULT_TOOLS.map((t) => t.id));
  const sanitizedTools: Record<string, Partial<ToolConfig>> = {};
  const rawToolsMap = raw.tools as Record<string, unknown>;

  for (const id of Object.getOwnPropertyNames(rawToolsMap)) {
    if (FORBIDDEN_RULE_KEYS.has(id) || id.length === 0 || id.length > 64) {
      return { ok: false, error: `远程规则包含非法工具 ID：${id}` };
    }

    const patch = rawToolsMap[id];
    if (!isPlainObject(patch)) {
      return { ok: false, error: `工具 ${id} 的配置必须是对象` };
    }

    const isBuiltIn = builtInIds.has(id);
    const cleanPatch: Partial<ToolConfig> = {};

    if (patch.name !== undefined) {
      if (!isValidNonEmptyString(patch.name, 64)) {
        return { ok: false, error: `工具 ${id} 的 name 无效` };
      }
      cleanPatch.name = patch.name.trim();
    } else if (!isBuiltIn) {
      return { ok: false, error: `新增工具 ${id} 缺少 name` };
    }

    if (patch.defaultUrl !== undefined) {
      if (!isValidHttpsUrl(patch.defaultUrl)) {
        return { ok: false, error: `工具 ${id} 的 defaultUrl 必须是合法的 https:// 地址` };
      }
      if (isBuiltIn && !isTrustedBuiltinUrl(patch.defaultUrl)) {
        return { ok: false, error: `内置工具 ${id} 的 defaultUrl 只能指向受信任的官方域名` };
      }
      cleanPatch.defaultUrl = patch.defaultUrl.trim();
    } else if (!isBuiltIn) {
      return { ok: false, error: `新增工具 ${id} 缺少合法的 https:// defaultUrl` };
    }

    if (patch.urlPrefixes !== undefined) {
      if (!Array.isArray(patch.urlPrefixes) || patch.urlPrefixes.length === 0) {
        return { ok: false, error: `工具 ${id} 的 urlPrefixes 必须是非空数组` };
      }
      const cleanPrefixes: string[] = [];
      for (const prefix of patch.urlPrefixes) {
        if (!isValidHttpsUrl(prefix)) {
          return {
            ok: false,
            error: `工具 ${id} 的 urlPrefixes 包含非 https:// 或无效地址`
          };
        }
        if (isBuiltIn && !isTrustedBuiltinUrl(prefix)) {
          return { ok: false, error: `内置工具 ${id} 的 urlPrefixes 只能指向受信任的官方域名` };
        }
        cleanPrefixes.push(prefix.trim());
      }
      cleanPatch.urlPrefixes = cleanPrefixes;
    } else if (!isBuiltIn) {
      return { ok: false, error: `新增工具 ${id} 缺少 urlPrefixes` };
    }

    if (patch.promptInputSelector !== undefined) {
      if (!isValidNonEmptyString(patch.promptInputSelector, 512)) {
        return { ok: false, error: `工具 ${id} 的 promptInputSelector 无效` };
      }
      cleanPatch.promptInputSelector = patch.promptInputSelector.trim();
    }

    if (patch.responseSelectors !== undefined) {
      const checked = validateStringArrayField(
        patch.responseSelectors,
        `工具 ${id} 的 responseSelectors`,
        512
      );
      if (!checked.ok) return checked;
      cleanPatch.responseSelectors = checked.value;
    }

    if (patch.supportsPromptDispatch !== undefined) {
      if (typeof patch.supportsPromptDispatch !== 'boolean') {
        return { ok: false, error: `工具 ${id} 的 supportsPromptDispatch 必须是布尔值` };
      }
      cleanPatch.supportsPromptDispatch = patch.supportsPromptDispatch;
    }

    if (patch.enabled !== undefined) {
      if (typeof patch.enabled !== 'boolean') {
        return { ok: false, error: `工具 ${id} 的 enabled 必须是布尔值` };
      }
      cleanPatch.enabled = patch.enabled;
    }

    if (patch.quotaRule !== undefined) {
      if (!isPlainObject(patch.quotaRule)) {
        return { ok: false, error: `工具 ${id} 的 quotaRule 必须是对象` };
      }
      const cleanRule: Partial<QuotaRule> = {};
      if (patch.quotaRule.selectors !== undefined) {
        const checked = validateStringArrayField(
          patch.quotaRule.selectors,
          `工具 ${id} 的 quotaRule.selectors`,
          512
        );
        if (!checked.ok) return checked;
        cleanRule.selectors = checked.value;
      }
      if (patch.quotaRule.exactSelectors !== undefined) {
        const checked = validateStringArrayField(
          patch.quotaRule.exactSelectors,
          `工具 ${id} 的 quotaRule.exactSelectors`,
          512
        );
        if (!checked.ok) return checked;
        cleanRule.exactSelectors = checked.value;
      }
      if (patch.quotaRule.fallbackContainerSelectors !== undefined) {
        const checked = validateStringArrayField(
          patch.quotaRule.fallbackContainerSelectors,
          `工具 ${id} 的 quotaRule.fallbackContainerSelectors`,
          512
        );
        if (!checked.ok) return checked;
        cleanRule.fallbackContainerSelectors = checked.value;
      }
      if (patch.quotaRule.regex !== undefined) {
        if (
          !isValidNonEmptyString(patch.quotaRule.regex, 256) ||
          !isSafeRegexPattern(patch.quotaRule.regex)
        ) {
          return {
            ok: false,
            error: `工具 ${id} 的 quotaRule.regex 正则表达式无效或存在回溯风险（避免嵌套量词与反向引用）`
          };
        }
        cleanRule.regex = patch.quotaRule.regex;
      }
      if (patch.quotaRule.costRegex !== undefined) {
        if (
          !isValidNonEmptyString(patch.quotaRule.costRegex, 256) ||
          !isSafeRegexPattern(patch.quotaRule.costRegex)
        ) {
          return {
            ok: false,
            error: `工具 ${id} 的 quotaRule.costRegex 正则表达式无效或存在回溯风险（避免嵌套量词与反向引用）`
          };
        }
        cleanRule.costRegex = patch.quotaRule.costRegex;
      }
      if (patch.quotaRule.format !== undefined) {
        if (typeof patch.quotaRule.format !== 'string' || patch.quotaRule.format.length > 128) {
          return { ok: false, error: `工具 ${id} 的 quotaRule.format 无效` };
        }
        cleanRule.format = patch.quotaRule.format;
      }
      if (patch.quotaRule.fallbackText !== undefined) {
        if (!isValidNonEmptyString(patch.quotaRule.fallbackText, 128)) {
          return { ok: false, error: `工具 ${id} 的 quotaRule.fallbackText 无效` };
        }
        cleanRule.fallbackText = patch.quotaRule.fallbackText.trim();
      }
      cleanPatch.quotaRule = cleanRule as QuotaRule;
    }

    sanitizedTools[id] = cleanPatch;
  }

  return {
    ok: true,
    data: {
      version,
      tools: sanitizedTools as RemoteRulesConfig['tools']
    }
  };
}

export function mergeToolConfigs(remoteRules?: RemoteRulesConfig | null): ToolConfig[] {
  if (!remoteRules || !isPlainObject(remoteRules.tools)) {
    return DEFAULT_TOOLS;
  }

  const rawTools = remoteRules.tools as Record<string, unknown>;

  const merged: ToolConfig[] = DEFAULT_TOOLS.map((base) => {
    const patch = Object.prototype.hasOwnProperty.call(rawTools, base.id)
      ? rawTools[base.id]
      : undefined;
    if (!isPlainObject(patch)) return base;

    const validPrefixes = Array.isArray(patch.urlPrefixes)
      ? patch.urlPrefixes
          .filter(isValidHttpsUrl)
          .map((p) => p.trim())
          .filter(isTrustedBuiltinUrl)
      : [];
    const validResponseSelectors = sanitizeStringArray(patch.responseSelectors, 512);

    return {
      ...base,
      name: isValidNonEmptyString(patch.name, 64) ? patch.name.trim() : base.name,
      defaultUrl:
        isValidHttpsUrl(patch.defaultUrl) && isTrustedBuiltinUrl(patch.defaultUrl)
          ? patch.defaultUrl.trim()
          : base.defaultUrl,
      urlPrefixes: validPrefixes.length > 0 ? validPrefixes : base.urlPrefixes,
      promptInputSelector: isValidNonEmptyString(patch.promptInputSelector, 512)
        ? patch.promptInputSelector.trim()
        : base.promptInputSelector,
      responseSelectors: validResponseSelectors ?? base.responseSelectors,
      supportsPromptDispatch:
        typeof patch.supportsPromptDispatch === 'boolean'
          ? patch.supportsPromptDispatch
          : base.supportsPromptDispatch,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : base.enabled,
      quotaRule: {
        ...base.quotaRule,
        ...sanitizeQuotaRulePatch(patch.quotaRule)
      }
    };
  });

  // 支持远程配置动态追加新工具
  const existingIds = new Set<string>(merged.map((t) => t.id));
  for (const id of Object.getOwnPropertyNames(rawTools)) {
    if (FORBIDDEN_RULE_KEYS.has(id) || id.length === 0 || id.length > 64 || existingIds.has(id)) {
      continue;
    }
    const patch = rawTools[id];
    if (!isPlainObject(patch)) continue;
    const validPrefixes = Array.isArray(patch.urlPrefixes)
      ? patch.urlPrefixes.filter(isValidHttpsUrl).map((p) => p.trim())
      : [];
    if (
      !isValidNonEmptyString(patch.name, 64) ||
      !isValidHttpsUrl(patch.defaultUrl) ||
      validPrefixes.length === 0
    ) {
      continue;
    }
    merged.push({
      id: id as ToolId,
      name: patch.name.trim(),
      urlPrefixes: validPrefixes,
      defaultUrl: patch.defaultUrl.trim(),
      promptInputSelector: isValidNonEmptyString(patch.promptInputSelector, 512)
        ? patch.promptInputSelector.trim()
        : undefined,
      responseSelectors: sanitizeStringArray(patch.responseSelectors, 512),
      supportsPromptDispatch:
        typeof patch.supportsPromptDispatch === 'boolean' ? patch.supportsPromptDispatch : undefined,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : undefined,
      quotaRule: {
        fallbackText: '在线',
        ...sanitizeQuotaRulePatch(patch.quotaRule)
      }
    });
  }

  return merged;
}

const CUSTOM_TOOL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_TOOL_URL_LENGTH = 2048;

function isBoundedHttpsUrl(raw: unknown): raw is string {
  return isValidHttpsUrl(raw) && raw.trim().length <= MAX_TOOL_URL_LENGTH;
}

/**
 * 清洗导入备份中的自定义工具：只保留白名单字段，
 * 禁止顶替内置工具 ID，所有地址必须为 https。
 */
export function sanitizeCustomTool(raw: unknown): ToolConfig | null {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (
    !CUSTOM_TOOL_ID_PATTERN.test(id) ||
    FORBIDDEN_RULE_KEYS.has(id) ||
    BUILTIN_TOOL_IDS.has(id) ||
    id === 'fallback'
  ) {
    return null;
  }
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 64) : '';
  if (!name || !isBoundedHttpsUrl(raw.defaultUrl)) return null;
  const defaultUrl = raw.defaultUrl.trim();
  const prefixes = Array.isArray(raw.urlPrefixes)
    ? raw.urlPrefixes
        .filter(isBoundedHttpsUrl)
        .map((p) => p.trim())
        .slice(0, 10)
    : [];
  const responseSelectors = sanitizeStringArray(raw.responseSelectors, 512)?.slice(0, 20);

  return {
    id: id as ToolId,
    name,
    defaultUrl,
    urlPrefixes: prefixes.length > 0 ? prefixes : [new URL(defaultUrl).origin],
    ...(isValidNonEmptyString(raw.promptInputSelector, 512)
      ? { promptInputSelector: raw.promptInputSelector.trim() }
      : {}),
    ...(responseSelectors?.length ? { responseSelectors } : {}),
    ...(typeof raw.supportsPromptDispatch === 'boolean'
      ? { supportsPromptDispatch: raw.supportsPromptDispatch }
      : {}),
    isCustom: true,
    quotaRule: { fallbackText: '自定义在线', ...sanitizeQuotaRulePatch(raw.quotaRule) }
  };
}

export function matchToolByUrl(tools: ToolConfig[], url?: string): ToolConfig | undefined {
  if (typeof url !== 'string' || !url) return undefined;
  return tools.find((tool) => {
    if (!Array.isArray(tool.urlPrefixes)) return false;
    return tool.urlPrefixes.some((prefix) => {
      if (typeof prefix !== 'string') return false;
      const norm = prefix.replace(/\/+$/, '');
      if (!norm) return false;
      return (
        url === norm ||
        url.startsWith(`${norm}/`) ||
        url.startsWith(`${norm}?`) ||
        url.startsWith(`${norm}#`)
      );
    });
  });
}
