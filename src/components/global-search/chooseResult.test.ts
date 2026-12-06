import { describe, expect, it, vi } from 'vitest';
import { chooseResult } from './chooseResult';
import type { SearchHit } from './types';

const hit: SearchHit = {
  kind: 'file',
  id: 'f1',
  name: 'Bank statement.pdf',
  source: 'evidence',
  clientId: 'c1',
  clientName: 'ABC Ltd',
  engagementId: 'e1',
  engagementName: 'Audit 2025-26',
  financialYear: '2025-26',
  snippet: '',
  programId: null,
  clauseKey: null,
};

const engagements = [{ id: 'e1', name: 'one' }, { id: 'e2', name: 'two' }];

const setup = (over: { hit?: SearchHit; currentEngagementId?: string | null; accept?: boolean; list?: typeof engagements; route?: string } = {}) => {
  const setCurrentEngagement = vi.fn(async () => over.accept ?? true);
  const navigate = vi.fn();
  const run = () =>
    chooseResult({
      hit: over.hit ?? hit,
      typed: 'bank',
      engagements: over.list ?? engagements,
      currentEngagementId: over.currentEngagementId === undefined ? 'e1' : over.currentEngagementId,
      currentClientId: 'c1',
      setCurrentEngagement,
      navigate,
      route: over.route,
    });
  return { run, setCurrentEngagement, navigate };
};

describe('chooseResult', () => {
  it('navigates without switching when already in the assignment', async () => {
    const t = setup();
    expect(await t.run()).toBe('opened');
    expect(t.setCurrentEngagement).not.toHaveBeenCalled();
    expect(t.navigate).toHaveBeenCalledWith('/evidence?search=Bank%20statement.pdf');
  });

  it('passes the typed text to a note route', async () => {
    const t = setup({ hit: { ...hit, kind: 'note', source: 'review-note' } });
    expect(await t.run()).toBe('opened');
    expect(t.navigate).toHaveBeenCalledWith('/review-notes?search=bank');
  });

  it('switches first for a note in another assignment, then opens its route', async () => {
    const t = setup({ hit: { ...hit, kind: 'note', source: 'risk' }, currentEngagementId: 'e2' });
    expect(await t.run()).toBe('opened');
    expect(t.setCurrentEngagement).toHaveBeenCalledWith(engagements[0]);
    expect(t.navigate).toHaveBeenCalledWith('/risks?search=bank');
    expect(t.setCurrentEngagement.mock.invocationCallOrder[0]).toBeLessThan(t.navigate.mock.invocationCallOrder[0]);
  });

  it('switches to the hit assignment, then navigates', async () => {
    const t = setup({ currentEngagementId: 'e2' });
    expect(await t.run()).toBe('opened');
    expect(t.setCurrentEngagement).toHaveBeenCalledWith(engagements[0]);
    expect(t.setCurrentEngagement.mock.invocationCallOrder[0]).toBeLessThan(t.navigate.mock.invocationCallOrder[0]);
  });

  it('stays put when the switch is refused', async () => {
    const t = setup({ currentEngagementId: 'e2', accept: false });
    expect(await t.run()).toBe('stayed');
    expect(t.navigate).not.toHaveBeenCalled();
  });

  it('is unavailable when the assignment is not in the list', async () => {
    const t = setup({ currentEngagementId: 'e2', list: [engagements[1]] });
    expect(await t.run()).toBe('unavailable');
    expect(t.setCurrentEngagement).not.toHaveBeenCalled();
    expect(t.navigate).not.toHaveBeenCalled();
  });

  it('is unavailable when the hit has no assignment id', async () => {
    const t = setup({ hit: { ...hit, engagementId: null }, currentEngagementId: 'e2' });
    expect(await t.run()).toBe('unavailable');
    expect(t.navigate).not.toHaveBeenCalled();
  });
});

describe('chooseResult: a place a Vault file is used (T-141 step 15)', () => {
  it('opens the place, switching to its assignment first', async () => {
    const t = setup({ currentEngagementId: 'e2', route: '/review-notes?search=Bank' });
    expect(await t.run()).toBe('opened');
    expect(t.setCurrentEngagement).toHaveBeenCalledWith(engagements[0]);
    expect(t.navigate).toHaveBeenCalledWith('/review-notes?search=Bank');
  });
});
