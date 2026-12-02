// T-120 (owner, 1 December 2026): every ledger of the Trial Balance now reaches the Mapped TB, including the ones
// with no balance. A ledger with nil opening AND nil closing balance - whether or not it had entries during the year -
// moves no figure anywhere, so it never has to be categorised: when the rules cannot categorise it, it is marked
// "Mapping not required" instead of Unmapped / Conflict / Discrepancy, and nothing counts it as pending. It can still
// be categorised at any time (Mapped TB, Rectification / Recategorisation, Annexures), which then gives it a normal
// status. A ledger the CA has adjusted, or added by hand, is never nil: it is there to be seen and worked on.

export const NOT_REQUIRED_STATUS = 'not_required'

// Statuses a categorisation is final in (the statements read these as they are).
export const ACCEPTED_STATUSES = new Set(['auto_high', 'auto_medium', 'auto_low', 'user_approved', 'user_override'])

const nil = (v) => Math.abs(Number(v) || 0) < 0.005

/** Nil opening and nil closing balance, not adjusted, not a hand-added or Stock Entry row. */
export function isNilBalanceLedger(row) {
  if (!row) return false
  if (!nil(row.opening_balance) || !nil(row.closing_balance)) return false
  if (row.adj_debit != null || row.adj_credit != null) return false
  const nature = row.upload_nature || ''
  if (nature === 'Manual Ledger' || nature.startsWith('Stock Entry') || nature === 'Opening Stock (Manual)') return false
  return true
}

/** The engine's result for a nil-balance ledger the rules could not settle becomes "Mapping not required". */
export function markNotRequired(results, rowsById) {
  for (const r of results || []) {
    if (ACCEPTED_STATUSES.has(r.status)) continue
    if (isNilBalanceLedger(rowsById.get(r.tb_row_id))) {
      r.status = NOT_REQUIRED_STATUS
      r.confidence = 'none'
    }
  }
  return results
}
