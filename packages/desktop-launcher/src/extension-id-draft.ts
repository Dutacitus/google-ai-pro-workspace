export interface ExtensionIdDraftState {
  savedValue: string;
  draftValue: string;
  dirty: boolean;
}

export function createExtensionIdDraftState(savedValue = ''): ExtensionIdDraftState {
  return {
    savedValue,
    draftValue: savedValue,
    dirty: false
  };
}

export function updateExtensionIdDraft(
  state: ExtensionIdDraftState,
  nextDraft: string
): ExtensionIdDraftState {
  return {
    ...state,
    draftValue: nextDraft,
    dirty: nextDraft !== state.savedValue
  };
}

export function reconcileSavedExtensionId(
  state: ExtensionIdDraftState,
  nextSavedValue: string
): ExtensionIdDraftState {
  if (state.dirty) {
    return {
      ...state,
      savedValue: nextSavedValue
    };
  }
  return {
    savedValue: nextSavedValue,
    draftValue: nextSavedValue,
    dirty: false
  };
}

export function commitSavedExtensionId(nextSavedValue: string): ExtensionIdDraftState {
  return {
    savedValue: nextSavedValue,
    draftValue: nextSavedValue,
    dirty: false
  };
}

export function resetExtensionIdDraft(state: ExtensionIdDraftState): ExtensionIdDraftState {
  return {
    savedValue: state.savedValue,
    draftValue: state.savedValue,
    dirty: false
  };
}
