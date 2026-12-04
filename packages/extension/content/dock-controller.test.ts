// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOOLS, StoryboardItem } from '@workspace/shared';
import { createDockController } from './dock-controller';
import type { ContentLifecycle, ExtensionBridge } from './extension-bridge';
import type { ToolBinding } from './tool-binding';

const gemini = DEFAULT_TOOLS.find((t) => t.id === 'gemini') ?? DEFAULT_TOOLS[0];

let store: Record<string, unknown>;

function createController() {
  const lifecycle: ContentLifecycle = { isDead: () => false, teardown: vi.fn() };
  const bridge = {
    ensureAlive: () => true,
    storageGet: vi.fn(async () => ({ ...store })),
    storageSet: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items);
    }),
    send: vi.fn()
  } satisfies ExtensionBridge;
  const binding = {
    matched: gemini,
    tools: DEFAULT_TOOLS,
    effectiveConfig: () => gemini
  } as unknown as ToolBinding;
  return { bridge, controller: createDockController(lifecycle, bridge, binding) };
}

beforeEach(() => {
  store = { currentProject: '短片A' };
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('dock controller', () => {
  it('splits a grabbed reply into the current project storyboard', async () => {
    document.body.innerHTML = '<model-response></model-response>';
    const reply = document.querySelector('model-response') as HTMLElement;
    // happy-dom 不做布局，innerText 需显式给出换行
    Object.defineProperty(reply, 'innerText', {
      value: '分镜1：雨夜街道的远景镜头\n\n分镜2：摩托车特写，霓虹反光'
    });
    store.storyboardByProject = { 其他: [{ id: 'x', text: 'keep', done: false }] };
    const { controller } = createController();

    await controller.handlers.onGrabAndSplit();

    const byProject = store.storyboardByProject as Record<string, StoryboardItem[]>;
    expect(byProject['短片A']).toHaveLength(2);
    expect(byProject['其他']).toHaveLength(1);
    expect(store.storyboardItems).toEqual(byProject['短片A']);
  });

  it('persists dock visibility and position', () => {
    const { controller } = createController();
    controller.handlers.onDisable();
    controller.handlers.onTopPctChange(20);
    expect(store).toMatchObject({ floatingDockEnabled: false, floatingDockTopPct: 20 });
  });

  it('does not touch storage when there is no draft to fill', async () => {
    const { controller, bridge } = createController();
    await controller.handlers.onFillDraft();
    expect(bridge.storageSet).not.toHaveBeenCalled();
  });
});
