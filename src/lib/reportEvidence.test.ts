import { describe, expect, it } from 'vitest';
import { COMPLETION_CHECKLIST } from './completionChecklist';
import { evidenceSources, evidenceTypeLabel } from './evidenceSource';
import {
  AUDIT_REPORT_KIND,
  AUDIT_REPORT_TABS,
  COMPLETION_EVIDENCE_ITEMS,
  COMPLETION_ITEM_KIND,
  ENGAGEMENT_LETTER_FILE_TYPE,
  ENGAGEMENT_LETTER_KIND,
  FS_ADJUSTMENT_KIND,
  KEY_AUDIT_MATTER_KIND,
  auditReportPlace,
  completionItemPlace,
  earlierReferenceText,
  engagementLetterPlace,
  fsAdjustmentEngagementId,
  fsAdjustmentPlace,
  keyAuditMatterPlace,
  requestedAuditReportTab,
} from './reportEvidence';

describe('Evidence places of the Audit Report, Completion, engagement letter and adjustments (T-141 batch B)', () => {
  it('names one place per record, and none without the record or the assignment', () => {
    expect(keyAuditMatterPlace('k1')).toEqual({ kind: KEY_AUDIT_MATTER_KIND, id: 'k1' });
    expect(keyAuditMatterPlace(null)).toBeNull();
    expect(auditReportPlace('e1')).toEqual({ kind: AUDIT_REPORT_KIND, id: 'e1' });
    expect(auditReportPlace('')).toBeNull();
    expect(engagementLetterPlace('e1')).toEqual({ kind: ENGAGEMENT_LETTER_KIND, id: 'e1' });
    expect(engagementLetterPlace(undefined)).toBeNull();
    expect(fsAdjustmentPlace('e1', 12)).toEqual({ kind: FS_ADJUSTMENT_KIND, id: 'e1:12' });
    expect(fsAdjustmentPlace('e1', '12')).toEqual({ kind: FS_ADJUSTMENT_KIND, id: 'e1:12' });
    // An entry not saved yet, or no assignment open: no place.
    expect(fsAdjustmentPlace('e1', null)).toBeNull();
    expect(fsAdjustmentPlace('e1', undefined)).toBeNull();
    expect(fsAdjustmentPlace(null, 12)).toBeNull();
  });

  it("uses the open assignment for an adjustment only when it is this client's, of the entry's year or the next (fix round 7, M-2)", () => {
    const open = { id: 'e1', client_id: 'c1', financial_year: '2025-26' };
    expect(fsAdjustmentEngagementId(open, 'c1', '2025-26')).toBe('e1');
    expect(fsAdjustmentEngagementId(open, 'c1', '2024-25')).toBe('e1');
    expect(fsAdjustmentEngagementId(open, 'c2', '2025-26')).toBeNull();
    expect(fsAdjustmentEngagementId(open, 'c1', '2023-24')).toBeNull();
    expect(fsAdjustmentEngagementId(open, 'c1', '2026-27')).toBeNull();
    expect(fsAdjustmentEngagementId(open, null, '2025-26')).toBeNull();
    expect(fsAdjustmentEngagementId(open, 'c1', null)).toBeNull();
    expect(fsAdjustmentEngagementId(null, 'c1', '2025-26')).toBeNull();
    expect(fsAdjustmentEngagementId({ ...open, client_id: null }, 'c1', '2025-26')).toBeNull();
  });

  it('gives files only to the Completion items whose evidence is a document, all of them real checklist items', () => {
    const ids = COMPLETION_CHECKLIST.map((item) => item.id);
    for (const id of COMPLETION_EVIDENCE_ITEMS) expect(ids).toContain(id);
    expect(completionItemPlace('e1', 'representation_letter')).toEqual({ kind: COMPLETION_ITEM_KIND, id: 'e1:representation_letter' });
    // Sign-offs and the items whose evidence lives in other modules take none.
    for (const id of ['manager_signoff', 'partner_signoff', 'procedures_done', 'review_notes_cleared', 'unadjusted_below_materiality']) {
      expect(completionItemPlace('e1', id)).toBeNull();
    }
    expect(completionItemPlace(null, 'representation_letter')).toBeNull();
  });

  it('shows only the file name of an earlier disk reference, never the path', () => {
    expect(earlierReferenceText({ name: 'support.pdf', path: 'C:\\Users\\someone\\support.pdf' })).toBe('Earlier reference: support.pdf');
    expect(earlierReferenceText({ name: '', path: 'C:\\Users\\someone\\calc.xlsx' })).toBe('Earlier reference: calc.xlsx');
    expect(earlierReferenceText({ name: null, path: '/home/someone/note.pdf' })).toBe('Earlier reference: note.pdf');
    expect(earlierReferenceText(null)).toBeNull();
    expect(earlierReferenceText({ name: ' ', path: null })).toBeNull();
  });

  it('opens the Audit Report at the tab a link names, and only at a real tab', () => {
    expect(requestedAuditReportTab('export')).toBe('export');
    expect(requestedAuditReportTab('main-report')).toBe('main-report');
    expect(requestedAuditReportTab('nonsense')).toBeNull();
    expect(requestedAuditReportTab(null)).toBeNull();
    expect([...AUDIT_REPORT_TABS]).toEqual(['setup', 'main-report', 'caro', 'ifc', 'export']);
  });

  it('places a signed engagement letter on the Engagement Letter tab in the Evidence Vault', () => {
    expect(evidenceSources(ENGAGEMENT_LETTER_FILE_TYPE)).toEqual([{ module: 'Appointment & Engagement', href: '/appointment?tab=engagement-letter' }]);
    expect(evidenceTypeLabel(ENGAGEMENT_LETTER_FILE_TYPE)).toBe('Signed Engagement Letter');
  });
});
