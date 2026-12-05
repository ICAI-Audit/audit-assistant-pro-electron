import { describe, expect, it } from 'vitest';
import {
  BOX_GONE_MESSAGE,
  changedElsewhereMessage,
  createDraftStore,
  discardLabel,
  draftSavePayload,
  draftSectionKey,
  draftTextForCopy,
  goneBoxesNote,
  lockedBoxMessage,
  missingBoxMessage,
  sameAsSaved,
  saveAllDrafts,
  saveFailureMessage,
  settleDraft,
  updateOutcome,
  unsavedTextLeaveFact,
  unsavedTextQuestion,
  withDraftField,
  type BoxDraft,
} from './auditExecutionDrafts';

const box = (id: string, section = 'sec-1', header = 'Procedures') => ({ id, section_id: section, header });

describe('a draft keeps what it began from (fix round 5, review R4-I2)', () => {
  it('records the stored text and name when the draft is first made, and keeps them while typing', () => {
    const store = createDraftStore();
    store.setField({ id: 'b1', section_id: 's', header: 'Purpose', content: '<p>Stored</p>' }, 'content', 'a');
    store.setField({ id: 'b1', section_id: 's', header: 'Purpose', content: '<p>Re-read later</p>' }, 'content', 'ab');
    expect(store.get('b1')?.loaded).toEqual({ content: '<p>Stored</p>', header: 'Purpose' });
  });

  it('a save moves the start on to what was saved, for text typed while it ran', () => {
    const draft: BoxDraft = { boxId: 'b1', sectionId: 's', programId: null, label: 'Purpose', content: 'v2', loaded: { content: 'v0', header: 'Purpose' } };
    expect(settleDraft(draft, { content: 'v1', header: ' Aim ' })?.loaded).toEqual({ content: 'v1', header: 'Aim' });
  });

  it('"Save and continue" names a box changed in another window', () => {
    expect(changedElsewhereMessage(['Inventories: Purpose'])).toBe(
      'The box "Inventories: Purpose" was changed in another window, so your text was not saved. Open it and press Save to choose which text to keep.'
    );
  });

  it('saveAllDrafts keeps a draft whose box was changed elsewhere', async () => {
    const store = createDraftStore();
    store.setField(box('b1'), 'content', 'mine');
    const problems = await saveAllDrafts(store, async () => 'changed');
    expect(problems.map((problem) => problem.outcome)).toEqual(['changed']);
    expect(store.get('b1')?.content).toBe('mine');
  });
});
describe('withDraftField', () => {
  const base: BoxDraft = { boxId: 'b1', sectionId: 's1', programId: 'p1', label: 'Procedures' };

  it('sets and removes a field, and returns null when nothing is left', () => {
    const typed = withDraftField(base, 'content', 'Counted stock');
    expect(typed?.content).toBe('Counted stock');
    expect(withDraftField(typed!, 'content', undefined)).toBeNull();
  });

  it('keeps the other field when one is removed', () => {
    const both = withDraftField(withDraftField(base, 'content', 'x')!, 'header', 'New header')!;
    expect(withDraftField(both, 'content', undefined)).toMatchObject({ header: 'New header' });
  });
});

describe('settleDraft', () => {
  const draft: BoxDraft = { boxId: 'b1', sectionId: 's1', programId: 'p1', label: 'Procedures', content: 'v2', header: 'H' };

  it('clears what was saved', () => {
    expect(settleDraft(draft, { content: 'v2', header: 'H' })).toBeNull();
  });

  it('keeps text typed while the save was running', () => {
    expect(settleDraft(draft, { content: 'v1', header: 'H' })).toMatchObject({ content: 'v2' });
    expect(settleDraft(draft, { content: 'v1', header: 'H' })?.header).toBeUndefined();
  });
});

