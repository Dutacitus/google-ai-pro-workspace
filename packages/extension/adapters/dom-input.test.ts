// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectPageAlert,
  diagnoseMissingPromptInput,
  fillPromptInput,
  findBestPromptInput,
  findSubmitButton,
  GENERIC_INPUT_SELECTOR,
  inspectPageCompatibility,
  inspectPageHealth,
  querySelectorAllDeep,
  submitPromptInput
} from './dom-input';

describe('dom-input helpers', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('skips hidden, disabled, and aria-hidden textareas to pick visible composer', () => {
    document.body.innerHTML = `
      <textarea id="hidden-ta" style="display: none;"></textarea>
      <textarea id="disabled-ta" disabled></textarea>
      <div aria-hidden="true"><textarea id="aria-hidden-ta"></textarea></div>
      <textarea id="real-ta" placeholder="Describe your scene"></textarea>
    `;

    const found = findBestPromptInput('textarea');
    expect(found?.id).toBe('real-ta');
  });

  it('deprioritizes search inputs and favors prompt-labeled composers', () => {
    document.body.innerHTML = `
      <input id="top-search" type="search" role="searchbox" aria-label="Search projects" />
      <textarea id="prompt-box" placeholder="Enter your video prompt"></textarea>
    `;

    const found = findBestPromptInput('input, textarea');
    expect(found?.id).toBe('prompt-box');
  });

  it('discovers editable inputs inside open Shadow Roots', () => {
    const host = document.createElement('div');
    host.id = 'shadow-host';
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const shadowTextarea = document.createElement('textarea');
    shadowTextarea.id = 'shadow-prompt';
    shadowTextarea.setAttribute('aria-label', 'Prompt input');
    shadow.appendChild(shadowTextarea);

    const deepMatches = querySelectorAllDeep('textarea');
    expect(deepMatches.map((e) => e.id)).toContain('shadow-prompt');

    const best = findBestPromptInput('textarea');
    expect(best?.id).toBe('shadow-prompt');
  });

  it('fills native textarea and contenteditable editors and dispatches input/change events', () => {
    const ta = document.createElement('textarea');
    document.body.appendChild(ta);

    const taInputSpy = vi.fn();
    const taChangeSpy = vi.fn();
    ta.addEventListener('input', taInputSpy);
    ta.addEventListener('change', taChangeSpy);

    expect(fillPromptInput(ta, 'Cinematic drone shot')).toBe(true);
    expect(ta.value).toBe('Cinematic drone shot');
    expect(taInputSpy).toHaveBeenCalledTimes(1);
    expect(taChangeSpy).toHaveBeenCalledTimes(1);

    const rich = document.createElement('div');
    rich.setAttribute('contenteditable', 'true');
    document.body.appendChild(rich);

    const richInputSpy = vi.fn();
    rich.addEventListener('input', richInputSpy);

    expect(fillPromptInput(rich, 'Atmospheric synth score')).toBe(true);
    expect(rich.textContent).toBe('Atmospheric synth score');
    expect(richInputSpy).toHaveBeenCalled();
  });

  it('findSubmitButton ignores disabled/hidden buttons and prefers nearby composer button', () => {
    document.body.innerHTML = `
      <header><button id="hdr-submit" type="submit">Header Submit</button></header>
      <div id="composer-wrap">
        <textarea id="prompt-ta"></textarea>
        <button id="hidden-send" aria-label="Send" style="display: none;"></button>
        <button id="disabled-send" aria-label="Send" disabled></button>
        <button id="real-send" aria-label="Generate video"></button>
      </div>
    `;

    const ta = document.getElementById('prompt-ta')!;
    const btn = findSubmitButton(ta);
    expect(btn?.id).toBe('real-send');

    const clickSpy = vi.fn();
    btn!.addEventListener('click', clickSpy);
    expect(submitPromptInput(ta)).toBe(true);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('findSubmitButton works inside open Shadow DOM', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <div class="box">
        <textarea id="shadow-ta"></textarea>
        <button id="shadow-send" aria-label="Send prompt"></button>
      </div>
    `;

    const ta = shadow.getElementById('shadow-ta')!;
    const btn = findSubmitButton(ta);
    expect(btn?.id).toBe('shadow-send');
  });

  it('discovers contenteditable="plaintext-only" and data-slate-editor composers', () => {
    document.body.innerHTML = `
      <div id="plaintext-composer" contenteditable="plaintext-only" aria-label="Prompt input"></div>
      <div id="slate-composer" contenteditable="true" data-slate-editor="true" role="textbox" aria-label="Describe your video scene"></div>
    `;

    const found = findBestPromptInput('[data-slate-editor="true"], [contenteditable="plaintext-only"]');
    expect(found?.id).toBe('slate-composer');

    const beforeInputSpy = vi.fn();
    found!.addEventListener('beforeinput', beforeInputSpy);
    expect(fillPromptInput(found!, 'Golden hour aerial drone shot')).toBe(true);
    expect(beforeInputSpy).toHaveBeenCalledTimes(1);
    expect(found!.textContent).toBe('Golden hour aerial drone shot');
  });

  it('falls back to text input when no textarea exists, while preferring textarea over generic input', () => {
    document.body.innerHTML = `<input id="text-only" type="text" placeholder="Describe idea" />`;
    expect(findBestPromptInput(GENERIC_INPUT_SELECTOR)?.id).toBe('text-only');

    document.body.innerHTML = `
      <input id="text-input" type="text" />
      <textarea id="main-ta"></textarea>
    `;
    expect(findBestPromptInput(GENERIC_INPUT_SELECTOR)?.id).toBe('main-ta');
  });

  it('discovers prompt inputs inside same-origin iframes', () => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('srcdoc', ' ');
    const frameDoc = document.implementation.createHTMLDocument('frame');
    frameDoc.body.innerHTML = `<textarea id="frame-ta" placeholder="Prompt in frame"></textarea>`;
    Object.defineProperty(iframe, 'contentDocument', {
      configurable: true,
      value: frameDoc
    });
    document.body.appendChild(iframe);

    const found = findBestPromptInput(GENERIC_INPUT_SELECTOR);
    expect(found?.id).toBe('frame-ta');
  });

  it('findSubmitButton falls back to nearby icon/text button near composer', () => {
    document.body.innerHTML = `
      <div class="composer">
        <div id="flow-ce" contenteditable="plaintext-only" role="textbox"></div>
        <button id="icon-btn"><span>arrow_forward</span></button>
      </div>
    `;
    const ce = document.getElementById('flow-ce')!;
    expect(findSubmitButton(ce)?.id).toBe('icon-btn');
  });

  it('diagnoseMissingPromptInput distinguishes Flow project home, sign-in page, and hidden inputs', () => {
    document.body.innerHTML = `<button>New project</button>`;
    const flowHomeMsg = diagnoseMissingPromptInput('https://flow.google.com/', GENERIC_INPUT_SELECTOR);
    expect(flowHomeMsg).toContain('项目首页');

    document.body.innerHTML = `<a href="https://accounts.google.com">Sign in</a>`;
    const signInMsg = diagnoseMissingPromptInput('https://flow.google.com/', GENERIC_INPUT_SELECTOR);
    expect(signInMsg).toContain('登录');

    document.body.innerHTML = `<textarea style="display: none;"></textarea>`;
    const hiddenMsg = diagnoseMissingPromptInput(
      'https://flow.google.com/project/abc-123',
      GENERIC_INPUT_SELECTOR
    );
    expect(hiddenMsg).toContain('flow.google.com/project/abc-123');
    expect(hiddenMsg).toContain('隐藏/未激活输入节点');
  });

  it('inspectPageCompatibility summarizes ready composer or hidden candidate reasons', () => {
    document.body.innerHTML = `
      <div class="composer">
        <div id="flow-slate" contenteditable="true" data-slate-editor="true" role="textbox" aria-label="Describe your video"></div>
        <button id="flow-send" aria-label="Create"></button>
      </div>
      <textarea id="hidden-ta" style="display: none;"></textarea>
    `;

    const readyReport = inspectPageCompatibility({
      url: 'https://flow.google.com/project/p1',
      title: 'My Project - Flow',
      selector: '[data-slate-editor="true"], textarea',
      extensionVersion: '3.0.0 (20261201-1855)',
      matchedToolId: 'flow',
      matchedToolName: 'Flow (图/视频)',
      quotaSummary: '剩余: 900 积分'
    });
    expect(readyReport.contentScriptAlive).toBe(true);
    expect(readyReport.diagnosis).toContain('就绪');
    expect(readyReport.bestInputSummary).toContain('#flow-slate');
    expect(readyReport.submitButtonSummary).toContain('#flow-send');
    expect(readyReport.candidates.some((c) => c.visible && c.editable)).toBe(true);
    expect(readyReport.candidates.some((c) => !c.visible && c.reason === 'display:none')).toBe(true);
  });

  it('detectPageAlert detects visible rate-limit/queue-full toasts and ignores prompt inputs or hidden alerts', () => {
    document.body.innerHTML = `
      <textarea id="prompt-box">too many requests, queue is full inside prompt text</textarea>
      <div role="alert" style="display: none;">Quota exceeded</div>
      <div contenteditable="true" role="textbox">Sign in to continue</div>
    `;
    expect(detectPageAlert()).toBeNull();

    document.body.innerHTML = `
      <textarea id="prompt-box">normal prompt</textarea>
      <div class="mdc-snackbar" role="status">Too many requests. Please slow down and try again later.</div>
    `;
    const alert = detectPageAlert();
    expect(alert?.kind).toBe('rate_limit');
    expect(alert?.text).toContain('Too many requests');

    const health = inspectPageHealth({
      url: 'https://flow.google.com/project/p1',
      selector: 'textarea'
    });
    expect(health.alert?.kind).toBe('rate_limit');
    expect(health.submitReady).toBe(false);

    document.body.innerHTML = `
      <div role="alertdialog">Generation queue is full right now.</div>
    `;
    expect(detectPageAlert()?.kind).toBe('queue_full');

    const loginHealth = inspectPageHealth({
      url: 'https://accounts.google.com/v3/signin',
      selector: 'textarea'
    });
    expect(loginHealth.alert?.kind).toBe('login_required');
  });
});
