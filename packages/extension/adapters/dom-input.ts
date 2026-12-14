import {
  PageAlertInfo,
  PageAlertKind,
  PageCompatibilityReport,
  PageHealthStatus,
  PageInputCandidateInfo,
  ToolId
} from '@workspace/shared';

export const GENERIC_INPUT_SELECTOR =
  'textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"], input:not([type]), input[type="text"]';

export const SUBMIT_BUTTON_SELECTOR =
  'button[aria-label*="Send" i], button[aria-label*="发送"], button[aria-label*="Submit" i], button[aria-label*="提交"], button[aria-label*="Generate" i], button[aria-label*="生成"], button[aria-label*="Create" i], button[aria-label*="创建"], button[type="submit"], button[data-testid*="send" i], button[data-testid*="submit" i], button[data-testid*="generate" i], button[data-testid*="create" i]';

const NON_TEXT_INPUT_TYPES = new Set([
  'hidden',
  'checkbox',
  'radio',
  'button',
  'submit',
  'file',
  'range',
  'color',
  'reset',
  'image'
]);

const PROMPT_LABEL_RE =
  /prompt|describe|ask|video|music|imagine|generate|create|scene|story|提示|描述|输入|问|创作/i;
const SEARCH_LABEL_RE = /search|find|filter|搜索|查找|筛选/i;
const SUBMIT_TEXT_RE = /arrow_forward|send|spark|generate|create|生成|发送|创建/i;
const SUBMIT_EXCLUDE_RE =
  /cancel|close|attach|upload|settings|menu|mic|voice|record|delete|remove|取消|关闭|上传|设置|录音|删除/i;

function isGawUiElement(el: Element): boolean {
  return Boolean(el.hasAttribute?.('data-gaw-ui') || el.closest?.('[data-gaw-ui]'));
}

function isEditableControl(el: Element): boolean {
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  const ce = el.getAttribute('contenteditable');
  if (ce !== null && ce.toLowerCase() !== 'false') return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return (el.getAttribute('role') || '').toLowerCase() === 'textbox';
}

/** 深度查询匹配元素，穿透开放的 Shadow Root 与同源 iframe，遇到非法选择器安全跳过 */
export function querySelectorAllDeep(
  selector: string,
  root: ParentNode = document
): HTMLElement[] {
  const results: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();
  const visitedRoots = new Set<ParentNode>();

  const collect = (scope: ParentNode) => {
    if (visitedRoots.has(scope)) return;
    visitedRoots.add(scope);

    try {
      const matched = scope.querySelectorAll<HTMLElement>(selector);
      for (const el of matched) {
        if (isGawUiElement(el)) continue;
        if (!seen.has(el)) {
          seen.add(el);
          results.push(el);
        }
      }
    } catch {
      // 忽略异常 CSS 选择器
    }

    const walker = scope.querySelectorAll('*');
    for (const node of walker) {
      const htmlEl = node as HTMLElement;
      if (isGawUiElement(htmlEl)) continue;

      const shadow = htmlEl.shadowRoot;
      if (shadow) {
        collect(shadow);
      }

      if (htmlEl.tagName === 'IFRAME') {
        try {
          const frameDoc = (htmlEl as HTMLIFrameElement).contentDocument;
          if (frameDoc) {
            collect(frameDoc);
          }
        } catch {
          // 忽略跨域 iframe 访问限制
        }
      }
    }
  };

  collect(root);
  return results;
}

/** 获取当前焦点所在的可编辑元素（穿透 Shadow Root 与同源 iframe） */
export function getDeepActiveElement(rootDoc: Document = document): HTMLElement | null {
  let active: Element | null = rootDoc.activeElement;
  const visited = new Set<Element>();

  while (active && !visited.has(active)) {
    visited.add(active);
    if (isGawUiElement(active)) return null;

    if (active.shadowRoot?.activeElement) {
      active = active.shadowRoot.activeElement;
      continue;
    }

    if (active.tagName === 'IFRAME') {
      try {
        const frameActive = (active as HTMLIFrameElement).contentDocument?.activeElement;
        if (frameActive) {
          active = frameActive;
          continue;
        }
      } catch {
        // 忽略跨域 iframe
      }
    }
    break;
  }

  return active && 'getBoundingClientRect' in active ? (active as HTMLElement) : null;
}

