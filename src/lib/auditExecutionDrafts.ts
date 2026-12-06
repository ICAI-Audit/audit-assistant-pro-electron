// Audit Execution: text typed in a box and not yet saved (T-140). The owner chose a Save button and no autosave
// (5 December 2026), so typed text is held here, above the box, until it is saved or the user discards it. The store
// lives outside React: a box that unmounts (a collapsed line item, a filter, a refetch, leaving the screen) shows its
// draft again when it comes back. Nothing here is written to disk; closing the window is guarded separately.

import { boxCount } from './auditExecutionWording';

export interface BoxDraft {
  boxId: string;
  sectionId: string | null;
  /** The execution that was open when the text was typed. */
  programId: string | null;
  /** The box's saved header, for messages ("Inventories: Procedures"). */
  label: string;
  content?: string;
  header?: string;
  /**
   * Fix round 5 (review R4-I2): the box's text and name as stored when this draft began (moved on by each save of
   * it). A save compares the stored box with this, so a change made in another window is never overwritten unasked,
   * whatever the screen has re-read since.
   */
  loaded?: { content: string | null; header: string | null };
}

export type DraftField = 'content' | 'header';

export interface DraftState {
  /** The engagement the drafts belong to. A different engagement empties the store. */
  engagementId: string | null;
  activeProgramId: string | null;
  drafts: Readonly<Record<string, BoxDraft>>;
}

export interface DraftBoxRef {
  id: string;
  section_id?: string | null;
  header?: string | null;
  content?: string | null;
}

const hasText = (draft: BoxDraft) => draft.content !== undefined || draft.header !== undefined;

/** The draft with one field set, or removed when `value` is undefined; null when nothing is left. */
export function withDraftField(draft: BoxDraft, field: DraftField, value: string | undefined): BoxDraft | null {
  const next: BoxDraft = { ...draft };
  if (value === undefined) delete next[field];
  else next[field] = value;
  return hasText(next) ? next : null;
}

/**
 * After a save: removes the fields that still hold what was saved. Text typed while the save was running is kept.
 * Returns null when nothing is left.
 */
export function settleDraft(draft: BoxDraft, saved: Pick<BoxDraft, DraftField>): BoxDraft | null {
  let next: BoxDraft | null = draft;
  for (const field of ['content', 'header'] as const) {
    if (next && saved[field] !== undefined && next[field] === saved[field]) next = withDraftField(next, field, undefined);
  }
  // Text typed while the save ran is still a draft; it now starts from what was saved.
  if (next?.loaded) {
    next = {
      ...next,
      loaded: {
        content: saved.content ?? next.loaded.content,
        header: saved.header !== undefined ? saved.header.trim() : next.loaded.header,
      },
    };
  }
  return next;
}

export const unsavedTextTitle = 'Unsaved text';

export function unsavedTextQuestion(count: number): string {
  return `You have unsaved text in ${boxCount(count)}. Save it before you leave?`;
}

/** What the engagement switch and Log Out question says (EngagementContext adds its own title and buttons). */
export function unsavedTextLeaveFact(count: number): string | null {
  return count > 0 ? `You have unsaved text in ${boxCount(count)} in Audit Execution, which will be lost.` : null;
}

export function saveFailureMessage(labels: readonly string[]): string {
  const names = labels.map((label) => `"${label}"`).join(', ');
  return labels.length === 1
    ? `Could not save the box ${names}. Your text is kept.`
    : `Could not save these boxes: ${names}. Your text is kept.`;
}

export function missingBoxMessage(labels: readonly string[]): string {
  const names = labels.map((label) => `"${label}"`).join(', ');
  return labels.length === 1
    ? `The box ${names} no longer exists, so its text cannot be saved. Copy your text before you discard it.`
    : `These boxes no longer exist, so their text cannot be saved: ${names}. Copy your text before you discard it.`;
}

/** What the box's own Save says when the box has been deleted meanwhile. */
export const BOX_GONE_MESSAGE = 'This box no longer exists. Copy your text before you discard it.';

export function lockedBoxMessage(labels: readonly string[]): string {
  const names = labels.map((label) => `"${label}"`).join(', ');
  return labels.length === 1
    ? `The box ${names} is locked, so its text was not saved. Unlock it to save, or discard the text.`
    : `These boxes are locked, so their text was not saved: ${names}. Unlock them to save, or discard the text.`;
}

/** The unsaved text of a box, to copy: the edited header and the edited text, each on its own lines. */
export function draftTextForCopy(draft: Pick<BoxDraft, 'header' | 'content'>, toText: (html: string) => string): string {
  const parts: string[] = [];
  if (draft.header !== undefined && draft.header.trim()) parts.push(`Header: ${draft.header.trim()}`);
  if (draft.content !== undefined) {
    const text = toText(draft.content);
    if (text) parts.push(text);
  }
  return parts.join('\n');
}

/** The extra sentence in the "Unsaved text" question when some of it belongs to boxes that no longer exist. */
export function goneBoxesNote(gone: number): string {
  return gone > 0 ? (gone === 1
    ? ' 1 of these boxes no longer exists; its text cannot be saved and Discard removes it.'
    : ` ${gone} of these boxes no longer exist; their text cannot be saved and Discard removes it.`) : '';
}

/** The Discard button: says what it throws away when all that is left belongs to boxes that no longer exist. */
export function discardLabel(count: number, gone: number): string {
  return count > 0 && gone >= count ? `Discard text of ${count} deleted ${count === 1 ? 'box' : 'boxes'}` : 'Discard';
}

/**
 * How a box update went. The database answers an update with the rows it changed, so an update that matched no
 * row (the box was deleted, for example by the line-item list being rebuilt) is not a save. 'locked' is decided
 * before writing: a locked box is never written by "Save and continue".
 */
