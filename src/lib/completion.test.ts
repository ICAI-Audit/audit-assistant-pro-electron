import { describe, expect, it } from 'vitest';
import { COMPLETION_CHECKLIST, completionProgress } from './completionChecklist';
import { misstatementTotals } from './misstatements';

describe('completion checklist', () => {
  it('starts with everything pending and leaves out what is not applicable', () => {
    expect(completionProgress(() => 'pending')).toMatchObject({ complete: 0, pending: COMPLETION_CHECKLIST.length, percentage: 0 });
    const one = completionProgress((id) => (id === 'eqr' ? 'na' : 'complete'));
    expect(one).toMatchObject({ pending: 0, notApplicable: 1, percentage: 100 });
  });

  it('keeps the sign-off keys the main process guards', () => {
    expect(COMPLETION_CHECKLIST.filter((item) => item.signOff).map((item) => item.id)).toEqual(['manager_signoff', 'partner_signoff']);
  });
});

describe('misstatement totals', () => {
  it('adds every amount without netting', () => {
    expect(misstatementTotals([{ amount: 100, adjusted: true }, { amount: -40, adjusted: false }, { amount: 5, adjusted: false }]))
      .toEqual({ total: 145, adjusted: 100, unadjusted: 45 });
  });
});