function isElementVisibleInDom(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;

  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;

  // 检查自身及祖先链（包括 ShadowRoot 宿主）是否被隐藏
  let cur: HTMLElement | null = el;
  while (cur) {
    if (cur.hasAttribute('hidden') || cur.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    const style = win.getComputedStyle(cur);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      parseFloat(style.opacity || '1') === 0
    ) {
      return false;
    }
    if (cur.parentElement) {
      cur = cur.parentElement;
    } else if (cur.parentNode && 'host' in cur.parentNode) {
      cur = (cur.parentNode as ShadowRoot).host as HTMLElement;
    } else {
      cur = null;
    }
  }

  const selfStyle = win.getComputedStyle(el);
  if (selfStyle.display !== 'contents') {
    const checkVis = (el as HTMLElement & {
      checkVisibility?: (opts?: { checkOpacity?: boolean; checkVisibilityCSS?: boolean }) => boolean;
    }).checkVisibility;
    if (typeof checkVis === 'function') {
      if (!checkVis.call(el, { checkOpacity: true, checkVisibilityCSS: true })) {
        return false;
      }
    }
  }

  // 在真实浏览器布局引擎下过滤 0x0 折叠隐藏节点；空行内 contenteditable 若外层容器可见则放行
  const docWidth = doc.documentElement?.getBoundingClientRect().width ?? 0;
  if (docWidth > 0) {
    const rect = el.getBoundingClientRect();
    const isNativeField = el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';
    if (isNativeField) {
      if (rect.width <= 2 || rect.height <= 2) {
        return false;
      }
    } else {
      const parentRect = el.parentElement?.getBoundingClientRect();
      const hasWidth = rect.width > 2 || (parentRect !== undefined && parentRect.width > 20);
      const hasHeight = rect.height > 2 || (parentRect !== undefined && parentRect.height > 2);
      if (!hasWidth || !hasHeight) {
        return false;
      }
    }
  }

  return true;
}

/** 判定元素在当前文档与 Shadow DOM 中是否真正可见且可编辑 */
export function isElementVisibleAndEditable(el: HTMLElement): boolean {
  if (!el.isConnected) return false;

  if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
    const field = el as HTMLTextAreaElement | HTMLInputElement;
    if (field.disabled || field.readOnly) return false;
    if (el.tagName === 'INPUT') {
      const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
      if (NON_TEXT_INPUT_TYPES.has(inputType)) return false;
    }
  }

  return isElementVisibleInDom(el);
}

function isButtonClickable(btn: HTMLElement): boolean {
  if ((btn as HTMLButtonElement).disabled) return false;
  if (btn.getAttribute('aria-disabled') === 'true') return false;
  return isElementVisibleInDom(btn);
}

function scorePromptCandidate(el: HTMLElement, activeEl: HTMLElement | null): number {
  let score = 0;

  const isTextarea = el.tagName === 'TEXTAREA';
  const ce = el.getAttribute('contenteditable');
  const isContentEditable =
    el.isContentEditable || (ce !== null && ce.toLowerCase() !== 'false');
  const role = (el.getAttribute('role') || '').toLowerCase();

  if (isTextarea || isContentEditable || role === 'textbox') {
    score += 20;
  }

  const labelText = [
    el.getAttribute('placeholder'),
    el.getAttribute('aria-label'),
    el.getAttribute('data-placeholder'),
    el.getAttribute('name'),
    el.id
  ]
    .filter(Boolean)
    .join(' ');

  if (PROMPT_LABEL_RE.test(labelText)) {
    score += 30;
  }

  if (
    el.hasAttribute('data-slate-editor') ||
    el.hasAttribute('data-lexical-editor') ||
    el.classList?.contains('ProseMirror') ||
    Boolean(el.closest?.('rich-textarea'))
  ) {
    score += 15;
  }

  if (activeEl === el) {
    score += 10;
  }

  if (el.tagName === 'INPUT' && !PROMPT_LABEL_RE.test(labelText)) {
    score -= 15;
  }

  const inputType = el.tagName === 'INPUT' ? ((el as HTMLInputElement).type || '').toLowerCase() : '';
  if (
    role === 'searchbox' ||
    inputType === 'search' ||
    (SEARCH_LABEL_RE.test(labelText) && !PROMPT_LABEL_RE.test(labelText))
  ) {
    score -= 60;
  }

  return score;
}

