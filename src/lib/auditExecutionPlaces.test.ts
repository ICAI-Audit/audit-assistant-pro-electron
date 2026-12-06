import { describe, expect, it } from 'vitest';
import { boxIdOfNoteTitle, boxNoteRoute, boxSlotSelector, executionRoute, linkedPlacesOf, noteDisplayTitle, notePriorityLabel, noteStatusLabel, placeFromSearch, placeListOf, placeName, positionsByParent, sectionSlotSelector } from './auditExecutionPlaces';
import type { EvidenceLink } from '@/components/evidence/evidenceLinksApi';

describe('executionRoute (T-143: "Used in" and Review Notes open the exact place)', () => {
  it('names the execution, the line item, and the box with its line item', () => {
    expect(executionRoute({ programId: 'p1' })).toBe('/audit-execution?program=p1');
    expect(executionRoute({ programId: 'p1', sectionId: 's1' })).toBe('/audit-execution?program=p1&section=s1');
    expect(executionRoute({ programId: 'p1', sectionId: 's1', boxId: 'b1' })).toBe('/audit-execution?program=p1&section=s1&box=b1');
  });

  it('a box without its line item cannot be opened at the box: the execution opens', () => {
    expect(executionRoute({ programId: 'p1', boxId: 'b1' })).toBe('/audit-execution?program=p1');
  });

  it('encodes what it carries', () => {
    expect(executionRoute({ programId: 'p 1', sectionId: 's&1', boxId: 'b=1' })).toBe('/audit-execution?program=p+1&section=s%261&box=b%3D1');
  });
});

describe('placeFromSearch', () => {
  it('reads the line item and box back from the address', () => {
    expect(placeFromSearch('?program=p1&section=s1&box=b1')).toEqual({ sectionId: 's1', boxId: 'b1' });
    expect(placeFromSearch('?program=p1&section=s1')).toEqual({ sectionId: 's1', boxId: null });
    expect(placeFromSearch(executionRoute({ programId: 'p 1', sectionId: 's&1', boxId: 'b=1' }).split('?')[1])).toEqual({ sectionId: 's&1', boxId: 'b=1' });
  });

  it('names no place without a line item (an execution, a Global Search text landing)', () => {
    expect(placeFromSearch('?program=p1')).toBeNull();
    expect(placeFromSearch('?program=p1&search=cash')).toBeNull();
    expect(placeFromSearch('?program=p1&box=b1')).toBeNull();
    expect(placeFromSearch('')).toBeNull();
  });
});

describe('boxIdOfNoteTitle (Review Notes link back to the box)', () => {
  it('finds the box of a comment raised in Audit Execution', () => {
    expect(boxIdOfNoteTitle('Box: 3f2a9c')).toBe('3f2a9c');
  });

  it('is null for any other note', () => {
    expect(boxIdOfNoteTitle('Cash count not signed')).toBeNull();
    expect(boxIdOfNoteTitle('Box: ')).toBeNull();
    expect(boxIdOfNoteTitle('Box: two words')).toBeNull();
    expect(boxIdOfNoteTitle('About the Box: 3f2a9c')).toBeNull();
    expect(boxIdOfNoteTitle(null)).toBeNull();
  });
});

describe('slot selectors', () => {
  it('select the element the screen marks, and never break on a quote', () => {
    expect(sectionSlotSelector('s1')).toBe('[data-section-slot="s1"]');
    expect(boxSlotSelector('b"1')).toBe('[data-box-slot="b\\"1"]');
  });
});

describe('boxNoteRoute (a note raised from a box opens that box)', () => {
  const boxes = [{ id: 'b1', section_id: 's1' }, { id: 'b2', section_id: 's9' }];
  const sections = [{ id: 's1', audit_program_id: 'p1' }];

  it('gives the same route as "Used in" in the Evidence Vault for that box', () => {
    expect(boxNoteRoute('Box: b1', boxes, sections)).toBe('/audit-execution?program=p1&section=s1&box=b1');
    expect(boxNoteRoute('Box: b1', boxes, sections)).toBe(executionRoute({ programId: 'p1', sectionId: 's1', boxId: 'b1' }));
  });

  it('gives nothing for another note, a deleted box or a box whose line item could not be read', () => {
    expect(boxNoteRoute('Cash count not signed', boxes, sections)).toBeNull();
    expect(boxNoteRoute('Box: gone', boxes, sections)).toBeNull();
    expect(boxNoteRoute('Box: b2', boxes, sections)).toBeNull();
    expect(boxNoteRoute('Box: b1', boxes, [{ id: 's1', audit_program_id: null }])).toBeNull();
  });
});

