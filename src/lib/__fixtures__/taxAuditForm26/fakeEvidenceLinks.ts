// T-141 step 3: a stand-in for the evidence-links service's `usage` (electron/evidence-links.cjs), over the
// links the fake database holds in tax_audit_clause_evidence. As the service: only Vault files of the asked
// engagement are listed, each with the clause rows it is linked to (kind 'tax-clause', id = the row id).
// Nothing here goes through the fake's request log, so a store test still sees only the store's own requests.
import type { EvidenceLinkFailure, EvidenceUse } from '@/components/evidence/evidenceLinksApi';
import type { TaxClauseUsageReader } from '@/lib/taxAuditForm26Evidence';
import type { FakeTaxAuditDb } from './fakeTaxAuditDb';

export type FakeEvidenceLinks = TaxClauseUsageReader & {
  /** Engagements asked for, in order. */
  asked: string[];
  /** Set to make the next answers a refusal. */
  failWith: EvidenceLinkFailure | null;
  /** As the service's `remove` (the fake database has no delete for rows put in by a test). */
  removeLink(clauseRowId: string, fileId: string): void;
};

export function fakeEvidenceLinks(db: FakeTaxAuditDb): FakeEvidenceLinks {
  const removed = new Set<string>();
  const fake: FakeEvidenceLinks = {
    asked: [],
    failWith: null,
    removeLink(clauseRowId, fileId) {
      removed.add(`${clauseRowId}:${fileId}`);
    },
    async usage(engagementId: string) {
      fake.asked.push(engagementId);
      if (fake.failWith) return fake.failWith;
      const files = new Set(db.rows('evidence_files').filter((file) => file.engagement_id === engagementId).map((file) => String(file.id)));
      const uses: Record<string, EvidenceUse[]> = {};
      for (const link of db.rows('tax_audit_clause_evidence')) {
        const fileId = String(link.evidence_file_id);
        if (!files.has(fileId) || removed.has(`${String(link.clause_response_id)}:${fileId}`)) continue;
        (uses[fileId] ??= []).push({ kind: 'tax-clause', id: String(link.clause_response_id), module: 'Tax Audit', label: 'Clause', route: '/tax-audit', locked: false });
      }
      return { ok: true as const, uses };
    },
  };
  return fake;
}