/** 选出最可能是主提示词输入框的可见可编辑元素 */
export function findBestPromptInput(
  selector: string,
  root: ParentNode = document
): HTMLElement | null {
  const candidates = new Set<HTMLElement>();
  for (const el of querySelectorAllDeep(selector, root)) {
    if (isEditableControl(el)) candidates.add(el);
  }
  for (const el of querySelectorAllDeep(GENERIC_INPUT_SELECTOR, root)) {
    if (isEditableControl(el)) candidates.add(el);
  }

  const rootDoc = root instanceof Document ? root : root.ownerDocument || document;
  const activeEl = getDeepActiveElement(rootDoc);
  if (activeEl && isEditableControl(activeEl)) {
    candidates.add(activeEl);
  }

  let best: HTMLElement | null = null;
  let bestScore = -Infinity;
  let bestArea = -1;

  for (const el of candidates) {
    if (!isElementVisibleAndEditable(el)) continue;
    const score = scorePromptCandidate(el, activeEl);
    const rect = el.getBoundingClientRect();
    const area = rect.width * rect.height;

    if (score > bestScore || (score === bestScore && area > bestArea)) {
      best = el;
      bestScore = score;
      bestArea = area;
    }
  }

  return best;
}

/** 向原生输入框或富文本编辑器填充文本并触发受控输入事件 */
export function fillPromptInput(el: HTMLElement, text: string): boolean {
  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;
  const InputEventCtor = win.InputEvent ?? InputEvent;
  const EventCtor = win.Event ?? Event;

  el.focus();

  if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
    const field = el as HTMLTextAreaElement | HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set;
    if (setter) {
      setter.call(field, text);
    } else {
      field.value = text;
    }
    if (typeof InputEventCtor !== 'undefined') {
      el.dispatchEvent(
        new InputEventCtor('input', {
          bubbles: true,
          inputType: 'insertText',
          data: text
        })
      );
    } else {
      el.dispatchEvent(new EventCtor('input', { bubbles: true }));
    }
    el.dispatchEvent(new EventCtor('change', { bubbles: true }));
    return true;
  }

  // 富文本编辑器（Gemini / Flow Slate / Angular plaintext-only / ProseMirror / Lexical）
  const selection = win.getSelection?.();
  if (selection) {
    const range = doc.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  const firstChunk = text.trim().split(/\r?\n/)[0]?.slice(0, 20) ?? '';
  const readEditorText = () => (el.innerText || el.textContent || '').trim();
  const isSlate = el.hasAttribute('data-slate-editor');

  if (isSlate) {
    if (readEditorText() && typeof doc.execCommand === 'function') {
      try {
        doc.execCommand('delete', false);
      } catch {
        // 忽略不支持 delete 的环境
      }
    }
    let slateHandled = false;
    try {
      if (typeof InputEventCtor !== 'undefined') {
        el.dispatchEvent(
          new InputEventCtor('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: text
          })
        );
        slateHandled = Boolean(firstChunk && readEditorText().includes(firstChunk));
      }
    } catch {
      slateHandled = false;
    }
    if (!slateHandled && typeof doc.execCommand === 'function') {
      try {
        doc.execCommand('insertText', false, text);
      } catch {
        // 回退至 textContent 赋值
      }
    }
  } else {
    let inserted = false;
    try {
      if (typeof doc.execCommand === 'function') {
        inserted = doc.execCommand('insertText', false, text);
      }
    } catch {
      inserted = false;
    }
    if ((!inserted || (firstChunk && !readEditorText().includes(firstChunk))) && typeof InputEventCtor !== 'undefined') {
      try {
        el.dispatchEvent(
          new InputEventCtor('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertText',
            data: text
          })
        );
      } catch {
        // 忽略构造异常
      }
    }
  }

  if (firstChunk ? !readEditorText().includes(firstChunk) : readEditorText() !== text.trim()) {
    el.textContent = text;
  }

  if (typeof InputEventCtor !== 'undefined') {
    el.dispatchEvent(
      new InputEventCtor('input', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text
      })
    );
  } else {
    el.dispatchEvent(new EventCtor('input', { bubbles: true }));
  }
  el.dispatchEvent(new EventCtor('change', { bubbles: true }));
  return true;
}

