import { describe, expect, it } from 'vitest';
import { canUnlockAuditReport, UNLOCK_REFUSED_TEXT } from './auditReportUnlock';

describe('canUnlockAuditReport: the main-process rule (Manager or above)', () => {
  it('lets a Partner, Manager or Admin unlock', () => {
    for (const role of ['partner', 'manager', 'admin', 'Admin']) expect(canUnlockAuditReport(role)).toBe(true);
  });

  it('never a Staff member, or someone without a role', () => {
    for (const role of ['staff', '', null, undefined, 'viewer']) expect(canUnlockAuditReport(role)).toBe(false);
  });

  it('says so in the main process’s own words', () => {
    expect(UNLOCK_REFUSED_TEXT).toBe('Only a Partner, Manager or Admin can unlock the audit report.');
  });
});
