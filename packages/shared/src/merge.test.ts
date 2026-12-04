import { describe, expect, it } from 'vitest';
import { DEFAULT_TOOLS } from './default-rules';
import { matchToolByUrl, mergeToolConfigs, validateRemoteRulesConfig } from './merge';
import { isSafeRegexPattern } from './regex-safety';

describe('DEFAULT_TOOLS', () => {
  it('uses updated Flow Music canonical domains', () => {
    const flowMusic = DEFAULT_TOOLS.find((t) => t.id === 'flowmusic');
    expect(flowMusic).toBeDefined();
    expect(flowMusic?.defaultUrl).toBe('https://www.flowmusic.app/');
    expect(flowMusic?.urlPrefixes).toContain('https://www.flowmusic.app');
    expect(flowMusic?.urlPrefixes).toContain('https://flowmusic.app');
  });
});

describe('matchToolByUrl', () => {
  it('matches canonical and redirected tool URLs', () => {
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://gemini.google.com/app')?.id).toBe('gemini');
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://notebook.google.com/')?.id).toBe('notebooklm');
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://flow.google.com/project/abc')?.id).toBe('flow');
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://www.flowmusic.app/')?.id).toBe('flowmusic');
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://flowmusic.app/?utm=1')?.id).toBe('flowmusic');
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://flow.google')?.id).toBe('flow');
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://flow.google?x=1')?.id).toBe('flow');
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://flow.google#hash')?.id).toBe('flow');
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://aistudio.google.com/generate-speech')?.id).toBe(
      'aistudio'
    );
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://colab.research.google.com/drive/123')?.id).toBe('colab');
  });

  it('rejects domain-boundary spoofing and unrelated URLs', () => {
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://flow.google.evil.com/')).toBeUndefined();
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://flowmusic.app.attacker.test/')).toBeUndefined();
    expect(matchToolByUrl(DEFAULT_TOOLS, 'https://accounts.google.com/signin')).toBeUndefined();
    expect(matchToolByUrl(DEFAULT_TOOLS, undefined)).toBeUndefined();
  });
});

describe('mergeToolConfigs', () => {
  it('keeps built-in quota rules safe and lets remote rules override exact selectors', () => {
    for (const tool of DEFAULT_TOOLS) {
      if (tool.quotaRule.regex) expect(isSafeRegexPattern(tool.quotaRule.regex)).toBe(true);
    }
    const merged = mergeToolConfigs({
      version: 'x',
      tools: { flowmusic: { quotaRule: { exactSelectors: ['.balance'] } } }
    } as never);
    expect(merged.find((t) => t.id === 'flowmusic')?.quotaRule.exactSelectors).toEqual([
      '.balance'
    ]);
    expect(
      validateRemoteRulesConfig({ tools: { flow: { quotaRule: { exactSelectors: [1] } } } }).ok
    ).toBe(false);
  });

  it('falls back safely when remoteRules is missing or malformed', () => {
    expect(mergeToolConfigs(undefined)).toEqual(DEFAULT_TOOLS);
    expect(mergeToolConfigs(null)).toEqual(DEFAULT_TOOLS);
    // @ts-expect-error testing runtime robustness against malformed JSON
    expect(mergeToolConfigs({ version: '1.0', tools: null })).toEqual(DEFAULT_TOOLS);
  });

  it('merges partial quotaRule overrides and appends new valid remote tools', () => {
    const merged = mergeToolConfigs({
      version: '3.1.0',
      tools: {
        flow: {
          quotaRule: {
            regex: '(\\d+)\\s*点',
            format: '可用 $1 点',
            fallbackText: '等待同步'
          }
        },
        whisk: {
          name: 'Whisk',
          urlPrefixes: ['https://labs.google/fx/tools/whisk'],
          defaultUrl: 'https://labs.google/fx/tools/whisk'
        }
      }
    });

    const flow = merged.find((t) => t.id === 'flow');
    expect(flow?.urlPrefixes).toContain('https://flow.google.com');
    expect(flow?.quotaRule.format).toBe('可用 $1 点');

    const whisk = merged.find((t) => t.id === 'whisk');
    expect(whisk?.name).toBe('Whisk');
    expect(whisk?.quotaRule.fallbackText).toBe('在线');
  });

  it('safely ignores corrupted urlPrefixes or non-string entries during merge and match', () => {
    const merged = mergeToolConfigs({
      version: '3.2.0',
      tools: {
        flow: {
          // @ts-expect-error simulating corrupt stored rules
          urlPrefixes: [123, null, 'javascript:alert(1)']
        },
        'custom-evil': {
          name: 'Evil',
          defaultUrl: 'javascript:alert(1)',
          urlPrefixes: ['https://example.com']
        }
      }
    });

    const flow = merged.find((t) => t.id === 'flow');
    expect(flow?.urlPrefixes).toContain('https://flow.google.com');
    expect(merged.find((t) => t.id === 'custom-evil')).toBeUndefined();
    expect(() => matchToolByUrl(merged, 'https://flow.google.com/')).not.toThrow();
    expect(matchToolByUrl(merged, 'https://flow.google.com/')?.id).toBe('flow');
  });
});

describe('validateRemoteRulesConfig', () => {
  it('rejects malformed rules, non-https prefixes, and invalid regex patterns', () => {
    expect(validateRemoteRulesConfig(null).ok).toBe(false);
    expect(validateRemoteRulesConfig({ version: '1.0', tools: [] }).ok).toBe(false);
    expect(
      validateRemoteRulesConfig({
        version: '1.0',
        tools: { flow: { urlPrefixes: [123, null] } }
      }).ok
    ).toBe(false);
    expect(
      validateRemoteRulesConfig({
        version: '1.0',
        tools: { flow: { urlPrefixes: ['javascript:alert(1)'] } }
      }).ok
    ).toBe(false);
    expect(
      validateRemoteRulesConfig({
        version: '1.0',
        tools: { flow: { urlPrefixes: ['http://flow.google.com'] } }
      }).ok
    ).toBe(false);
    expect(
      validateRemoteRulesConfig({
        version: '1.0',
        tools: { flow: { quotaRule: { regex: '[unclosed' } } }
      }).ok
    ).toBe(false);
    expect(
      validateRemoteRulesConfig({
        version: '1.0',
        tools: { 'custom-tool': { name: 'Custom' } }
      }).ok
    ).toBe(false);
  });

  it('accepts valid partial patches and new HTTPS tools', () => {
    const res = validateRemoteRulesConfig({
      version: '3.2.0',
      tools: {
        flow: {
          quotaRule: {
            regex: '(\\d+)\\s*Credits',
            format: '剩余 $1 Credits',
            fallbackText: '等待同步'
          }
        },
        whisk: {
          name: 'Whisk',
          defaultUrl: 'https://labs.google/fx/tools/whisk',
          urlPrefixes: ['https://labs.google/fx/tools/whisk']
        }
      }
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.version).toBe('3.2.0');
      expect(res.data.tools.whisk?.defaultUrl).toBe('https://labs.google/fx/tools/whisk');
    }
  });
});