/** 优先沿输入框祖先链查找可用的发送/生成按钮，找不到再回退至整页深度搜索 */
export function findSubmitButton(inputEl?: HTMLElement | null): HTMLElement | null {
  if (inputEl) {
    let cur: Node | null = inputEl;
    for (let depth = 0; depth < 6 && cur; depth++) {
      const parent: Node | null = cur.parentElement
        ? cur.parentElement
        : cur.parentNode && 'host' in cur.parentNode
        ? cur.parentNode
        : null;
      if (!parent) break;

      if (parent instanceof Element || parent instanceof ShadowRoot || 'querySelectorAll' in parent) {
        const nearby = querySelectorAllDeep(SUBMIT_BUTTON_SELECTOR, parent as ParentNode);
        const usable = nearby.find(isButtonClickable);
        if (usable) return usable;

        const semanticButtons = querySelectorAllDeep('button, [role="button"]', parent as ParentNode);
        const semanticMatch = semanticButtons.find((btn) => {
          if (!isButtonClickable(btn)) return false;
          const desc = [
            btn.getAttribute('aria-label'),
            btn.getAttribute('title'),
            btn.getAttribute('data-testid'),
            btn.textContent
          ]
            .filter(Boolean)
            .join(' ')
            .trim();
          return SUBMIT_TEXT_RE.test(desc) && !SUBMIT_EXCLUDE_RE.test(desc);
        });
        if (semanticMatch) return semanticMatch;
      }

      cur = parent instanceof ShadowRoot ? parent.host : parent;
    }
  }

  const all = querySelectorAllDeep(SUBMIT_BUTTON_SELECTOR, document);
  return all.find(isButtonClickable) ?? null;
}

/** 查找并点击可用的提交/生成按钮 */
export function submitPromptInput(inputEl: HTMLElement): boolean {
  const btn = findSubmitButton(inputEl);
  if (!btn) return false;
  btn.click();
  return true;
}

/** 当未找到可见输入框时，结合当前页面 URL 与可见元素给出可执行诊断提示 */
export function diagnoseMissingPromptInput(
  url: string,
  selector: string,
  root: ParentNode = document
): string {
  const ctas = querySelectorAllDeep('button, a', root);
  const hasSignInCta = ctas.some((el) => {
    if (!isElementVisibleInDom(el)) return false;
    const label = (el.textContent || el.getAttribute('aria-label') || '').trim();
    return /^(?:sign in|log in|登录)$/i.test(label) ||
      /sign in with google|continue with google|使用 google 账号登录/i.test(label);
  });
  if (hasSignInCta) {
    return '当前页面尚未完成登录，请先在页面中登录 Google 账号';
  }

  let hostPath = url;
  let isFlowHost = false;
  let pathname = '';
  try {
    const parsed = new URL(url);
    pathname = parsed.pathname || '/';
    hostPath = `${parsed.hostname}${pathname}`;
    isFlowHost =
      parsed.hostname === 'flow.google.com' ||
      parsed.hostname === 'flow.google' ||
      (parsed.hostname === 'labs.google' && pathname.includes('/tools/flow'));
  } catch {
    // 保留原始 url
  }

  const hasNewProjectCta = ctas.some((el) => {
    if (!isElementVisibleInDom(el)) return false;
    const label = (el.textContent || el.getAttribute('aria-label') || '').trim();
    return /^(?:new project|create with flow|新建项目|开始创作)$/i.test(label);
  });

  if (isFlowHost && (!pathname.includes('/project/') || hasNewProjectCta)) {
    return 'Flow 当前停留在项目首页，请先点进一个项目（或点击「新建项目」）进入创作页后再派发';
  }

  const rawCandidates = new Set<HTMLElement>();
  for (const el of querySelectorAllDeep(selector, root)) {
    if (isEditableControl(el)) rawCandidates.add(el);
  }
  for (const el of querySelectorAllDeep(GENERIC_INPUT_SELECTOR, root)) {
    if (isEditableControl(el)) rawCandidates.add(el);
  }

  const shortHostPath = hostPath.length > 48 ? `${hostPath.slice(0, 45)}...` : hostPath;
  const hiddenHint =
    rawCandidates.size > 0 ? `，检测到 ${rawCandidates.size} 个隐藏/未激活输入节点` : '';
  return `未找到可见输入框（请确认已进入创作页；当前页面：${shortHostPath}${hiddenHint}）`;
}