describe('draft store', () => {
  it('keeps a draft until it is saved, whatever happens to the box on screen', () => {
    const store = createDraftStore();
    store.setEngagement('eng-1');
    store.setActiveProgram('prog-1');
    store.setField(box('b1'), 'content', 'Typed text');
    // A box unmounting does nothing to the store: the draft is still there when it comes back.
    expect(store.get('b1')).toMatchObject({ content: 'Typed text', sectionId: 'sec-1', programId: 'prog-1', label: 'Procedures' });
    expect(store.count()).toBe(1);
    store.settle('b1', { content: 'Typed text' });
    expect(store.get('b1')).toBeUndefined();
  });

  it('removes a field when the text is typed back to what was saved', () => {
    const store = createDraftStore();
    store.setField(box('b1'), 'content', 'x');
    store.setField(box('b1'), 'content', undefined);
    expect(store.count()).toBe(0);
  });

  it('empties when the engagement changes, not when it is set again to the same one', () => {
    const store = createDraftStore();
    store.setEngagement('eng-1');
    store.setField(box('b1'), 'content', 'x');
    store.setEngagement('eng-1');
    expect(store.count()).toBe(1);
    store.setEngagement('eng-2');
    expect(store.count()).toBe(0);
  });

  it('clears the drafts of a deleted line item or execution only', () => {
    const store = createDraftStore();
    store.setActiveProgram('prog-1');
    store.setField(box('b1', 'sec-1'), 'content', 'a');
    store.setField(box('b2', 'sec-2'), 'content', 'b');
    store.clearWhere((draft) => draft.sectionId === 'sec-1');
    expect(store.list().map((draft) => draft.boxId)).toEqual(['b2']);
    store.clearWhere((draft) => draft.programId === 'prog-1');
    expect(store.count()).toBe(0);
  });

  it('names the execution that holds drafts', () => {
    const store = createDraftStore();
    expect(store.programWithDrafts()).toBeNull();
    store.setActiveProgram('prog-2');
    store.setField(box('b1'), 'content', 'a');
    store.setActiveProgram('prog-1');
    expect(store.programWithDrafts()).toBe('prog-2');
  });

  it('tells subscribers about changes', () => {
    const store = createDraftStore();
    let calls = 0;
    const stop = store.subscribe(() => {
      calls += 1;
    });
    store.setField(box('b1'), 'content', 'a');
    store.clearAll();
    stop();
    store.setField(box('b1'), 'content', 'a');
    expect(calls).toBe(2);
  });
});

describe('draftSavePayload', () => {
  it('does not save a blank header', () => {
    expect(draftSavePayload({ boxId: 'b', sectionId: null, programId: null, label: '', header: '  ' })).toBeNull();
    expect(draftSavePayload({ boxId: 'b', sectionId: null, programId: null, label: '', header: ' H ', content: '' })).toEqual({ header: 'H', content: '' });
  });
});

describe('saveAllDrafts', () => {
  it('saves every draft and keeps the ones that failed', async () => {
    const store = createDraftStore();
    store.setField(box('b1'), 'content', 'one');
    store.setField(box('b2'), 'content', 'two');
    store.setField(box('b3'), 'content', 'three');
    store.setField(box('b4'), 'content', 'four');
    const saved: string[] = [];
    const problems = await saveAllDrafts(store, async (boxId) => {
      if (boxId === 'b2') return 'failed';
      if (boxId === 'b3') throw new Error('disk full');
      if (boxId === 'b4') return 'missing';
      saved.push(boxId);
      return 'saved';
    });
    expect(saved).toEqual(['b1']);
    expect(problems.map(({ draft, outcome }) => [draft.boxId, outcome])).toEqual([
      ['b2', 'failed'],
      ['b3', 'failed'],
      ['b4', 'missing'],
    ]);
    // A box that no longer exists keeps its text: it is never reported as saved.
    expect(store.list().map((draft) => draft.boxId)).toEqual(['b2', 'b3', 'b4']);
  });
});

describe('updateOutcome', () => {
  it('counts a save only when the database returned the changed row', () => {
    expect(updateOutcome({ data: [{ id: 'b1' }], error: null })).toBe('saved');
    expect(updateOutcome({ data: [], error: null })).toBe('missing');
    expect(updateOutcome({ data: null, error: null })).toBe('missing');
    expect(updateOutcome({ data: [{ id: 'b1' }], error: { message: 'Access denied' } })).toBe('failed');
    expect(updateOutcome(null)).toBe('failed');
  });
});

