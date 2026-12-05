import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUSY_MESSAGE,
  GENERIC_FAILURE_MESSAGE,
  PERMISSION_MESSAGE,
  attachProblemMessage,
  isApplicable,
  orderChanges,
  saveOrder,
  failedRenameAction,
  attachedPathsAt,
  auditExecutionErrorText,
  canDeleteInAuditExecution,
  canDeleteReviewNotes,
  cleanName,
  completionTotals,
  deleteQuestion,
  splitLockedSections,
  isLockedValue,
  isPermissionError,
  lockedSkipNote,
  sameMetrics,
  sectionsSafeToRemove,
  swapInOrder,
  visibleNeighbour,
  type SectionMetrics,
  CLOSED_MESSAGE,
  boxChangedElsewhere,
  canUnlockBox,
  changedElsewhereAction,
  exportFileName,
  isClosedAssignmentError,
  refreshKeepingDrafts,
} from './auditExecutionRules';
import { isBlankHtml } from './auditExecutionImport';

describe('fix round 5 rules', () => {
  it('the changed-elsewhere question: only its two buttons act; everything else keeps the text unsaved', () => {
    expect(changedElsewhereAction(true)).toBe('save-mine');
    expect(changedElsewhereAction('alternative')).toBe('load-saved');
    // "Not now", Enter on the focused default, Escape, closing, or the box going away.
    expect(changedElsewhereAction(false)).toBe('keep-draft');
  });

  it('compares the stored box with what the text began from, not with a later re-read', () => {
    const began = { content: '<p>Old</p>', header: 'Purpose' };
    const reReadOnScreen = { content: '<p>Window two</p>', header: 'Purpose' };
    const stored = { content: '<p>Window two</p>', header: 'Purpose' };
    expect(boxChangedElsewhere(reReadOnScreen, stored, { content: 'Mine' })).toBe(false); // the old, hidden miss
    expect(boxChangedElsewhere(began, stored, { content: 'Mine' })).toBe(true);
    // A name saved with outer spaces trimmed is the same name.
    expect(boxChangedElsewhere({ header: ' Aim ' }, { header: 'Aim' }, { header: 'New' })).toBe(false);
  });

  it('unlock: a Senior or Staff user, or no role at all, may not unlock', () => {
    expect(canUnlockBox('senior')).toBe(false);
    expect(canUnlockBox('staff')).toBe(false);
    expect(canUnlockBox(undefined)).toBe(false);
    expect(canUnlockBox('manager')).toBe(true);
  });
});

describe('fix round 4 rules', () => {
  it('boxChangedElsewhere: a save is stopped only when a field being saved was changed in the database', () => {
    const loaded = { content: '<p>Old</p>', header: 'Purpose' };
    expect(boxChangedElsewhere(loaded, { content: '<p>Old</p>', header: 'Purpose' }, { content: 'Mine', header: 'Purpose' })).toBe(false);
    expect(boxChangedElsewhere(loaded, { content: '<p>Window two</p>', header: 'Purpose' }, { content: 'Mine' })).toBe(true);
    // Renamed elsewhere: matters only when this save writes the name too.
    expect(boxChangedElsewhere(loaded, { content: '<p>Old</p>', header: 'Aim' }, { content: 'Mine' })).toBe(false);
    expect(boxChangedElsewhere(loaded, { content: '<p>Old</p>', header: 'Aim' }, { content: 'Mine', header: 'Purpose' })).toBe(true);
    // An empty box reads as '' whether stored as null or ''.
    expect(boxChangedElsewhere({ content: null }, { content: '' }, { content: 'Mine' })).toBe(false);
  });

  it('refreshKeepingDrafts: boxes with unsaved text keep the row this window read; the rest show what is stored', () => {
    const previous = [{ id: 'a', content: 'old a' }, { id: 'b', content: 'old b' }];
    const fresh = [{ id: 'a', content: 'new a' }, { id: 'b', content: 'new b' }, { id: 'c', content: 'c' }];
    expect(refreshKeepingDrafts(fresh, previous, (id) => id === 'b')).toEqual([
      { id: 'a', content: 'new a' },
      { id: 'b', content: 'old b' },
      { id: 'c', content: 'c' },
    ]);
    // A row that did not change keeps its object (nothing is drawn again).
    const kept = refreshKeepingDrafts([{ id: 'a', content: 'old a' }], previous, () => false);
    expect(kept[0]).toBe(previous[0]);
  });

  it('canUnlockBox: Manager and above only', () => {
    expect(['manager', 'partner', 'admin'].every(canUnlockBox)).toBe(true);
    expect(['senior', 'staff', null, undefined].some(canUnlockBox)).toBe(false);
  });

  it('exportFileName: one rule for the execution and box exports', () => {
    expect(exportFileName(['Year-end statutory audit'])).toBe('Year_end_statutory_audit');
    expect(exportFileName(['Year-end statutory audit', 'Property, Plant and Equipment', 'Purpose'])).toBe(
      'Year_end_statutory_audit_Property_Plant_and_Equipment_Purpose'
    );
    expect(exportFileName(['', null, '***'])).toBe('Audit_Execution');
  });

  it('a closed assignment is said in plain words', () => {
    const refusal = new Error('Technical error: This assignment is closed. A Manager, Partner or Admin must reopen it before anything can be changed.');
    expect(isClosedAssignmentError(refusal)).toBe(true);
    expect(auditExecutionErrorText(refusal, () => 'x')).toBe(CLOSED_MESSAGE);
    expect(isClosedAssignmentError(new Error('database is locked'))).toBe(false);
  });
});