function explainElementInvisibility(el: HTMLElement): string | undefined {
  if (!el.isConnected) return 'disconnected';
  if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
    const field = el as HTMLTextAreaElement | HTMLInputElement;
    if (field.disabled) return 'disabled';
    if (field.readOnly) return 'readonly';
    if (el.tagName === 'INPUT') {
      const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
      if (NON_TEXT_INPUT_TYPES.has(inputType)) return `non-text-input(${inputType})`;
    }
  }
  if (el.getAttribute('aria-disabled') === 'true') return 'aria-disabled';

  const doc = el.ownerDocument || document;
  const win = doc.defaultView || window;
  let cur: HTMLElement | null = el;
  while (cur) {
    if (cur.hasAttribute('hidden')) return 'hidden-attr';
    if (cur.getAttribute('aria-hidden') === 'true') return 'aria-hidden';
    const style = win.getComputedStyle(cur);
    if (style.display === 'none') return 'display:none';
    if (style.visibility === 'hidden' || style.visibility === 'collapse') {
      return `visibility:${style.visibility}`;
    }
    if (parseFloat(style.opacity || '1') === 0) return 'opacity:0';
    if (cur.parentElement) {
      cur = cur.parentElement;
    } else if (cur.parentNode && 'host' in cur.parentNode) {
      cur = (cur.parentNode as ShadowRoot).host as HTMLElement;
    } else {
      cur = null;
    }
  }

  const selfStyle = win.getComputedStyle(el);
  if (selfStyle.display !== 'contents') {
    const checkVis = (el as HTMLElement & {
      checkVisibility?: (opts?: { checkOpacity?: boolean; checkVisibilityCSS?: boolean }) => boolean;
    }).checkVisibility;
    if (typeof checkVis === 'function') {
      if (!checkVis.call(el, { checkOpacity: true, checkVisibilityCSS: true })) {
        return 'checkVisibility=false';
      }
    }
  }

  const docWidth = doc.documentElement?.getBoundingClientRect().width ?? 0;
  if (docWidth > 0) {
    const rect = el.getBoundingClientRect();
    const isNativeField = el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';
    if (isNativeField) {
      if (rect.width <= 2 || rect.height <= 2) return 'size<=2px';
    } else {
      const parentRect = el.parentElement?.getBoundingClientRect();
      const hasWidth = rect.width > 2 || (parentRect !== undefined && parentRect.width > 20);
      const hasHeight = rect.height > 2 || (parentRect !== undefined && parentRect.height > 2);
      if (!hasWidth || !hasHeight) return 'size<=2px';
    }
  }

  return undefined;
}

export function describeElementShort(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();
  const attrs: string[] = [];
  if (el.id) attrs.push(`#${el.id}`);
  if (el.hasAttribute('data-slate-editor')) attrs.push('[data-slate-editor="true"]');
  const ce = el.getAttribute('contenteditable');
  if (ce !== null) attrs.push(`[contenteditable="${ce}"]`);
  const role = el.getAttribute('role');
  if (role) attrs.push(`[role="${role}"]`);
  const placeholder = el.getAttribute('placeholder') || el.getAttribute('data-placeholder');
  if (placeholder) attrs.push(`[placeholder="${placeholder.slice(0, 24)}"]`);
  const aria = el.getAttribute('aria-label');
  if (aria) attrs.push(`[aria-label="${aria.slice(0, 24)}"]`);
  return `${tag}${attrs.join('')}`;
}

export interface InspectPageCompatibilityOptions {
  url: string;
  title: string;
  selector: string;
  extensionVersion: string;
  matchedToolId: ToolId | null;
  matchedToolName: string | null;
  quotaSummary: string | null;
  root?: ParentNode;
}

