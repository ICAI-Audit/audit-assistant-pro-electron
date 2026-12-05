import { describe, expect, it } from 'vitest';
import {
  COMPLIANCE_ITEMS,
  complianceItemPlace,
  materialityPlace,
  misstatementPlace,
  reviewNoteEvidenceLock,
  reviewNotePlace,
  riskPlace,
  shortText,
} from './recordEvidence';

describe('record evidence places (T-141 batch A)', () => {
  it('names each record by its kind and row id, and none without a saved row', () => {
    expect(reviewNotePlace('rn1')).toEqual({ kind: 'review-note', id: 'rn1' });
    expect(riskPlace('rk1')).toEqual({ kind: 'audit-risk', id: 'rk1' });
    expect(materialityPlace('ma1')).toEqual({ kind: 'materiality', id: 'ma1' });
    expect(misstatementPlace('ms1')).toEqual({ kind: 'misstatement', id: 'ms1' });
    for (const none of [null, undefined, '']) {
      expect(reviewNotePlace(none)).toBeNull();
      expect(riskPlace(none)).toBeNull();
      expect(materialityPlace(none)).toBeNull();
      expect(misstatementPlace(none)).toBeNull();
    }
  });

  it('places a compliance check under the saved record, for the checks the screen evaluates only', () => {
    expect(COMPLIANCE_ITEMS).toHaveLength(8);
    expect(complianceItemPlace('ca1', 'CARO Applicability')).toEqual({ kind: 'compliance-item', id: 'ca1:CARO Applicability' });
    expect(complianceItemPlace('ca1', 'AOC-2 (RPT)')).toEqual({ kind: 'compliance-item', id: 'ca1:AOC-2 (RPT)' });
    expect(complianceItemPlace(null, 'CARO Applicability')).toBeNull();
    expect(complianceItemPlace('ca1', 'Something else')).toBeNull();
  });

  it('keeps a review note read-only when it is locked or cleared, and says why only where the screen does not', () => {
    expect(reviewNoteEvidenceLock({ locked: false, status: 'open' }, false)).toEqual({ readOnly: false, reason: null });
    expect(reviewNoteEvidenceLock({ locked: 0, status: 'responded' }, false)).toEqual({ readOnly: false, reason: null });
    // The screen already says a locked note is locked after approval.
    expect(reviewNoteEvidenceLock({ locked: 1, status: 'open' }, false)).toEqual({ readOnly: true, reason: null });
    expect(reviewNoteEvidenceLock({ locked: true, status: 'resolved' }, false)).toEqual({ readOnly: true, reason: null });
    expect(reviewNoteEvidenceLock({ locked: false, status: 'resolved' }, false))
      .toEqual({ readOnly: true, reason: 'This note is cleared. Its files can be changed again once it is reopened.' });
    expect(reviewNoteEvidenceLock({ status: 'cleared' }, false).readOnly).toBe(true);
    // A closed assignment is told by the notice on every screen.
    expect(reviewNoteEvidenceLock({ locked: false, status: 'open' }, true)).toEqual({ readOnly: true, reason: null });
    expect(reviewNoteEvidenceLock({ locked: false, status: 'resolved' }, true)).toEqual({ readOnly: true, reason: null });
  });

  it('shortens a long text at a word for a button label', () => {
    expect(shortText('Cut-off error')).toBe('Cut-off error');
    expect(shortText('  two   spaces  ')).toBe('two spaces');
    const long = 'Sales invoices of the last week of March were recorded in April and the difference was not adjusted';
    const short = shortText(long);
    expect(short.length).toBeLessThanOrEqual(60);
    expect(short.endsWith('…')).toBe(true);
    expect(long.startsWith(short.slice(0, -1))).toBe(true);
    expect(shortText('x'.repeat(80))).toBe(`${'x'.repeat(59)}…`);
  });
});