describe('sameAsSaved', () => {
  const blank = (html: string) => html.replace(/<br\s*\/?>|<\/?div>|\s/gi, '') === '';
  it('treats a cleared editor ("<br>") as the empty saved text', () => {
    expect(sameAsSaved('<br>', '', blank)).toBe(true);
    expect(sameAsSaved('<div><br></div>', '', blank)).toBe(true);
    expect(sameAsSaved('<br>', 'Old text', blank)).toBe(false);
    expect(sameAsSaved('Typed', '', blank)).toBe(false);
    expect(sameAsSaved('Same', 'Same', blank)).toBe(true);
  });
});

describe('draftSectionKey', () => {
  it('lists the line items that hold drafts, once each', () => {
    const store = createDraftStore();
    expect(draftSectionKey(store.getState())).toBe('');
    store.setField(box('b1', 'sec-2'), 'content', 'a');
    store.setField(box('b2', 'sec-1'), 'content', 'b');
    store.setField(box('b3', 'sec-2'), 'content', 'c');
    expect(draftSectionKey(store.getState())).toBe('sec-1|sec-2');
  });
});

describe('wording', () => {
  it('says plainly when a box no longer exists', () => {
    expect(missingBoxMessage(['Procedures'])).toBe(
      'The box "Procedures" no longer exists, so its text cannot be saved. Copy your text before you discard it.'
    );
  });

  it('uses the owner-approved words', () => {
    expect(unsavedTextQuestion(2)).toBe('You have unsaved text in 2 boxes. Save it before you leave?');
    expect(unsavedTextLeaveFact(0)).toBeNull();
    expect(unsavedTextLeaveFact(1)).toBe('You have unsaved text in 1 box in Audit Execution, which will be lost.');
    expect(saveFailureMessage(['Inventories: Procedures'])).toBe('Could not save the box "Inventories: Procedures". Your text is kept.');
    expect(saveFailureMessage(['A', 'B'])).toBe('Could not save these boxes: "A", "B". Your text is kept.');
  });
});

describe('step 2 messages (T-140)', () => {
  it('says a deleted box cannot be saved, without "try again"', () => {
    expect(BOX_GONE_MESSAGE).toBe('This box no longer exists. Copy your text before you discard it.');
  });

  it('says a locked box kept its text', () => {
    expect(lockedBoxMessage(['Inventories: Procedures'])).toBe(
      'The box "Inventories: Procedures" is locked, so its text was not saved. Unlock it to save, or discard the text.'
    );
    expect(lockedBoxMessage(['A', 'B'])).toMatch(/^These boxes are locked/);
  });

  it('gives header and text to copy when both were edited', () => {
    const toText = (html: string) => html.replace(/<[^>]*>/g, '');
    expect(draftTextForCopy({ header: ' Stock count ', content: '<div>Attended</div>' }, toText)).toBe('Header: Stock count\nAttended');
    expect(draftTextForCopy({ content: '<div>Only text</div>' }, toText)).toBe('Only text');
    expect(draftTextForCopy({ header: 'Only header' }, toText)).toBe('Header: Only header');
  });

  it('says what Discard throws away when only text of deleted boxes is left', () => {
    expect(discardLabel(2, 2)).toBe('Discard text of 2 deleted boxes');
    expect(discardLabel(3, 1)).toBe('Discard');
    expect(discardLabel(0, 0)).toBe('Discard');
    expect(goneBoxesNote(0)).toBe('');
    expect(goneBoxesNote(1)).toMatch(/1 of these boxes no longer exists/);
    expect(goneBoxesNote(2)).toMatch(/2 of these boxes no longer exist;/);
  });

  it('keeps a locked box draft after "Save and continue"', async () => {
    const store = createDraftStore();
    store.setField(box('b1'), 'content', 'one');
    store.setField(box('b2'), 'content', 'two');
    const problems = await saveAllDrafts(store, async (boxId) => (boxId === 'b2' ? 'locked' : 'saved'));
    expect(problems.map(({ draft, outcome }) => [draft.boxId, outcome])).toEqual([['b2', 'locked']]);
    expect(store.list().map((draft) => draft.boxId)).toEqual(['b2']);
  });
});
