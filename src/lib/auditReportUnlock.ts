// T-141 step 4, fix round 3: who may unlock (undo the finalising of) the audit report. The same rule as the
// main process's door (electron/evidence-links.cjs, caroReportRefusal: context.isManagerOrAbove).

const UNLOCKERS = new Set(['partner', 'manager', 'admin']);

/** Partner, Manager and Admin may unlock a finalised audit report; Staff may not. */
export function canUnlockAuditReport(role: string | null | undefined): boolean {
  return UNLOCKERS.has(String(role ?? '').toLowerCase());
}

export const UNLOCK_REFUSED_TEXT = 'Only a Partner, Manager or Admin can unlock the audit report.';
