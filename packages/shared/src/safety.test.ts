import { describe, expect, it } from 'vitest';
import {
  MAX_BACKUP_FILE_BYTES,
  sanitizeImportedBackup,
  sanitizeStandaloneTemplates
} from './backup-sanitizer';
import { DEFAULT_TOOLS } from './default-tools';
import { mergeToolConfigs, sanitizeCustomTool, validateRemoteRulesConfig } from './merge';
import { isSafeRegexPattern, MAX_REGEX_PATTERN_LENGTH } from './regex-safety';
import { isTrustedBuiltinUrl } from './tool-safety';
import { applyCustomTools } from './tools-utils';
import type { RemoteRulesConfig, ToolConfig } from './types';

const customTool = {
  id: 'custom-1',
  name: 'Perplexity',
  defaultUrl: 'https://perplexity.ai/',
  urlPrefixes: ['https://perplexity.ai'],
  quotaRule: { fallbackText: '在线' }
};

describe('isSafeRegexPattern', () => {
  it('accepts every built-in quota rule and ordinary patterns', () => {
    for (const tool of DEFAULT_TOOLS) {
      if (tool.quotaRule.regex) expect(isSafeRegexPattern(tool.quotaRule.regex)).toBe(true);
    }
    for (const ok of [
      '(\\d[\\d,]*)\\s*(?:credits|积分)',
      'balance:\\s*(\\d+)',
      '[0-9]{1,6} left',
      '(?:remaining|剩余)\\D{0,10}(\\d+)'
    ]) {
      expect(isSafeRegexPattern(ok), ok).toBe(true);
    }
  });

  it('rejects patterns prone to catastrophic backtracking', () => {
    for (const bad of [
      '(a+)+$',
      '(a|a)*b',
      '(\\d+\\s?)*x',
      '((ab)*c)*',
      '(a)\\1+',
      '.*.*.*=',
      '\\d+\\d+\\d+$',
      '\\d+(?:\\d+)\\d+$',
      '(a{1,5}){30}'
    ]) {
      expect(isSafeRegexPattern(bad), bad).toBe(false);
    }
  });

  it('rejects empty, oversized and syntactically invalid patterns', () => {
    expect(isSafeRegexPattern('')).toBe(false);
    expect(isSafeRegexPattern('a'.repeat(MAX_REGEX_PATTERN_LENGTH + 1))).toBe(false);
    expect(isSafeRegexPattern('(unclosed')).toBe(false);
  });
});

describe('built-in tool host trust', () => {
  it('only trusts plain https URLs on known hosts', () => {
    expect(isTrustedBuiltinUrl('https://gemini.google.com/app')).toBe(true);
    for (const bad of [
      'http://gemini.google.com/',
      'https://gemini.google.com.evil.example/',
      'https://user:pw@gemini.google.com/',
      'https://gemini.google.com:8443/',
      'https://evil.example/',
      'not a url'
    ]) {
      expect(isTrustedBuiltinUrl(bad), bad).toBe(false);
    }
  });

  it('refuses remote rules that repoint a built-in tool elsewhere', () => {
    const rules = {
      tools: {
        gemini: {
          defaultUrl: 'https://evil.example/',
          urlPrefixes: ['https://evil.example']
        }
      }
    };
    expect(validateRemoteRulesConfig(rules).ok).toBe(false);

    // 已缓存在本地的旧规则同样要在合并时过滤
    const merged = mergeToolConfigs(rules as unknown as RemoteRulesConfig);
    const gemini = merged.find((t) => t.id === 'gemini');
    const base = DEFAULT_TOOLS.find((t) => t.id === 'gemini');
    expect(gemini?.defaultUrl).toBe(base?.defaultUrl);
    expect(gemini?.urlPrefixes).toEqual(base?.urlPrefixes);
  });
});

describe('custom tool sanitising', () => {
  it('keeps only whitelisted fields and drops unsafe quota regexes', () => {
    const clean = sanitizeCustomTool({
      ...customTool,
      enabled: false,
      evil: 'x',
      quotaRule: { fallbackText: '在线', regex: '(a+)+$' }
    });
    expect(clean).toMatchObject({ id: 'custom-1', isCustom: true });
    expect(clean).not.toHaveProperty('evil');
    expect(clean?.quotaRule.regex).toBeUndefined();
  });

  it.each([
    ['built-in id', { id: 'gemini' }],
    ['prototype key', { id: 'constructor' }],
    ['fallback id', { id: 'fallback' }],
    ['non-https url', { defaultUrl: 'javascript:alert(1)' }],
    ['empty name', { name: '  ' }]
  ])('rejects a tool with %s', (_label, patch) => {
    expect(sanitizeCustomTool({ ...customTool, ...patch })).toBeNull();
  });

  it('never lets a stored custom tool shadow a built-in one', () => {
    const hostile = {
      ...customTool,
      id: 'gemini',
      defaultUrl: 'https://evil.example/'
    } as unknown as ToolConfig;
    const tools = applyCustomTools(DEFAULT_TOOLS, { customTools: [hostile] });
    const geminis = tools.filter((t) => t.id === 'gemini');
    expect(geminis).toHaveLength(1);
    expect(geminis[0].defaultUrl).not.toBe('https://evil.example/');
  });
});

describe('import limits', () => {
  it('caps custom tools, removes duplicates and validates the rules URL', () => {
    const updates = sanitizeImportedBackup({
      customToolsState: {
        customTools: [
          customTool,
          customTool,
          ...Array.from({ length: 80 }, (_, i) => ({ ...customTool, id: `custom-x${i}` }))
        ]
      },
      remoteUrl: 'http://insecure.example/rules.json'
    });
    expect(updates?.customToolsState?.customTools).toHaveLength(50);
    expect(
      updates?.customToolsState?.customTools?.filter((t) => t.id === 'custom-1')
    ).toHaveLength(1);
    expect(updates?.remoteRulesUrl).toBeUndefined();
  });

  it('truncates oversized template fields', () => {
    const [tpl] =
      sanitizeStandaloneTemplates([
        {
          id: 'i'.repeat(500),
          name: 'n'.repeat(500),
          content: 'c'.repeat(50_000),
          description: 'd'.repeat(5_000),
          category: 'video',
          targetToolId: 't'.repeat(500)
        }
      ]) ?? [];
    expect(tpl.content).toHaveLength(20_000);
    expect(tpl.id).toHaveLength(120);
    expect(tpl.name).toHaveLength(120);
    expect(tpl.description?.length).toBeLessThanOrEqual(1000);
    expect(MAX_BACKUP_FILE_BYTES).toBeLessThan(10 * 1024 * 1024);
  });
});