export type SaveOutcome = 'saved' | 'missing' | 'failed' | 'locked' | 'changed' | 'closed';

/** Fix round 5 (R4-I2): "Save and continue" found a box saved in another window; nothing was written. */
export function changedElsewhereMessage(labels: readonly string[]): string {
  const names = labels.map((label) => `"${label}"`).join(', ');
  return labels.length === 1
    ? `The box ${names} was changed in another window, so your text was not saved. Open it and press Save to choose which text to keep.`
    : `These boxes were changed in another window, so your text was not saved: ${names}. Open each and press Save to choose which text to keep.`;
}

export function updateOutcome(result: { data?: unknown; error?: unknown } | null | undefined): SaveOutcome {
  if (!result || result.error) return 'failed';
  if (Array.isArray(result.data)) return result.data.length > 0 ? 'saved' : 'missing';
  return result.data ? 'saved' : 'missing';
}

/**
 * Whether what the editor now holds is the saved text: equal, or both blank (clearing a box leaves "<br>" in the
 * editor; that is not unsaved text when the saved box is empty too).
 */
export function sameAsSaved(value: string, saved: string, isBlank: (html: string) => boolean): boolean {
  return value === saved || (isBlank(value) && isBlank(saved));
}

/** The line items that hold drafts, as a stable key ("id1|id2"), for marking their header rows. */
export function draftSectionKey(state: DraftState): string {
  const ids = new Set<string>();
  Object.values(state.drafts).forEach((draft) => {
    if (draft.sectionId) ids.add(draft.sectionId);
  });
  return [...ids].sort().join('|');
}

/** The payload that saves a draft, or null when there is nothing to write (a blank header is not saved). */
export function draftSavePayload(draft: BoxDraft): { content?: string; header?: string } | null {
  const payload: { content?: string; header?: string } = {};
  if (draft.content !== undefined) payload.content = draft.content;
  const header = draft.header?.trim();
  if (header) payload.header = header;
  return Object.keys(payload).length > 0 ? payload : null;
}

export function createDraftStore() {
  let state: DraftState = { engagementId: null, activeProgramId: null, drafts: {} };
  const listeners = new Set<() => void>();
  const set = (next: DraftState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const putDraft = (boxId: string, draft: BoxDraft | null) => {
    const drafts = { ...state.drafts };
    if (draft) drafts[boxId] = draft;
    else delete drafts[boxId];
    set({ ...state, drafts });
  };

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    count: () => Object.keys(state.drafts).length,
    get: (boxId: string | null | undefined): BoxDraft | undefined => (boxId ? state.drafts[boxId] : undefined),
    list: (): BoxDraft[] => Object.values(state.drafts),
    /** Another engagement (or none) throws the drafts away: the user was asked before the change. */
    setEngagement(engagementId: string | null) {
      if (engagementId === state.engagementId) return;
      set({ engagementId, activeProgramId: null, drafts: {} });
    },
    setActiveProgram(programId: string | null) {
      if (programId !== state.activeProgramId) set({ ...state, activeProgramId: programId });
    },
    /** The execution whose boxes hold drafts, if any: the screen opens it again when the user comes back. */
    programWithDrafts(): string | null {
      return Object.values(state.drafts).find((draft) => draft.programId)?.programId ?? null;
    },
    setField(box: DraftBoxRef, field: DraftField, value: string | undefined) {
      const current: BoxDraft = state.drafts[box.id] ?? {
        boxId: box.id,
        sectionId: box.section_id ?? null,
        programId: state.activeProgramId,
        label: (box.header ?? '').trim(),
        loaded: { content: box.content ?? null, header: box.header ?? null },
      };
      if (value === undefined && !state.drafts[box.id]) return;
      putDraft(box.id, withDraftField(current, field, value));
    },
    settle(boxId: string, saved: Pick<BoxDraft, DraftField>) {
      const current = state.drafts[boxId];
      if (current) putDraft(boxId, settleDraft(current, saved));
    },
    clearBox(boxId: string) {
      if (state.drafts[boxId]) putDraft(boxId, null);
    },
    clearWhere(predicate: (draft: BoxDraft) => boolean) {
      const drafts = Object.fromEntries(Object.entries(state.drafts).filter(([, draft]) => !predicate(draft)));
      if (Object.keys(drafts).length !== Object.keys(state.drafts).length) set({ ...state, drafts });
    },
    clearAll() {
      if (Object.keys(state.drafts).length > 0) set({ ...state, drafts: {} });
    },
  };
}

export type DraftStore = ReturnType<typeof createDraftStore>;

/**
 * Saves every draft with `save` (one call per box, in turn). A saved draft is settled, so text typed meanwhile stays.
 * Returns the drafts that were not saved, with why; they are kept.
 */
export async function saveAllDrafts(
  store: DraftStore,
  save: (boxId: string, payload: { content?: string; header?: string }) => Promise<SaveOutcome>,
): Promise<{ draft: BoxDraft; outcome: Exclude<SaveOutcome, 'saved'> }[]> {
  const problems: { draft: BoxDraft; outcome: Exclude<SaveOutcome, 'saved'> }[] = [];
  for (const draft of store.list()) {
    const payload = draftSavePayload(draft);
    if (!payload) {
      store.clearBox(draft.boxId); // only a blank header: nothing to keep
      continue;
    }
    let outcome: SaveOutcome = 'failed';
    try {
      outcome = await save(draft.boxId, payload);
    } catch {
      outcome = 'failed';
    }
    if (outcome === 'saved') store.settle(draft.boxId, { content: draft.content, header: draft.header });
    else problems.push({ draft, outcome });
  }
  return problems;
}