describe('isLockedValue', () => {
  it('reads SQLite 1/0 and the older true/false forms', () => {
    expect(isLockedValue(1)).toBe(true);
    expect(isLockedValue(0)).toBe(false);
    expect(isLockedValue(true)).toBe(true);
    expect(isLockedValue(false)).toBe(false);
    expect(isLockedValue('1')).toBe(true);
    expect(isLockedValue('true')).toBe(true);
    expect(isLockedValue('0')).toBe(false);
    expect(isLockedValue(null)).toBe(false);
    expect(isLockedValue(undefined)).toBe(false);
  });
});

describe('permission', () => {
  it('lets only partners and admins delete, as the main process does', () => {
    expect(canDeleteInAuditExecution('partner')).toBe(true);
    expect(canDeleteInAuditExecution('admin')).toBe(true);
    for (const role of ['manager', 'senior', 'staff', 'viewer', 'user', null, undefined]) {
      expect(canDeleteInAuditExecution(role)).toBe(false);
    }
  });

  it('shows a refusal in plain words, never naming a table', () => {
    const refusal = new Error('Access denied for delete on audit_programs_new.');
    expect(isPermissionError(refusal)).toBe(true);
    const text = auditExecutionErrorText(refusal, () => 'fallback');
    expect(text).toBe(PERMISSION_MESSAGE);
    expect(text).not.toMatch(/audit_/);
    expect(auditExecutionErrorText(new Error('disk full'), () => 'Something went wrong.')).toBe('Something went wrong.');
  });

  it('never shows database wording (fix round 1, A3)', () => {
    const passThrough = (error: unknown) => (error as Error).message;
    const insert = new Error('Cannot insert a row outside the authenticated user’s access.');
    expect(isPermissionError(insert)).toBe(true);
    expect(auditExecutionErrorText(insert, passThrough)).toBe(PERMISSION_MESSAGE);
    expect(auditExecutionErrorText(new Error('SQLITE_BUSY: database is locked'), passThrough)).toBe(BUSY_MESSAGE);
    expect(auditExecutionErrorText(new Error('NOT NULL constraint failed: audit_program_boxes.header'), passThrough)).toBe(
      GENERIC_FAILURE_MESSAGE
    );
    expect(auditExecutionErrorText(new Error('The box is locked.'), passThrough)).toBe('The box is locked.');
  });
});

describe('isApplicable (M9)', () => {
  it('marks a line item not applicable only on an explicit no', () => {
    for (const no of [0, false, '0', 'false']) expect(isApplicable(no)).toBe(false);
    for (const yes of [1, true, '1', 'true', null, undefined]) expect(isApplicable(yes)).toBe(true);
  });

  it('agrees with the totals', () => {
    const metrics = {
      a: { total: 2, complete: 1, statusCounts: { complete: 1, 'not-commenced': 1 }, filteredCount: 2 },
      b: { total: 3, complete: 0, statusCounts: { 'not-commenced': 3 }, filteredCount: 3 },
    } as unknown as Record<string, SectionMetrics>;
    const sections = [
      { id: 'a', is_applicable: null },
      { id: 'b', is_applicable: '0' },
    ];
    expect(sections.map((section) => isApplicable(section.is_applicable))).toEqual([true, false]);
    expect(completionTotals(metrics, sections).total).toBe(2);
  });
});