describe('linkedPlacesOf (template sync: a line item or box holding any link is kept, a missing file too)', () => {
  const present = { fileId: 'f1', missing: false };
  const missing = { fileId: 'missing:7', missing: true };

  it('names each line item and box that holds a link, including one whose Vault file is gone', () => {
    expect(linkedPlacesOf({
      'ae-program:p1': { links: [present] },
      'ae-section:s1': { links: [missing] },
      'ae-section:s2': { links: [] },
      'ae-box:b1': { links: [present, missing] },
      'ae-box:b2': { links: [] },
    })).toEqual([{ section_id: 's1', box_id: null }, { section_id: null, box_id: 'b1' }]);
  });

  it('refuses to answer when a place could not be read, so nothing is removed', () => {
    expect(() => linkedPlacesOf({ 'ae-box:b1': { ok: false, message: 'This could not be done. Try again.' } })).toThrow('This could not be done');
  });
});

const link = (fileId: string): EvidenceLink => ({
  fileId,
  name: `${fileId}.pdf`,
  fileType: null,
  mimeType: null,
  fileSize: null,
  filePath: '',
  missing: false,
  addedBy: null,
  addedAt: null,
  canRemove: true,
});

describe('placeListOf (T-143 follow-up: one call for the whole execution, each place reads its own list)', () => {
  const lists = {
    'ae-box:b1': { links: [link('f1')], locked: false, lockedMessage: null },
    'ae-box:b2': { links: [], locked: true, lockedMessage: 'This box is locked.' },
    'ae-box:b3': { links: [], locked: true, lockedMessage: null },
    'ae-box:b4': { ok: false as const, reason: 'not-found', message: 'This place no longer exists.' },
  };

  it('gives the place its links and its lock words, as the kit does', () => {
    expect(placeListOf({ lists, error: null }, 'ae-box:b1')).toEqual({ links: [link('f1')], loading: false, error: null, lockedMessage: null });
    expect(placeListOf({ lists, error: null }, 'ae-box:b2').lockedMessage).toBe('This box is locked.');
    expect(placeListOf({ lists, error: null }, 'ae-box:b3').lockedMessage).toBe('This is locked.');
  });

  it('is loading before the answer, shows a refusal or a failed call as an error, and a new place as empty', () => {
    expect(placeListOf({ lists: null, error: null }, 'ae-box:b1')).toEqual({ links: [], loading: true, error: null, lockedMessage: null });
    expect(placeListOf({ lists, error: null }, 'ae-box:b4').error).toBe('This place no longer exists.');
    expect(placeListOf({ lists: null, error: 'This could not be done. Try again.' }, 'ae-box:b1').error).toBe('This could not be done. Try again.');
    expect(placeListOf({ lists, error: null }, 'ae-box:new')).toEqual({ links: [], loading: false, error: null, lockedMessage: null });
  });
});

describe('names in words, never an id (T-143 closing wave, D-5)', () => {
  it('a box or line item keeps its own name, or is named by its place', () => {
    expect(placeName('Purpose', 'Box', 3)).toBe('Purpose');
    expect(placeName('  ', 'Box', 3)).toBe('Box 3');
    expect(placeName(null, 'Line item', 2)).toBe('Line item 2');
  });

  it('places count by order, then id, within each parent', () => {
    const rows = [
      { id: 'b3', section_id: 's1', order: 1 },
      { id: 'b2', section_id: 's1', order: 0 },
      { id: 'b1', section_id: 's1', order: 0 },
      { id: 'b9', section_id: 's2', order: 5 },
    ];
    expect([...positionsByParent(rows, 'section_id')]).toEqual([['b1', 1], ['b2', 2], ['b3', 3], ['b9', 1]]);
  });

  it('a box comment is named by its line item and box; never "Box: <id>"', () => {
    expect(noteDisplayTitle({ title: 'Box: 00795075b641716a8a7c4ffa1390d165', box_label: 'Inventory › Purpose' })).toBe('Comment on Inventory › Purpose');
    expect(noteDisplayTitle({ title: 'Box: 00795075b641716a8a7c4ffa1390d165' })).toBe('Comment on a box');
    expect(noteDisplayTitle({ title: 'Bank reconciliation not on file' })).toBe('Bank reconciliation not on file');
  });
});

describe('Review Notes badges in plain words (T-143 closing wave D-6)', () => {
  it('says the status in sentence case; a resolved note is "Cleared", as its tab', () => {
    expect(['open', 'responded', 'resolved', 'cleared'].map(noteStatusLabel)).toEqual(['Open', 'Responded', 'Cleared', 'Cleared']);
    expect(noteStatusLabel(null)).toBe('');
  });

  it('says the priority as "Medium priority"', () => {
    expect(['high', 'medium', 'low'].map(notePriorityLabel)).toEqual(['High priority', 'Medium priority', 'Low priority']);
    expect(notePriorityLabel('')).toBe('');
  });
});
