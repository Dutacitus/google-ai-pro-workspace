import { QuotaState, StoryboardItem, ToolConfig, ToolId } from '@workspace/shared';

export const FLOATING_DOCK_HOST_ID = 'gaw-floating-dock-host';

export interface FloatingDockState {
  enabled: boolean;
  tools: ToolConfig[];
  activeToolId: ToolId;
  quotas: Partial<Record<ToolId, QuotaState>>;
  draftPrompt: string;
  storyboardItems: StoryboardItem[];
  currentProject?: string;
  topPct: number;
}

export interface FloatingDockCallbacks {
  onSwitchTool: (toolId: ToolId) => void;
  onOpenAllTools: () => void;
  onGrabReply: () => void | Promise<void>;
  onGrabAndSplit: () => void | Promise<void>;
  onFillNextShot: (item: StoryboardItem, options?: { autoSubmit?: boolean }) => void | Promise<void>;
  onFillDraft: (options?: { autoSubmit?: boolean }) => void | Promise<void>;
  onDisable: () => void;
  onTopPctChange: (topPct: number) => void;
}

const DOCK_STYLES = `
:host {
  all: initial;
  position: fixed;
  right: 0;
  z-index: 2147483640;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  color-scheme: dark;
}
* { box-sizing: border-box; }
.gaw-wrap {
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
}
.gaw-handle {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 30px;
  min-height: 46px;
  padding: 6px 3px;
  border: 1px solid #3c4043;
  border-right: none;
  border-radius: 10px 0 0 10px;
  background: rgba(30, 31, 32, 0.94);
  color: #a8c7fa;
  cursor: pointer;
  box-shadow: -2px 4px 14px rgba(0, 0, 0, 0.35);
  backdrop-filter: blur(8px);
  font-size: 13px;
  transition: background-color 0.14s ease, width 0.14s ease;
}
.gaw-handle:hover {
  background: #282a2c;
  width: 34px;
}
.gaw-badge {
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
  padding: 2px 4px;
  border-radius: 999px;
  background: #81c995;
  color: #0d3b1e;
}
.gaw-panel {
  width: 184px;
  background: rgba(30, 31, 32, 0.96);
  border: 1px solid #3c4043;
  border-right: none;
  border-radius: 12px 0 0 12px;
  padding: 8px;
  color: #e3e3e3;
  box-shadow: -4px 8px 24px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(10px);
}
.gaw-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin-bottom: 6px;
  padding-bottom: 5px;
  border-bottom: 1px solid #2e3033;
}
.gaw-grip {
  cursor: ns-resize;
  color: #8e918f;
  font-size: 11px;
  letter-spacing: -1px;
  user-select: none;
  padding: 0 2px;
}
.gaw-title {
  font-size: 11px;
  font-weight: 700;
  color: #a8c7fa;
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gaw-close {
  border: none;
  background: transparent;
  color: #8e918f;
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
  padding: 2px 4px;
  border-radius: 4px;
}
.gaw-close:hover {
  background: #333537;
  color: #e3e3e3;
}
.gaw-quota-pill {
  font-size: 10px;
  color: #81c995;
  background: #1c2b22;
  border: 1px solid rgba(129, 201, 149, 0.3);
  border-radius: 6px;
  padding: 3px 6px;
  margin-bottom: 6px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gaw-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-bottom: 7px;
}
.gaw-tool-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  width: 100%;
  padding: 5px 7px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: #252729;
  color: #e3e3e3;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}
.gaw-tool-btn:hover {
  background: #303236;
  border-color: #494c50;
}
.gaw-tool-btn.is-active {
  background: #232b38;
  border-color: #a8c7fa;
  color: #a8c7fa;
  font-weight: 600;
}
.gaw-tool-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gaw-kbd {
  font-size: 9px;
  color: #8e918f;
  flex-shrink: 0;
}
.gaw-actions {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 6px;
  border-top: 1px solid #2e3033;
}
.gaw-act-btn {
  width: 100%;
  padding: 5px 7px;
  border-radius: 7px;
  border: 1px solid #3c4043;
  background: #282a2c;
  color: #e3e3e3;
  font-size: 11px;
  cursor: pointer;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.gaw-act-btn:hover {
  background: #323538;
}
.gaw-act-btn.is-primary {
  background: #a8c7fa;
  color: #062e6f;
  border-color: transparent;
  font-weight: 600;
}
.gaw-act-btn.is-primary:hover {
  background: #bdd6fc;
}
.gaw-act-btn.is-green {
  background: #81c995;
  color: #0d3b1e;
  border-color: transparent;
  font-weight: 600;
}
.gaw-act-btn.is-green:hover {
  background: #97d5a8;
}
.gaw-footer {
  margin-top: 5px;
  padding-top: 5px;
  border-top: 1px solid #2e3033;
}
.gaw-feedback {
  margin-top: 5px;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 10px;
  line-height: 1.35;
  background: #232b38;
  color: #a8c7fa;
  word-break: break-word;
}
.gaw-feedback.is-error {
  background: #361c1a;
  color: #f28b82;
}
`;