describe('failedRenameAction (fix round 3, review R2-I1)', () => {
  it('opens the failed name again when no rename is open', () => {
    expect(failedRenameAction(null)).toBe('reopen');
  });
  it('leaves a rename started meanwhile alone, also of the same line item, and tells instead', () => {
    expect(failedRenameAction('other-line-item')).toBe('tell');
    expect(failedRenameAction('same-line-item')).toBe('tell');
  });
});

describe('saveOrder (fix round 2, review I-1)', () => {
  /** A fake database: `fail(id, order)` says which writes go wrong; every write is recorded. */
  const fakeDb = (fail: (id: string, order: number) => 'error' | 'throw' | null) => {
    const writes: string[] = [];
    const db = {
      from: () => ({
        update: ({ order }: { order: number }) => ({
          eq: (_column: 'id', id: string) => ({
            execute: async () => {
              writes.push(`${id}=${order}`);
              const how = fail(id, order);
              if (how === 'throw') throw new Error('SQLITE_BUSY: database is locked');
              return how === 'error' ? { error: { message: 'refused' } } : { error: null };
            },
          }),
        }),
      }),
    };
    return { db, writes };
  };
  const swap = [
    { id: 'a', from: 0, to: 1 },
    { id: 'b', from: 1, to: 0 },
  ];
  afterEach(() => vi.restoreAllMocks());
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

  it('saves every place when all writes succeed', async () => {
    const { db, writes } = fakeDb(() => null);
    expect(await saveOrder(db, 'audit_program_boxes', swap)).toBe('saved');
    expect(writes).toEqual(['a=1', 'b=0']);
  });

  it('puts back what was written when a later write fails', async () => {
    quiet();
    const { db, writes } = fakeDb((id) => (id === 'b' ? 'error' : null));
    expect(await saveOrder(db, 'audit_program_boxes', swap)).toBe('reverted');
    expect(writes).toEqual(['a=1', 'b=0', 'a=0']);
  });

  it('is unknown when the put-back fails too, whether it returns an error or throws', async () => {
    quiet();
    const returned = fakeDb((id, order) => (id === 'b' || (id === 'a' && order === 0) ? 'error' : null));
    expect(await saveOrder(returned.db, 'audit_program_sections', swap)).toBe('unknown');
    const thrown = fakeDb((id, order) => (id === 'b' ? 'error' : id === 'a' && order === 0 ? 'throw' : null));
    expect(await saveOrder(thrown.db, 'audit_program_sections', swap)).toBe('unknown');
  });
});

describe('orderChanges (fix round 1, A4)', () => {
  it('lists only the rows whose place changed, with old and new place', () => {
    const rows = [
      { id: 'a', order: 0 },
      { id: 'b', order: 1 },
      { id: 'c', order: 2 },
    ];
    expect(orderChanges([rows[1], rows[0], rows[2]])).toEqual([
      { id: 'b', from: 1, to: 0 },
      { id: 'a', from: 0, to: 1 },
    ]);
    expect(orderChanges(rows)).toEqual([]);
  });
});

