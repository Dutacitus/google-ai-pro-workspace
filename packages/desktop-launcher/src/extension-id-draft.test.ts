import { describe, expect, it } from 'vitest';
import {
  commitSavedExtensionId,
  createExtensionIdDraftState,
  reconcileSavedExtensionId,
  resetExtensionIdDraft,
  updateExtensionIdDraft
} from './extension-id-draft';

const DEFAULT_ID = 'kbadebomkplhalnhfgolijmdfajopieo';
const OTHER_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

describe('extension-id-draft state helper', () => {
  it('syncs cleanly when input is not dirty', () => {
    let state = createExtensionIdDraftState(DEFAULT_ID);
    state = reconcileSavedExtensionId(state, OTHER_ID);
    expect(state.draftValue).toBe(OTHER_ID);
    expect(state.savedValue).toBe(OTHER_ID);
    expect(state.dirty).toBe(false);
  });

  it('preserves unsaved user draft across 8s polling and focus refreshes', () => {
    let state = createExtensionIdDraftState(DEFAULT_ID);
    state = updateExtensionIdDraft(state, 'custom-partial-id');
    expect(state.dirty).toBe(true);

    // 模拟每 8 秒轮询及窗口 focus 多次刷新
    state = reconcileSavedExtensionId(state, DEFAULT_ID);
    state = reconcileSavedExtensionId(state, OTHER_ID);
    expect(state.draftValue).toBe('custom-partial-id');
    expect(state.savedValue).toBe(OTHER_ID);
    expect(state.dirty).toBe(true);

    // 恢复已保存值
    state = resetExtensionIdDraft(state);
    expect(state.draftValue).toBe(OTHER_ID);
    expect(state.dirty).toBe(false);
  });

  it('clears dirty state when committed or manually reverted to saved value', () => {
    let state = createExtensionIdDraftState(DEFAULT_ID);
    state = updateExtensionIdDraft(state, 'edited');
    expect(state.dirty).toBe(true);

    state = updateExtensionIdDraft(state, DEFAULT_ID);
    expect(state.dirty).toBe(false);

    state = updateExtensionIdDraft(state, OTHER_ID);
    expect(state.dirty).toBe(true);
    state = commitSavedExtensionId(OTHER_ID);
    expect(state.draftValue).toBe(OTHER_ID);
    expect(state.savedValue).toBe(OTHER_ID);
    expect(state.dirty).toBe(false);
  });
});