export function clampDockTopPct(pct: number): number {
  if (!Number.isFinite(pct)) return 58;
  return Math.min(82, Math.max(12, Math.round(pct)));
}

export class FloatingQuickDock {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private styleEl: HTMLStyleElement | null = null;
  private containerEl: HTMLDivElement | null = null;
  private state: FloatingDockState;
  private expanded = false;
  private isHovered = false;
  private collapseTimer: ReturnType<typeof setTimeout> | undefined;
  private feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  private feedback: { text: string; isError: boolean } | null = null;
  private isDragging = false;
  private dragCleanup: (() => void) | null = null;

  constructor(
    private readonly callbacks: FloatingDockCallbacks,
    initialState: FloatingDockState
  ) {
    this.state = {
      ...initialState,
      topPct: clampDockTopPct(initialState.topPct)
    };
    this.syncMount();
  }

  update(partial: Partial<FloatingDockState>): void {
    this.state = {
      ...this.state,
      ...partial,
      topPct:
        partial.topPct !== undefined ? clampDockTopPct(partial.topPct) : this.state.topPct
    };
    this.syncMount();
  }

  showFeedback(text: string, isError = false): void {
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    if (this.collapseTimer) {
      clearTimeout(this.collapseTimer);
      this.collapseTimer = undefined;
    }
    this.feedback = { text, isError };
    this.expanded = true;
    this.render();
    this.feedbackTimer = setTimeout(() => {
      this.feedback = null;
      this.feedbackTimer = undefined;
      if (!this.isHovered && !this.isDragging) {
        this.expanded = false;
      }
      this.render();
    }, 2600);
  }

  destroy(): void {
    if (this.collapseTimer) clearTimeout(this.collapseTimer);
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.dragCleanup?.();
    this.dragCleanup = null;
    if (this.host?.parentNode) {
      this.host.parentNode.removeChild(this.host);
    }
    this.host = null;
    this.shadow = null;
    this.styleEl = null;
    this.containerEl = null;
  }

  private syncMount(): void {
    if (!this.state.enabled) {
      if (this.host?.parentNode) {
        this.host.parentNode.removeChild(this.host);
      }
      this.host = null;
      this.shadow = null;
      this.styleEl = null;
      this.containerEl = null;
      return;
    }

    if (!this.host) {
      const existing = document.getElementById(FLOATING_DOCK_HOST_ID);
      if (existing) existing.remove();

      const host = document.createElement('div');
      host.id = FLOATING_DOCK_HOST_ID;
      host.setAttribute('data-gaw-ui', 'true');
      const shadow = host.attachShadow({ mode: 'closed' });

      const style = document.createElement('style');
      style.textContent = DOCK_STYLES;
      const container = document.createElement('div');
      container.className = 'gaw-wrap';

      container.addEventListener('mouseenter', () => {
        this.isHovered = true;
        if (this.collapseTimer) {
          clearTimeout(this.collapseTimer);
          this.collapseTimer = undefined;
        }
        if (!this.expanded) {
          this.expanded = true;
          this.render();
        }
      });

      container.addEventListener('mouseleave', () => {
        this.isHovered = false;
        if (this.isDragging || this.feedback) return;
        if (this.collapseTimer) clearTimeout(this.collapseTimer);
        this.collapseTimer = setTimeout(() => {
          this.expanded = false;
          this.collapseTimer = undefined;
          this.render();
        }, 260);
      });

      shadow.appendChild(style);
      shadow.appendChild(container);
      (document.documentElement || document.body)?.appendChild(host);

      this.host = host;
      this.shadow = shadow;
      this.styleEl = style;
      this.containerEl = container;
    }

    if (this.host) {
      this.host.style.top = `${this.state.topPct}%`;
      this.host.style.transform = 'translateY(-50%)';
    }
    this.render();
  }