/** 采集当前页面的输入候选节点、发送按钮和可见性原因，生成可复制诊断报告 */
export function inspectPageCompatibility(
  opts: InspectPageCompatibilityOptions
): PageCompatibilityReport {
  const root = opts.root ?? document;
  const rootDoc = root instanceof Document ? root : root.ownerDocument || document;
  const candidates = new Set<HTMLElement>();

  for (const el of querySelectorAllDeep(opts.selector, root)) {
    if (isEditableControl(el)) candidates.add(el);
  }
  for (const el of querySelectorAllDeep(GENERIC_INPUT_SELECTOR, root)) {
    if (isEditableControl(el)) candidates.add(el);
  }
  const activeEl = getDeepActiveElement(rootDoc);
  if (activeEl && isEditableControl(activeEl)) {
    candidates.add(activeEl);
  }

  const candidateInfos: PageInputCandidateInfo[] = [];
  for (const el of candidates) {
    const reason = explainElementInvisibility(el);
    const visible = reason === undefined;
    const editable =
      visible &&
      !(
        (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') &&
        ((el as HTMLInputElement).disabled || (el as HTMLInputElement).readOnly)
      );
    candidateInfos.push({
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || undefined,
      contentEditable: el.getAttribute('contenteditable') ?? undefined,
      placeholder:
        (el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '').slice(0, 40) ||
        undefined,
      ariaLabel: (el.getAttribute('aria-label') || '').slice(0, 40) || undefined,
      visible,
      editable,
      score: scorePromptCandidate(el, activeEl),
      inShadowDom:
        typeof ShadowRoot !== 'undefined' && el.getRootNode?.() instanceof ShadowRoot,
      inIframe: el.ownerDocument !== rootDoc,
      reason
    });
  }

  candidateInfos.sort((a, b) => {
    const readyA = a.visible && a.editable ? 1 : 0;
    const readyB = b.visible && b.editable ? 1 : 0;
    if (readyA !== readyB) return readyB - readyA;
    return b.score - a.score;
  });

  const bestInput = findBestPromptInput(opts.selector, root);
  const submitBtn = bestInput ? findSubmitButton(bestInput) : null;
  const diagnosis = bestInput
    ? `就绪：已检测到可见输入框（${describeElementShort(bestInput)}）`
    : diagnoseMissingPromptInput(opts.url, opts.selector, root);

  return {
    url: opts.url,
    title: opts.title,
    extensionVersion: opts.extensionVersion,
    matchedToolId: opts.matchedToolId,
    matchedToolName: opts.matchedToolName,
    contentScriptAlive: true,
    promptInputSelector: opts.selector,
    bestInputSummary: bestInput ? describeElementShort(bestInput) : null,
    submitButtonSummary: submitBtn ? describeElementShort(submitBtn) : null,
    quotaSummary: opts.quotaSummary,
    diagnosis,
    candidates: candidateInfos.slice(0, 8),
    checkedAt: Date.now()
  };
}

const ALERT_CONTAINER_SELECTOR =
  '[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"], [role="dialog"], [role="alertdialog"], .mat-mdc-snack-bar-container, .mdc-snackbar, [data-testid*="toast" i], [class*="toast" i], [class*="snackbar" i], [class*="alert" i], [class*="banner" i]';

const ALERT_RULES: Array<{ kind: PageAlertKind; re: RegExp }> = [
  {
    kind: 'rate_limit',
    re: /too many requests|rate[- ]?limit|quota exceeded|try again later|slow down|请求过于频繁|频率过快|限流|配额不足|积分不足|credits?\s*(?:exhausted|insufficient|low|ran out)/i
  },
  {
    kind: 'queue_full',
    re: /queue is full|generation limit|max concurrent|too many active|队列已满|排队已满|并发上限|同时生成数/i
  },
  {
    kind: 'policy_error',
    re: /violates?\s*(?:our\s*)?polic|content policy|safety guidelines|unable to generate|against our guidelines|违反.*政策|安全策略|内容政策|无法生成/i
  },
  {
    kind: 'login_required',
    re: /(?:please\s+|you need to\s+)?(?:sign|log)\s*in\s+to\s+continue|please\s+sign\s*in|session\s*(?:has\s+)?expired|请(?:先|重新)登录|会话已过期|需要登录/i
  }
];

/** 仅检测可见的提示条/弹窗/状态气泡，避免把正文输入或历史对话误判为页面告警 */
export function detectPageAlert(root: ParentNode = document): PageAlertInfo | null {
  const containers = querySelectorAllDeep(ALERT_CONTAINER_SELECTOR, root);
  for (const el of containers) {
    if (!isElementVisibleInDom(el)) continue;
    if (el.closest?.('textarea, input, [contenteditable="true"], [role="textbox"]')) continue;
    const raw = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (raw.length < 4 || raw.length > 320) continue;
    for (const rule of ALERT_RULES) {
      if (rule.re.test(raw)) {
        return { kind: rule.kind, text: raw.slice(0, 160) };
      }
    }
  }
  return null;
}

export interface InspectPageHealthOptions {
  url: string;
  selector: string;
  matchedToolId?: ToolId | null;
  root?: ParentNode;
}

/** 采集当前页面健康状态：限流/满队/策略/登录告警及输入框是否可派发 */
export function inspectPageHealth(opts: InspectPageHealthOptions): PageHealthStatus {
  const root = opts.root ?? document;
  if (opts.url.startsWith('https://accounts.google.com')) {
    return {
      url: opts.url,
      alert: {
        kind: 'login_required',
        text: '当前停留在 Google 登录页，请先完成账号登录'
      },
      submitReady: false
    };
  }
  const alert = detectPageAlert(root);
  const bestInput = findBestPromptInput(opts.selector, root);
  return {
    url: opts.url,
    alert,
    submitReady: !alert && Boolean(bestInput)
  };
}
