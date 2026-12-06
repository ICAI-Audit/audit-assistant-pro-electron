// T-143 lane C: plain words for an assignment that cannot be saved. The database's own text (for example
// "UNIQUE constraint failed ...") goes to the console and never to the screen.
import { ENGAGEMENT_TYPES } from '@/components/engagements/engagementOptions';

export const TAX_AUDIT_EXISTS = 'A tax audit already exists for this client and financial year.';
export const ASSIGNMENT_EXISTS = 'An assignment of this type already exists for this client and financial year.';

/** Whether this is the rule "one assignment per client, financial year and type" (the database's unique index). */
export function isDuplicateAssignment(error: unknown): boolean {
  const text = String((error as { message?: unknown } | null | undefined)?.message ?? error ?? '');
  // Fix round 1 (M-10): the index's own columns or name (electron/db-migrations.cjs), not any unique rule of engagements.
  return /UNIQUE constraint failed/i.test(text)
    && /engagements\.client_id, engagements\.financial_year, engagements\.engagement_type|ux_engagements_client_year_type/i.test(text);
}

/** What to show when an assignment could not be saved: plain words for a duplicate, else the given fallback. */
export function assignmentSaveMessage(error: unknown, engagementType: string | null | undefined, fallback: string): string {
  if (!isDuplicateAssignment(error)) {
    // Any other raw database text is not shown either.
    const text = String((error as { message?: unknown } | null | undefined)?.message ?? '');
    return /constraint failed|SQLITE_/i.test(text) || !text ? fallback : text;
  }
  const taxType = ENGAGEMENT_TYPES.find((type) => type.label === 'Tax Audit')?.value;
  return engagementType && engagementType === taxType ? TAX_AUDIT_EXISTS : ASSIGNMENT_EXISTS;
}