  private render(): void {
    if (!this.containerEl || !this.shadow) return;
    this.containerEl.textContent = '';

    const pendingShots = this.state.storyboardItems.filter((s) => !s.done);
    const nextIdx = this.state.storyboardItems.findIndex((s) => !s.done);
    const nextShot = nextIdx >= 0 ? this.state.storyboardItems[nextIdx] : null;

    if (!this.expanded) {
      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'gaw-handle';
      handle.title = '展开 AI Pro 快切面板';

      const icon = document.createElement('span');
      icon.textContent = '⚡';
      handle.appendChild(icon);

      if (pendingShots.length > 0) {
        const badge = document.createElement('span');
        badge.className = 'gaw-badge';
        badge.textContent = String(pendingShots.length);
        handle.appendChild(badge);
      }

      handle.addEventListener('click', () => {
        this.expanded = true;
        this.render();
      });

      this.containerEl.appendChild(handle);
      return;
    }

    const panel = document.createElement('div');
    panel.className = 'gaw-panel';

    // Header
    const header = document.createElement('div');
    header.className = 'gaw-header';

    const grip = document.createElement('span');
    grip.className = 'gaw-grip';
    grip.textContent = '⋮⋮';
    grip.title = '上下拖动调整悬浮球位置';
    grip.addEventListener('mousedown', (e) => {
      e.preventDefault();
      this.startDrag();
    });
    header.appendChild(grip);

    const title = document.createElement('span');
    title.className = 'gaw-title';
    const projectLabel = this.state.currentProject?.trim();
    title.textContent = projectLabel ? `AI Pro · ${projectLabel}` : 'AI Pro 快切';
    if (projectLabel) {
      title.title = `当前项目：${projectLabel}`;
    }
    header.appendChild(title);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gaw-close';
    closeBtn.textContent = '×';
    closeBtn.title = '隐藏悬浮胶囊（可在扩展「设置」中重新开启）';
    closeBtn.addEventListener('click', () => {
      this.callbacks.onDisable();
    });
    header.appendChild(closeBtn);
    panel.appendChild(header);

    // Live quota pill for Flow / Flow Music if available
    const activeQuota = this.state.quotas[this.state.activeToolId];
    const creditSummary =
      activeQuota?.status === 'ok'
        ? activeQuota.text
        : this.state.quotas.flow?.status === 'ok'
        ? `Flow ${this.state.quotas.flow.text}`
        : this.state.quotas.flowmusic?.status === 'ok'
        ? `Music ${this.state.quotas.flowmusic.text}`
        : '';
    if (creditSummary) {
      const qPill = document.createElement('div');
      qPill.className = 'gaw-quota-pill';
      qPill.textContent = creditSummary;
      panel.appendChild(qPill);
    }

    // Tool switch list
    const isMac =
      typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);
    const altPrefix = isMac ? '⌥' : 'Alt+';
    const shortcuts: Record<string, string> = {
      gemini: `${altPrefix}1`,
      notebooklm: `${altPrefix}2`,
      flow: `${altPrefix}3`,
      flowmusic: `${altPrefix}4`
    };

    const list = document.createElement('div');
    list.className = 'gaw-list';
    const enabledTools = this.state.tools.filter((t) => t.enabled !== false);

    for (const tool of enabledTools) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `gaw-tool-btn${tool.id === this.state.activeToolId ? ' is-active' : ''}`;
      btn.addEventListener('click', () => this.callbacks.onSwitchTool(tool.id));

