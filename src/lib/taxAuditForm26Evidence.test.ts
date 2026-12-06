import { describe, expect, it } from 'vitest';
import type { EvidenceUse } from '@/components/evidence/evidenceLinksApi';
import {
  clauseEvidenceFromUsage,
  isTaxClauseLocked,
  readClauseEvidence,
  TAX_EVIDENCE_READ_FAILED,
  taxClausePlace,
  type TaxClauseRowForEvidence,
} from '@/lib/taxAuditForm26Evidence';

// T-141 step 3: Tax Audit reads its clause links through the evidence-links service's `usage`.
const usedAt = (kind: string, id: string): EvidenceUse => ({ kind, id, module: 'Tax Audit', label: `Clause ${id}`, route: '/tax-audit', locked: false });
const ROWS: TaxClauseRowForEvidence[] = [
  { id: 'r-21a', tax_audit_id: 'ta-1', clause_key: 'clause_21a', workpaper_ref: 'TA-3CD-21(a)' },
  { id: 'r-31', tax_audit_id: 'ta-1', clause_key: 'clause_31', workpaper_ref: '' },
];

describe('clauseEvidenceFromUsage', () => {
  it('keeps the uses that are clause rows of this audit, one entry per row and file, in the order of the rows', () => {
    const links = clauseEvidenceFromUsage({
      'file-b': [usedAt('tax-clause', 'r-31'), usedAt('ae-box', 'b1'), usedAt('tax-clause', 'r-21a')],
      'file-a': [usedAt('tax-clause', 'r-21a'), usedAt('tax-clause', 'r-other-audit'), usedAt('caro-clause', 'r-21a')],
      'file-c': [usedAt('test-note', 'n1')],
    }, ROWS);
    expect(links.map((link) => `${link.clause_response_id}:${link.evidence_file_id}`)).toEqual(['r-21a:file-a', 'r-21a:file-b', 'r-31:file-b']);
    expect(links[0]).toEqual({
      id: 'r-21a:file-a', tax_audit_id: 'ta-1', clause_response_id: 'r-21a', clause_key: 'clause_21a', evidence_file_id: 'file-a',
      workpaper_ref: 'TA-3CD-21(a)', linked_at: '',
    });
    // A row without a reference gives none (never an invented one).
    expect(links[2].workpaper_ref).toBeNull();
  });

  it('a repeated use is counted once; nothing, an empty answer or an odd entry gives no links', () => {
    expect(clauseEvidenceFromUsage({ f: [usedAt('tax-clause', 'r-31'), usedAt('tax-clause', 'r-31')] }, ROWS)).toHaveLength(1);
    expect(clauseEvidenceFromUsage(undefined, ROWS)).toEqual([]);
    expect(clauseEvidenceFromUsage({}, ROWS)).toEqual([]);
    expect(clauseEvidenceFromUsage({ f: null as unknown as EvidenceUse[] }, ROWS)).toEqual([]);
    expect(clauseEvidenceFromUsage({ f: [usedAt('tax-clause', 'r-31')] }, [])).toEqual([]);
  });

  it('the clause counts follow: one clause with two files is one clause with evidence', () => {
    const links = clauseEvidenceFromUsage({ f1: [usedAt('tax-clause', 'r-21a')], f2: [usedAt('tax-clause', 'r-21a')] }, ROWS);
    expect(new Set(links.map((link) => link.clause_response_id)).size).toBe(1);
    expect(links).toHaveLength(2);
  });
});

describe('readClauseEvidence', () => {
  it('asks once for the engagement and builds the list', async () => {
    const asked: string[] = [];
    const links = await readClauseEvidence({ usage: async (id) => { asked.push(id); return { ok: true, uses: { f1: [usedAt('tax-clause', 'r-31')] } }; } }, 'eng-1', ROWS);
    expect(asked).toEqual(['eng-1']);
    expect(links.map((link) => link.clause_key)).toEqual(['clause_31']);
  });

  it('a refusal or a failure is thrown with plain words, never read as "no evidence"', async () => {
    await expect(readClauseEvidence({ usage: async () => ({ ok: false, reason: 'no-access', message: 'You do not have permission to do this.' }) }, 'eng-1', ROWS))
      .rejects.toThrow('You do not have permission to do this.');
    await expect(readClauseEvidence({ usage: async () => ({ ok: false, reason: 'failed', message: '' }) }, 'eng-1', ROWS)).rejects.toThrow(TAX_EVIDENCE_READ_FAILED);
    await expect(readClauseEvidence({ usage: async () => null as never }, 'eng-1', ROWS)).rejects.toThrow(TAX_EVIDENCE_READ_FAILED);
    await expect(readClauseEvidence({ usage: async () => ({ ok: true, uses: {} }) }, '', ROWS)).rejects.toThrow(TAX_EVIDENCE_READ_FAILED);
  });

  it('no rows: nothing to ask', async () => {
    let calls = 0;
    expect(await readClauseEvidence({ usage: async () => { calls += 1; return { ok: true, uses: {} }; } }, 'eng-1', [])).toEqual([]);
    expect(calls).toBe(0);
  });
});

describe('isTaxClauseLocked and taxClausePlace', () => {
  it('locked as the screen and the service decide it: the lock, or approved, or locked', () => {
    expect(isTaxClauseLocked({ locked: 0, review_status: 'draft' } as never)).toBe(false);
    expect(isTaxClauseLocked({ locked: 0, review_status: 'prepared' } as never)).toBe(false);
    expect(isTaxClauseLocked({ locked: 0, review_status: 'reviewed' } as never)).toBe(false);
    expect(isTaxClauseLocked({ locked: 0, review_status: 'approved' } as never)).toBe(true);
    expect(isTaxClauseLocked({ locked: 0, review_status: 'locked' } as never)).toBe(true);
    expect(isTaxClauseLocked({ locked: 1, review_status: 'draft' } as never)).toBe(true);
    expect(isTaxClauseLocked({ locked: true, review_status: 'draft' } as never)).toBe(true);
    expect(isTaxClauseLocked({ locked: '0', review_status: 'draft' } as never)).toBe(false);
    expect(isTaxClauseLocked(null)).toBe(false);
  });

  it('the place of a clause row is the service\'s tax-clause kind', () => {
    expect(taxClausePlace('r-31')).toEqual({ kind: 'tax-clause', id: 'r-31' });
  });
});
