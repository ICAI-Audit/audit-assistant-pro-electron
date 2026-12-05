import { describe, expect, it } from 'vitest';
import { hitValue, renderedValues, screenValue } from './listModel';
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
