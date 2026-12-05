// T-141 step 3: Tax Audit's evidence links (Form 3CD and Form No. 26) as the clause list, the counts and the
// working-paper pack read them. The links are kept in tax_audit_clause_evidence, but the screen no longer reads
// that table: it asks the evidence-links service where each Vault file of the engagement is used (one `usage`
// call) and keeps the uses that are clauses of the audit it shows. Links are added and removed only through the
// screen kit (src/components/evidence), on the place { kind: 'tax-clause', id: <clause response row id> }.
import { isLinkFailure, type EvidenceLinkResult, type EvidenceUse } from '@/components/evidence/evidenceLinksApi';
import type { TaxAuditClauseEvidence, TaxAuditClauseResponse } from '@/types/taxAudit';

/** The service's place kind for a Tax Audit clause (electron/evidence-links.cjs). */
export const TAX_CLAUSE_PLACE_KIND = 'tax-clause';

/** The rows a link list is built for: the clause response rows of one tax audit. */
export type TaxClauseRowForEvidence = Pick<TaxAuditClauseResponse, 'id' | 'tax_audit_id' | 'clause_key' | 'workpaper_ref'>;

/** What reads the uses: the kit's evidenceLinksApi, or a stand-in in tests. */
export type TaxClauseUsageReader = {
  usage(engagementId: string): Promise<EvidenceLinkResult<{ uses: Record<string, EvidenceUse[]> }>>;
};

/** The words when the links could not be read (the service's own message is used when it gives one). */
// (Fix round 6: no "Try again" in the words; the screen shows a "Try again" button beside them.)
export const TAX_EVIDENCE_READ_FAILED = 'The evidence of this tax audit could not be read.';

/** The place of one clause response row, for the kit. */
export const taxClausePlace = (rowId: string) => ({ kind: TAX_CLAUSE_PLACE_KIND, id: rowId });

/**
 * A clause is locked as the Tax Audit screen and the service decide it: the row's lock, or its state approved
 * or locked (TaxAudit.tsx ClauseEditor, taxAuditForm26Review.ts isRowLocked, evidence-links.cjs resolveClause).
 */
export function isTaxClauseLocked(row: Pick<TaxAuditClauseResponse, 'locked' | 'review_status'> | null | undefined): boolean {
  if (!row) return false;
  const lock = row.locked as unknown;
  const lockedFlag = lock === true || lock === 1 || lock === '1' || lock === 'true';
  return lockedFlag || row.review_status === 'approved' || row.review_status === 'locked';
}

/**
 * The links of the given rows, from the service's `usage` answer: one entry per (clause row, Vault file), in the
 * order of the rows, then of the file ids. Uses of other kinds, or of rows not given (another tax audit of the
 * engagement, the other form), are left out. The link's working-paper reference is the row's own, as the service
 * writes it on add. `id` is "<row id>:<file id>" (the link row's own id is not part of the service's answer).
 */
export function clauseEvidenceFromUsage(uses: Record<string, EvidenceUse[]> | null | undefined, rows: TaxClauseRowForEvidence[]): TaxAuditClauseEvidence[] {
  const order = new Map(rows.map((row, index) => [String(row.id), index]));
  const rowById = new Map(rows.map((row) => [String(row.id), row]));
  const out: TaxAuditClauseEvidence[] = [];
  for (const fileId of Object.keys(uses ?? {}).sort()) {
    const list = uses?.[fileId];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    for (const use of list) {
      if (!use || use.kind !== TAX_CLAUSE_PLACE_KIND) continue;
      const row = rowById.get(String(use.id));
      if (!row || seen.has(row.id)) continue;
      seen.add(row.id);
      out.push({
        id: `${row.id}:${fileId}`,
        tax_audit_id: row.tax_audit_id,
        clause_response_id: row.id,
        clause_key: row.clause_key,
        evidence_file_id: fileId,
        workpaper_ref: row.workpaper_ref || null,
        linked_at: '',
      });
    }
  }
  return out.sort((a, b) => (order.get(a.clause_response_id) ?? 0) - (order.get(b.clause_response_id) ?? 0)
    || (a.evidence_file_id < b.evidence_file_id ? -1 : a.evidence_file_id > b.evidence_file_id ? 1 : 0));
}

/** Reads the links of the given rows through the service. Throws an Error with plain words when it cannot. */
export async function readClauseEvidence(reader: TaxClauseUsageReader, engagementId: string, rows: TaxClauseRowForEvidence[]): Promise<TaxAuditClauseEvidence[]> {
  if (!engagementId) throw new Error(TAX_EVIDENCE_READ_FAILED);
  if (rows.length === 0) return [];
  const answer = await reader.usage(engagementId);
  if (!answer || typeof answer !== 'object') throw new Error(TAX_EVIDENCE_READ_FAILED);
  if (isLinkFailure(answer)) throw new Error(answer.message || TAX_EVIDENCE_READ_FAILED);
  return clauseEvidenceFromUsage(answer.uses, rows);
}