describe('sectionsSafeToRemove (template sync, finding 17)', () => {
  const base = {
    candidateSectionIds: ['s1', 's2', 's3', 's4', 's5', 's6', 's7'],
    boxes: [
      { id: 'b1', section_id: 's1', content: '' },
      { id: 'b1b', section_id: 's1', content: '<div><br></div>' },
      { id: 'b2', section_id: 's2', content: '<div>Physical count attended</div>' },
      { id: 'b3', section_id: 's3', content: '', locked: 1 },
      { id: 'b4', section_id: 's4', content: '' },
      { id: 'b5', section_id: 's5', content: '' },
      { id: 'b6', section_id: 's6', content: '' },
      { id: 'b7', section_id: 's7', content: '<img src="x">' },
    ],
    attachments: [
      { section_id: 's4', box_id: 'b4' },
      { section_id: 's5', box_id: null },
    ],
    draftSectionIds: new Set(['s6']),
    draftBoxIds: new Set(['b6']),
    canDelete: true,
    hasContent: (content: string | null) => !isBlankHtml(content),
  };

  it('removes only a line item that holds nothing of the user', () => {
    expect([...sectionsSafeToRemove(base)]).toEqual(['s1']);
  });

  it('keeps text, locks, attachments, unsaved text and images', () => {
    const safe = sectionsSafeToRemove(base);
    for (const kept of ['s2', 's3', 's4', 's5', 's6', 's7']) expect(safe.has(kept)).toBe(false);
  });

  it('keeps a locked line item', () => {
    expect(sectionsSafeToRemove({ ...base, lockedSectionIds: new Set(['s1']) }).size).toBe(0);
  });

  it('removes nothing for a user who may not delete', () => {
    expect(sectionsSafeToRemove({ ...base, canDelete: false }).size).toBe(0);
  });

  it('keeps a line item marked not applicable, a changed status, a commented box, an added or renamed box', () => {
    const one = (box: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      sectionsSafeToRemove({
        ...base,
        candidateSectionIds: ['z'],
        boxes: [{ id: 'bz', section_id: 'z', content: '', header: 'Purpose', status: 'not-commenced', ...box }],
        standardHeaders: ['Purpose', 'Procedure'],
        normalize: (header: string) => (header === 'Old purpose' ? 'Purpose' : header.trim()),
        ...extra,
      }).size;
    expect(one({})).toBe(1); // nothing of the user's: removable
    expect(one({ header: 'Old purpose' })).toBe(1); // a legacy name is still the template box
    expect(one({}, { notApplicableSectionIds: new Set(['z']) })).toBe(0);
    expect(one({ status: 'in-progress' })).toBe(0);
    expect(one({}, { commentedBoxIds: new Set(['bz']) })).toBe(0);
    expect(one({ header: 'Site visit' })).toBe(0);
  });

  it('keeps the legacy "0" content, which is not blank text', () => {
    const safe = sectionsSafeToRemove({
      ...base,
      candidateSectionIds: ['z'],
      boxes: [{ id: 'bz', section_id: 'z', content: '0' }],
    });
    expect(safe.size).toBe(0);
  });
});

describe('completionTotals (finding 15)', () => {
  const metrics = (total: number, complete: number): SectionMetrics => ({
    total,
    complete,
    statusCounts: { complete },
    filteredCount: total,
  });

  it('leaves out line items marked not applicable (0, false or "0")', () => {
    const totals = completionTotals(
      { a: metrics(6, 3), b: metrics(6, 0), c: metrics(4, 4), d: metrics(2, 0) },
      [
        { id: 'a', is_applicable: 1 },
        { id: 'b', is_applicable: 0 },
        { id: 'c', is_applicable: true },
        { id: 'd', is_applicable: '0' },
      ]
    );
    expect(totals).toEqual({ total: 10, complete: 7, percentage: 70 });
  });

  it('is zero when there is nothing to count', () => {
    expect(completionTotals({}, [])).toEqual({ total: 0, complete: 0, percentage: 0 });
  });
});

describe('sameMetrics (finding 16)', () => {
  it('is true only when every count is the same', () => {
    const a: SectionMetrics = { total: 3, complete: 1, statusCounts: { complete: 1, review: 2 }, filteredCount: 3 };
    expect(sameMetrics(a, { ...a, statusCounts: { ...a.statusCounts } })).toBe(true);
    expect(sameMetrics(a, { ...a, statusCounts: { complete: 1, review: 2, 'in-progress': 0 } })).toBe(true);
    expect(sameMetrics(a, { ...a, complete: 2 })).toBe(false);
    expect(sameMetrics(a, { ...a, statusCounts: { complete: 1, review: 1 } })).toBe(false);
    expect(sameMetrics(undefined, a)).toBe(false);
  });
});

describe('moves on what the user sees (finding 19)', () => {
  it('finds the visible neighbour', () => {
    expect(visibleNeighbour(['a', 'c', 'e'], 'c', 'up')).toBe('a');
    expect(visibleNeighbour(['a', 'c', 'e'], 'c', 'down')).toBe('e');
    expect(visibleNeighbour(['a', 'c', 'e'], 'a', 'up')).toBeNull();
    expect(visibleNeighbour(['a', 'c', 'e'], 'e', 'down')).toBeNull();
    expect(visibleNeighbour(['a'], 'b', 'up')).toBeNull();
  });

  it('swaps the two and leaves hidden items in their places', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
    expect(swapInOrder(items, 'c', 'a').map((item) => item.id)).toEqual(['c', 'b', 'a', 'd', 'e']);
    expect(swapInOrder(items, 'c', 'zz').map((item) => item.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('splitLockedSections (round 2, minors 4 and 5)', () => {
  it('keeps a locked line item and one holding a locked box', () => {
    expect(
      splitLockedSections(
        ['a', 'b', 'c'],
        [{ id: 'a', locked: 1 }, { id: 'b', locked: 0 }, { id: 'c', locked: 0 }],
        [{ section_id: 'b', locked: 1 }, { section_id: 'c', locked: 0 }]
      )
    ).toEqual({ toDelete: ['c'], locked: ['a', 'b'] });
  });

  it('says in the question how many locked line items are kept', () => {
    // Fix round 4 (4): a kept line item may itself be open but hold a locked box, so the words say both.
    expect(deleteQuestion('sections', { count: 3, kept: 1 }).description).toMatch(
      /1 line item that is locked or holds a locked box will be kept\.$/
    );
    expect(deleteQuestion('sections', { count: 3, kept: 2 }).description).toMatch(
      /2 line items that are locked or hold a locked box will be kept\.$/
    );
  });
});

describe('review comment delete (round 1, I2)', () => {
  it('is for managers and above, as MANAGER_DELETE_TABLES says', () => {
    for (const role of ['manager', 'partner', 'admin']) expect(canDeleteReviewNotes(role)).toBe(true);
    for (const role of ['senior', 'staff', 'viewer', 'user', null]) expect(canDeleteReviewNotes(role)).toBe(false);
  });
});

describe('messages', () => {
  it('says how many locked boxes and line items were skipped', () => {
    expect(lockedSkipNote(0, 0)).toBe('');
    expect(lockedSkipNote(2)).toBe('2 locked boxes skipped.');
    expect(lockedSkipNote(2, 1)).toBe('2 locked boxes and 1 locked line item skipped.');
  });

  it('asks before each delete, saying what is removed', () => {
    const box = deleteQuestion('box');
    expect(box.title).toBe('Delete this box?');
    expect(box.description).toBe('Its text and its links to evidence will be removed. Files stay in the Evidence Vault.');
    expect(box.confirm).toBe('Delete');
    expect(box.cancel).toBe('Cancel');
    expect(deleteQuestion('box', { unsaved: true }).description).toMatch(/Its unsaved text will be lost\.$/);
    expect(deleteQuestion('execution').description).toMatch(/all its line items, boxes and links to evidence/i);
    expect(deleteQuestion('sections', { count: 3 }).title).toBe('Delete 3 line items?');
    // T-140 step 3 fix round 1: one line item is singular throughout.
    const one = deleteQuestion('sections', { count: 1, unsaved: true });
    expect(one.title).toBe('Delete 1 line item?');
    expect(one.description).toMatch(/^All its boxes, their text and its links to evidence will be removed./);
    expect(one.description).toMatch(/Unsaved text in its boxes will be lost.$/);
    expect(deleteQuestion('sections', { count: 2, unsaved: true }).description).toMatch(/^All their boxes.*Unsaved text in their boxes will be lost.$/);
    expect(deleteQuestion('attachment').description).toMatch(/file stays in the Evidence Vault/);
  });

  it('says when not every file could be attached', () => {
    expect(attachProblemMessage({ attached: 2, failed: 0 })).toBeNull();
    expect(attachProblemMessage({ attached: 1, failed: 2 })).toMatch(/1 file attached; 2 could not be attached/);
    expect(attachProblemMessage({ attached: 0, failed: 1 })).toMatch(/could not be attached/);
  });

  it('trims a typed name and refuses a blank one', () => {
    expect(cleanName('  Stock  ')).toBe('Stock');
    expect(cleanName('   ')).toBeNull();
  });
});

describe('attachedPathsAt (finding 20)', () => {
  const attachments = [
    { file_path: 'p/exec.pdf', section_id: null, box_id: null },
    { file_path: 'p/line.pdf', section_id: 's1', box_id: null },
    { file_path: 'p/box.pdf', section_id: 's1', box_id: 'b1' },
  ];

  it('gives the files already attached at that place only', () => {
    expect([...attachedPathsAt(attachments, 'program', null)]).toEqual(['p/exec.pdf']);
    expect([...attachedPathsAt(attachments, 'section', 's1')]).toEqual(['p/line.pdf']);
    expect([...attachedPathsAt(attachments, 'box', 'b1')]).toEqual(['p/box.pdf']);
    expect(attachedPathsAt(attachments, 'box', 'b2').size).toBe(0);
  });
});
