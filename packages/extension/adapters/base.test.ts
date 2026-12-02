// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { BaseToolAdapter, extractVisibleText } from './base';
import { DEFAULT_TOOLS, ToolConfig } from '@workspace/shared';

const flowTool: ToolConfig = {
  id: 'flow',
  name: 'Flow (视频)',
  urlPrefixes: ['https://flow.google.com'],
  defaultUrl: 'https://flow.google.com/',
  quotaRule: {
    selectors: ['[data-testid="credits-balance"]', 'header button'],
    regex:
      '(?:(?:(?:AI\\s*)?credits?|积分|余额)\\s*[:：]?\\s*(\\d[\\d,]*)|(\\d[\\d,]*)\\s*(?:AI\\s*)?(?:credits?|积分))',
    format: '剩余: $1 积分',
    fallbackText: '等待同步积分'
  }
};

describe('BaseToolAdapter', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });
  it('detects whether a tool has active quota scraping rules', () => {
    const active = new BaseToolAdapter(flowTool);
    const passive = new BaseToolAdapter({
      id: 'gemini',
      name: 'Gemini',
      urlPrefixes: ['https://gemini.google.com'],
      defaultUrl: 'https://gemini.google.com/app',
      quotaRule: { fallbackText: 'Pro 订阅在线' }
    });
    expect(active.hasActiveQuotaRule()).toBe(true);
    expect(passive.hasActiveQuotaRule()).toBe(false);
  });

  it('extracts quota from priority selector and ignores script/style tags', () => {
    document.body.innerHTML = `
      <header>
        <div data-testid="credits-balance">
          <style>.hidden { color: red; }</style>
          <script>window.__fake = "99999 credits";</script>
          <span>1,250</span><span>AI credits</span>
        </div>
      </header>
      <main><p>聊天内容提到了 9999 credits</p></main>
    `;

    const adapter = new BaseToolAdapter(flowTool);
    expect(extractVisibleText(document.querySelector('[data-testid="credits-balance"]')!)).toBe(
      '1,250 AI credits'
    );
    const result = adapter.scrapeQuota(document);
    expect(result.status).toBe('ok');
    expect(result.text).toBe('剩余: 1,250 积分');
    expect(result.numericValue).toBe(1250);
  });

  it('does NOT falsely match chat body text when header/nav has no quota', () => {
    document.body.innerHTML = `
      <header><button>升级套餐</button></header>
      <main><p>用户在对话里写了 8,888 credits</p></main>
    `;

    const adapter = new BaseToolAdapter(flowTool);
    const result = adapter.scrapeQuota(document);
    expect(result.status).toBe('unknown');
    expect(result.text).toBe('等待同步积分');
    expect(result.numericValue).toBeUndefined();
  });

  it('matches quota inside fallback header container when selectors miss', () => {
    document.body.innerHTML = `
      <header><span>当前余额 450 credits</span></header>
      <main><p>正文</p></main>
    `;

    const adapter = new BaseToolAdapter(flowTool);
    const result = adapter.scrapeQuota(document);
    expect(result.status).toBe('ok');
    expect(result.text).toBe('剩余: 450 积分');
    expect(result.numericValue).toBe(450);
  });

  it('handles invalid remote regex without throwing', () => {
    document.body.innerHTML = `<header><span>100 credits</span></header>`;
    const broken = new BaseToolAdapter({
      ...flowTool,
      quotaRule: {
        ...flowTool.quotaRule,
        regex: '([unclosed'
      }
    });
    const result = broken.scrapeQuota(document);
    expect(result.status).toBe('error');
    expect(result.text).toBe('等待同步积分');
  });

  it('extracts credits inside open Shadow DOM elements', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const badge = document.createElement('div');
    badge.setAttribute('data-testid', 'credits-balance');
    badge.textContent = '950 AI credits';
    shadow.appendChild(badge);

    const adapter = new BaseToolAdapter(flowTool);
    const result = adapter.scrapeQuota(document);
    expect(result.status).toBe('ok');
    expect(result.text).toBe('剩余: 950 积分');
    expect(result.numericValue).toBe(950);
  });

  it('extracts credits from aria-label when inner text only shows number', () => {
    document.body.innerHTML = `
      <header>
        <button aria-label="1,200 AI credits"><span>1,200</span></button>
      </header>
    `;

    const defaultFlow = DEFAULT_TOOLS.find((t) => t.id === 'flow')!;
    const adapter = new BaseToolAdapter(defaultFlow);
    const result = adapter.scrapeQuota(document);
    expect(result.status).toBe('ok');
    expect(result.text).toBe('剩余: 1,200 积分');
    expect(result.numericValue).toBe(1200);
  });

  it('supports prefix quota formats like "AI credits: 650" and "积分: 320"', () => {
    const defaultFlow = DEFAULT_TOOLS.find((t) => t.id === 'flow')!;
    const adapter = new BaseToolAdapter(defaultFlow);

    document.body.innerHTML = `<header><span>AI credits: 650</span></header>`;
    let result = adapter.scrapeQuota(document);
    expect(result.status).toBe('ok');
    expect(result.text).toBe('剩余: 650 积分');
    expect(result.numericValue).toBe(650);

    document.body.innerHTML = `<header><button>积分: 320</button></header>`;
    result = adapter.scrapeQuota(document);
    expect(result.status).toBe('ok');
    expect(result.text).toBe('剩余: 320 积分');
    expect(result.numericValue).toBe(320);
  });
});
