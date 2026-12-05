// The two binding rules of the kit, against a fake evidence-links service:
// a delete always asks first and deletes only the places shown; a list only ever shows the newest answer.
import { describe, expect, it, vi } from 'vitest';
import {
  beginDelete,
  confirmDelete,
  createLatestGuard,
  latestOnly,
  PLACES_CHANGED_TEXT,
  refusalText,
  type DeleteApi,
} from './evidenceFlows';
import { evidenceUseKey, type EvidenceUse } from './evidenceLinksApi';

const use = (id: string, over: Partial<EvidenceUse> = {}): EvidenceUse => ({
  kind: 'ae-box',
  id,
  module: 'Audit Execution',
  label: `Trade receivables · Box ${id}`,
  route: `/audit-execution?box=${id}`,
  locked: false,
  ...over,
});

/**
 * A fake service that behaves like the contract: deleteCheck changes nothing; deleteFile deletes only when the
 * current uses equal the keys shown. `uses` can be changed between calls to play another user or window.
 */
function fakeService(initial: EvidenceUse[], refusal?: { reason: string; message: string; uses?: EvidenceUse[] }) {
  const state = { uses: initial.slice(), deleted: false };
  const api: DeleteApi = {
    deleteCheck: vi.fn(async () => (refusal ? { ok: false as const, ...refusal } : { ok: true as const, uses: state.uses.slice() })),
    deleteFile: vi.fn(async (_fileId: string, shownUses: string[]) => {
      if (refusal) return { ok: false as const, ...refusal };
      const now = state.uses.map(evidenceUseKey).sort();
      const shown = [...shownUses].sort();
      if (now.length !== shown.length || now.some((key, i) => key !== shown[i])) {
        return { ok: false as const, reason: 'in-use', message: 'In use.', uses: state.uses.slice() };
      }
      state.deleted = true;
      state.uses = [];
      return { ok: true as const, deleted: true as const };
    }),
  };
  return { api, state };
}

describe('delete: the check never deletes and always leads to a question or a refusal', () => {
  it('a file used nowhere: the plain question, nothing deleted yet', async () => {
    const { api, state } = fakeService([]);
    expect(await beginDelete(api, 'f1')).toEqual({ kind: 'ask', uses: [], changed: false });
    expect(api.deleteFile).not.toHaveBeenCalled();
    expect(state.deleted).toBe(false);
  });

  it('a file in use: the question lists the places, nothing deleted yet', async () => {
    const { api, state } = fakeService([use('b1'), use('b2')]);
    const step = await beginDelete(api, 'f1');
    expect(step).toEqual({ kind: 'ask', uses: [use('b1'), use('b2')], changed: false });
    expect(api.deleteFile).not.toHaveBeenCalled();
    expect(state.deleted).toBe(false);
  });

  it.each(['role', 'sealed', 'not-found', 'no-access', 'failed', 'something-new'])('a refusal (%s): the message only, no question', async (reason) => {
    const { api } = fakeService([use('b1')], { reason, message: `Refused: ${reason}.` });
    expect(await beginDelete(api, 'f1')).toEqual({ kind: 'refused', message: `Refused: ${reason}.` });
    expect(api.deleteFile).not.toHaveBeenCalled();
  });

  it("a place that takes no change: the service's words, which name each place with its own reason", async () => {
    const message = 'This file cannot be deleted yet. Review Notes · Bank confirmation: this review note is cleared. Its files can be changed again once it is reopened.';
    const { api } = fakeService([], {
      reason: 'locked-use',
      message,
      uses: [use('b1'), use('c1', { kind: 'review-note', module: 'Review Notes', label: 'Bank confirmation', locked: true })],
    });
    expect(await beginDelete(api, 'f1')).toEqual({ kind: 'refused', message });
    expect(message).not.toMatch(/locked/i);
  });
});

