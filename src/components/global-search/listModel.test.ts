import { describe, expect, it } from 'vitest';
import { hitValue, renderedValues, screenValue, placeRowText, placeRowValue } from './listModel';
import { SCREENS } from './searchModel';
import type { SearchHit } from './types';

const hit = (id: string, over: Partial<SearchHit> = {}): SearchHit => ({
  kind: 'file', id, name: 'n', source: 'evidence', clientId: 'c', clientName: 'C', engagementId: 'e', engagementName: 'E', financialYear: null, snippet: '', programId: null, clauseKey: null, ...over,
});

describe('renderedValues', () => {
  it('lists files, notes, assignments, then screens, so the first is the top row', () => {
    const a = hit('a1', { kind: 'assignment', source: null });
    const n = hit('n1', { kind: 'note', source: 'risk' });
    const values = renderedValues([hit('f1'), hit('f2')], [n], [a], [SCREENS[0]]);
    expect(values).toEqual([hitValue(hit('f1')), hitValue(hit('f2')), hitValue(n), hitValue(a), screenValue(SCREENS[0])]);
    expect(hitValue(n)).toBe('note:risk:n1');
    expect(values[0]).toBe('file:evidence:f1');
  });
  it('puts a screen first when nothing else was found', () => {
    expect(renderedValues([], [], [], [SCREENS[1]])[0]).toBe(screenValue(SCREENS[1]));
  });
  it('is empty when there is nothing', () => {
    expect(renderedValues([], [], [], [])).toEqual([]);
  });
});

describe('a Vault file with the places it is used (T-141 step 15)', () => {
  const use = { kind: 'tax-clause', id: 'r1', module: 'Tax Audit', label: 'Clause 21(a)', route: '/tax-audit?clause=clause_21a' };
  it('lists each place right under its file, in order', () => {
    const f = hit('f1', { uses: [use] });
    expect(renderedValues([f, hit('f2')], [], [], [])).toEqual(['file:evidence:f1', 'use:f1:tax-clause:r1', 'file:evidence:f2']);
    expect(placeRowValue(f, use)).toBe('use:f1:tax-clause:r1');
  });
  it('names the place as the Vault "Used in" column does', () => {
    expect(placeRowText(use)).toBe('Used in Tax Audit · Clause 21(a)');
    expect(placeRowText({ ...use, label: '' })).toBe('Used in Tax Audit');
  });
});
