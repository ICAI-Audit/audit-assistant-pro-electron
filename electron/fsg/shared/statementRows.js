// T-106 (owner, 1 December 2026): a ledger whose mapping is not settled yet - status Conflict, Discrepancy,
// Unmapped, Needs review - used to be left out of the statements altogether (only the accepted statuses below
// were read), so the Balance Sheet did not tally until every one was fixed. It now reaches the statements in
// the "Uncategorised …" bucket of its ALIE - Uncategorised Assets / Equity and Liabilities / Income / Expenses -
// whose line carries the Fix button that opens exactly those ledgers in Rectification / Recategorisation. Its
// proposed mapping is not used until it is accepted. A ledger with no ALIE at all is the missing-ALIE report's
// (services/missing-alie.js: a provisional Balance Sheet head with Resolve ALIE), as before.
const ACCEPTED_STATUSES = new Set(['auto_high', 'auto_medium', 'auto_low', 'user_approved', 'user_override'])
const UNCATEGORISED_BY_ALIE = {
  'ASSETS': 'Uncategorised Assets',
  'EQUITY AND LIABILITIES': 'Uncategorised Equity and Liabilities',
  'Income': 'Uncategorised Income',
  'Expenses': 'Uncategorised Expenses',
}
export function settledForStatements(rows) {
  const out = []
  for (const r of rows || []) {
    if (ACCEPTED_STATUSES.has(r.status)) { out.push(r); continue }
    if (r.status === 'not_required') continue   // T-120: nil-balance ledger, nothing to show
    const bucket = UNCATEGORISED_BY_ALIE[r.alie]
    if (!bucket) continue   // no usable ALIE: the missing-ALIE report shows it
    out.push({
      ...r,
      pending_status: r.status,
      mapping1_resultant: bucket, mapping2_resultant: null, mapping3_resultant: null,
      level4_value: null, level5_value: null, level6_value: null, level7_value: null,
      lf_id: null, level1: bucket, level2: null, level3: null, level4: null,
      lf_level5: null, lf_level6: null, lf_level7: null, sort_order: null,
    })
  }
  return out
}