      const nameSpan = document.createElement('span');
      nameSpan.className = 'gaw-tool-name';
      nameSpan.textContent = `${tool.id === this.state.activeToolId ? '● ' : ''}${tool.name}`;
      btn.appendChild(nameSpan);

      const kbdText = shortcuts[tool.id];
      if (kbdText) {
        const kbd = document.createElement('span');
        kbd.className = 'gaw-kbd';
        kbd.textContent = kbdText;
        btn.appendChild(kbd);
      }

      list.appendChild(btn);
    }
    panel.appendChild(list);

    // Contextual 1-click actions
    const activeTool = enabledTools.find((t) => t.id === this.state.activeToolId);
    const isTextTool =
      this.state.activeToolId === 'gemini' || this.state.activeToolId === 'notebooklm';
    const canFillHere = activeTool?.supportsPromptDispatch !== false;
    const hasDraft = Boolean(this.state.draftPrompt.trim());

    if (isTextTool || (canFillHere && (nextShot || hasDraft))) {
      const actions = document.createElement('div');
      actions.className = 'gaw-actions';

      if (isTextTool) {
        const grabBtn = document.createElement('button');
        grabBtn.type = 'button';
        grabBtn.className = 'gaw-act-btn';
        grabBtn.textContent = '📥 抓最新回复';
        grabBtn.addEventListener('click', () => void this.callbacks.onGrabReply());
        actions.appendChild(grabBtn);

        const splitBtn = document.createElement('button');
        splitBtn.type = 'button';
        splitBtn.className = 'gaw-act-btn is-primary';
        splitBtn.textContent = '⚡ 抓并拆队列';
        splitBtn.addEventListener('click', () => void this.callbacks.onGrabAndSplit());
        actions.appendChild(splitBtn);
      }

      if (canFillHere && nextShot) {
        const shotBtn = document.createElement('button');
        shotBtn.type = 'button';
        shotBtn.className = 'gaw-act-btn is-green';
        shotBtn.textContent = `▶ 填分镜 #${nextIdx + 1}/${this.state.storyboardItems.length}`;
        shotBtn.title = `${nextShot.text}\n（按住 Shift 点击：填入并自动提交）`;
        shotBtn.addEventListener('click', (e) =>
          void this.callbacks.onFillNextShot(nextShot, { autoSubmit: e.shiftKey })
        );
        actions.appendChild(shotBtn);
      }

      if (canFillHere && hasDraft) {
        const fillBtn = document.createElement('button');
        fillBtn.type = 'button';
        fillBtn.className = 'gaw-act-btn';
        fillBtn.textContent = '📋 填入草稿';
        fillBtn.title = '按住 Shift 点击：填入并自动提交';
        fillBtn.addEventListener('click', (e) =>
          void this.callbacks.onFillDraft({ autoSubmit: e.shiftKey })
        );
        actions.appendChild(fillBtn);
      }

      panel.appendChild(actions);
    }

    // Footer
    const footer = document.createElement('div');
    footer.className = 'gaw-footer';
    const openAllBtn = document.createElement('button');
    openAllBtn.type = 'button';
    openAllBtn.className = 'gaw-act-btn';
    openAllBtn.textContent = '全开工具';
    openAllBtn.addEventListener('click', () => this.callbacks.onOpenAllTools());
    footer.appendChild(openAllBtn);
    panel.appendChild(footer);

    if (this.feedback) {
      const fb = document.createElement('div');
      fb.className = `gaw-feedback${this.feedback.isError ? ' is-error' : ''}`;
      fb.textContent = this.feedback.text;
      panel.appendChild(fb);
    }

    this.containerEl.appendChild(panel);
  }

  private startDrag(): void {
    this.dragCleanup?.();
    this.isDragging = true;

    const onMove = (e: MouseEvent) => {
      const vh = window.innerHeight || 800;
      const pct = clampDockTopPct((e.clientY / vh) * 100);
      this.state.topPct = pct;
      if (this.host) {
        this.host.style.top = `${pct}%`;
      }
    };

    const onUp = () => {
      this.isDragging = false;
      this.dragCleanup?.();
      this.dragCleanup = null;
      this.callbacks.onTopPctChange(this.state.topPct);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    this.dragCleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }
}
