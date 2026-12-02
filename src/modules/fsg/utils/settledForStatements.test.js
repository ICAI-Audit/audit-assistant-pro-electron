// T-106: a ledger whose mapping is not settled (Conflict, Discrepancy, Unmapped, Needs review) reaches the
// statements in the Uncategorised bucket of its ALIE, so the Balance Sheet always tallies.
import { describe, expect, it } from 'vitest'
import { settledForStatements } from '../../../../electron/fsg/shared/statementRows.js'

const row = (status, alie, extra = {}) => ({ status, alie, mapping1_resultant: 'Current assets', mapping2_resultant: 'Trade receivables',
  level1: 'Current assets', level2: 'Trade receivables', level3: 'Unsecured', lf_id: 7, sort_order: 3, closing_balance: -100, ...extra })

describe('settledForStatements', () => {
  it('keeps an accepted ledger exactly as mapped', () => {
    const r = row('auto_high', 'ASSETS')
    expect(settledForStatements([r])).toEqual([r])
  })

  it('puts a Conflict / Discrepancy / Unmapped / Needs review ledger in its ALIE\'s Uncategorised bucket', () => {
    const out = settledForStatements([
      row('conflict', 'ASSETS'), row('discrepancy', 'Expenses'), row('unmapped', 'EQUITY AND LIABILITIES'), row('needs_review', 'Income'),
    ])
    expect(out.map(r => [r.pending_status, r.level1, r.mapping1_resultant, r.level2, r.lf_id])).toEqual([
      ['conflict', 'Uncategorised Assets', 'Uncategorised Assets', null, null],
      ['discrepancy', 'Uncategorised Expenses', 'Uncategorised Expenses', null, null],
      ['unmapped', 'Uncategorised Equity and Liabilities', 'Uncategorised Equity and Liabilities', null, null],
      ['needs_review', 'Uncategorised Income', 'Uncategorised Income', null, null],
    ])
    expect(out[0].closing_balance).toBe(-100)
  })

  it('leaves a Mapping not required (nil-balance) ledger out of the statements', () => {
    expect(settledForStatements([row('not_required', 'ASSETS', { closing_balance: 0 })])).toEqual([])
  })

  it('leaves a ledger with no usable ALIE to the missing-ALIE report', () => {
    expect(settledForStatements([row('conflict', null), row('unmapped', 'Something else')])).toEqual([])
  })
})