describe('delete: Delete removes exactly what was shown, else asks again', () => {
  it('unchanged places: deleted, with the keys that were shown', async () => {
    const { api, state } = fakeService([use('b1'), use('b2')]);
    const asked = await beginDelete(api, 'f1');
    if (asked.kind !== 'ask') throw new Error('expected a question');
    expect(await confirmDelete(api, 'f1', asked.uses)).toEqual({ kind: 'deleted' });
    expect(api.deleteFile).toHaveBeenCalledWith('f1', ['ae-box:b1', 'ae-box:b2']);
    expect(state.deleted).toBe(true);
  });

  it('unused file: deleted with an empty list of shown places', async () => {
    const { api, state } = fakeService([]);
    const asked = await beginDelete(api, 'f1');
    if (asked.kind !== 'ask') throw new Error('expected a question');
    expect(await confirmDelete(api, 'f1', asked.uses)).toEqual({ kind: 'deleted' });
    expect(api.deleteFile).toHaveBeenCalledWith('f1', []);
    expect(state.deleted).toBe(true);
  });

  it('C-1: the last link removed elsewhere after the check: still asked, and Delete then asks again (the places changed)', async () => {
    const { api, state } = fakeService([use('b1')]);
    const asked = await beginDelete(api, 'f1');
    expect(asked).toMatchObject({ kind: 'ask', uses: [use('b1')] });
    state.uses = []; // another window removes the link while the question is open
    expect(state.deleted).toBe(false);
    if (asked.kind !== 'ask') throw new Error('expected a question');
    const again = await confirmDelete(api, 'f1', asked.uses);
    expect(again).toEqual({ kind: 'ask', uses: [], changed: true });
    expect(state.deleted).toBe(false);
    // the user agrees to the new (plain) question
    if (again.kind !== 'ask') throw new Error('expected a question');
    expect(await confirmDelete(api, 'f1', again.uses)).toEqual({ kind: 'deleted' });
    expect(state.deleted).toBe(true);
  });

  it('C-2: a place added after the question: nothing deleted, asked again with the new list', async () => {
    const { api, state } = fakeService([use('b1')]);
    const asked = await beginDelete(api, 'f1');
    if (asked.kind !== 'ask') throw new Error('expected a question');
    state.uses.push(use('b2')); // another user links the file meanwhile
    const again = await confirmDelete(api, 'f1', asked.uses);
    expect(again).toEqual({ kind: 'ask', uses: [use('b1'), use('b2')], changed: true });
    expect(state.deleted).toBe(false);
    if (again.kind !== 'ask') throw new Error('expected a question');
    expect(await confirmDelete(api, 'f1', again.uses)).toEqual({ kind: 'deleted' });
    expect(api.deleteFile).toHaveBeenLastCalledWith('f1', ['ae-box:b1', 'ae-box:b2']);
  });

  it('a plain question answered while a place was added: asked again with the place', async () => {
    const { api, state } = fakeService([]);
    const asked = await beginDelete(api, 'f1');
    if (asked.kind !== 'ask') throw new Error('expected a question');
    state.uses.push(use('b9'));
    expect(await confirmDelete(api, 'f1', asked.uses)).toEqual({ kind: 'ask', uses: [use('b9')], changed: true });
    expect(state.deleted).toBe(false);
  });

  it('a refusal on Delete (for example the file was sealed meanwhile): the message only', async () => {
    const api: DeleteApi = {
      deleteCheck: async () => ({ ok: true, uses: [] }),
      deleteFile: async () => ({ ok: false, reason: 'sealed', message: 'This file is approved and cannot be deleted.' }),
    };
    expect(await confirmDelete(api, 'f1', [])).toEqual({ kind: 'refused', message: 'This file is approved and cannot be deleted.' });
  });

  it('has the words for a changed list', () => {
    expect(PLACES_CHANGED_TEXT).toBe('The places this file is used in have changed.');
    expect(refusalText({ ok: false, reason: 'role', message: 'Only a Manager can delete files.' })).toBe('Only a Manager can delete files.');
  });
});

describe('latest answer only', () => {
  const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return { promise, resolve };
  };

  it('an older answer that arrives after a newer one is dropped', async () => {
    const guard = createLatestGuard();
    const first = deferred<string>();
    const second = deferred<string>();
    const a = latestOnly(guard, () => first.promise);
    const b = latestOnly(guard, () => second.promise);
    second.resolve('box 2');
    first.resolve('box 1');
    expect(await b).toEqual({ current: true, value: 'box 2' });
    expect(await a).toEqual({ current: false });
  });

  it('an answer for a place the screen has left is dropped', async () => {
    let place = 'box-1';
    const guard = createLatestGuard();
    const answer = deferred<string>();
    const pending = latestOnly(guard, () => answer.promise, () => place === 'box-1');
    place = 'box-2';
    answer.resolve('files of box 1');
    expect(await pending).toEqual({ current: false });
  });

  it('invalidate drops every answer still on its way (unmount, place change)', async () => {
    const guard = createLatestGuard();
    const answer = deferred<number>();
    const pending = latestOnly(guard, () => answer.promise);
    guard.invalidate();
    answer.resolve(1);
    expect(await pending).toEqual({ current: false });
  });

  it('a single request is used', async () => {
    const guard = createLatestGuard();
    expect(await latestOnly(guard, async () => 'only')).toEqual({ current: true, value: 'only' });
  });
});
