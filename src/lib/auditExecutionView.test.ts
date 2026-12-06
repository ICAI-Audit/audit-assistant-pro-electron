import { describe, expect, it } from 'vitest';
import { attachDialogTitle, percentDone, rowProgress } from './auditExecutionView';
import { completionTotals, statusTotals, type SectionMetrics } from './auditExecutionRules';

const metrics = (statusCounts: Record<string, number>): SectionMetrics => {
  const total = Object.values(statusCounts).reduce((sum, n) => sum + n, 0);
  return { total, complete: statusCounts.complete ?? 0, statusCounts, filteredCount: total };
};

describe('audit execution summary strip', () => {
  it('counts boxes per status over the line items that apply', () => {
    const map = {
      ppe: metrics({ 'not-commenced': 2, 'in-progress': 1, review: 1, complete: 1 }),
      cwip: metrics({ 'not-commenced': 5 }),
      inv: metrics({ complete: 4, 'not-commenced': 1 }),
    };
    const sections = [
      { id: 'ppe', is_applicable: 1 },
      { id: 'cwip', is_applicable: 0 },
      { id: 'inv', is_applicable: true },
    ];
    const totals = statusTotals(map, sections);
    expect(totals).toEqual({ 'not-commenced': 3, 'in-progress': 1, review: 1, complete: 5 });
    // The four counts add up to the progress total.
    const sum = Object.values(totals).reduce((a, b) => a + b, 0);
    expect(sum).toBe(completionTotals(map, sections).total);
  });

  it('counts an unknown status as not commenced and leaves out N/A given as false or "0"', () => {
    const map = { a: metrics({ draft: 2, complete: 1 }), b: metrics({ complete: 3 }), c: metrics({ review: 2 }) };
    expect(statusTotals(map, [{ id: 'a' }, { id: 'b', is_applicable: false }, { id: 'c', is_applicable: '0' }])).toEqual({
      'not-commenced': 2,
      'in-progress': 0,
      review: 0,
      complete: 1,
    });
    expect(statusTotals({}, [])).toEqual({ 'not-commenced': 0, 'in-progress': 0, review: 0, complete: 0 });
  });

  it('gives a whole per cent, 0 with no boxes', () => {
    expect(percentDone(12, 115)).toBe(10);
    expect(percentDone(0, 0)).toBe(0);
    expect(percentDone(5, 5)).toBe(100);
    expect(percentDone(7, 5)).toBe(100);
  });
});

describe('audit execution line-item row', () => {
  it('shows "Not applicable" without a count', () => {
    expect(rowProgress({ complete: 0, total: 5 }, false)).toEqual({ kind: 'not-applicable' });
    expect(rowProgress(undefined, false)).toEqual({ kind: 'not-applicable' });
  });

  it('shows "Done" when every box is complete', () => {
    expect(rowProgress({ complete: 5, total: 5 }, true)).toEqual({ kind: 'done' });
  });

  it('shows "n of m" with a bar otherwise, and nothing before the counts are known', () => {
    expect(rowProgress({ complete: 2, total: 5 }, true)).toEqual({ kind: 'count', text: '2 of 5', percent: 40 });
    expect(rowProgress({ complete: 0, total: 0 }, true)).toEqual({ kind: 'count', text: '0 of 0', percent: 0 });
    expect(rowProgress(undefined, true)).toBeNull();
  });
});

describe('audit execution attach dialog', () => {
  it('names the target in the title', () => {
    expect(attachDialogTitle('Procedure')).toBe('Attach evidence to “Procedure”');
    expect(attachDialogTitle('  ')).toBe('Attach evidence');
    expect(attachDialogTitle(null)).toBe('Attach evidence');
  });
});
