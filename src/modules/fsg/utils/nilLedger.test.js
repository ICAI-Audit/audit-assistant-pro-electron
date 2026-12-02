// T-120: every ledger reaches the Mapped TB; a nil-balance ledger the rules cannot settle is "Mapping not required".
import { describe, expect, it } from 'vitest'
import { isNilBalanceLedger, markNotRequired, NOT_REQUIRED_STATUS } from '../../../../electron/fsg/shared/nilLedger.js'

const tb = (id, extra = {}) => ({ id, opening_balance: 0, debit: 0, credit: 0, closing_balance: 0, adj_debit: null, adj_credit: null, upload_nature: null, ...extra })

describe('isNilBalanceLedger', () => {
  it('is nil with no figure at all, and with entries during the year but nil opening and closing', () => {
    expect(isNilBalanceLedger(tb(1))).toBe(true)
    expect(isNilBalanceLedger(tb(2, { debit: 199180, credit: 199180 }))).toBe(true)
  })
  it('is not nil with an opening or a closing balance', () => {
    expect(isNilBalanceLedger(tb(3, { opening_balance: -500 }))).toBe(false)
    expect(isNilBalanceLedger(tb(4, { closing_balance: 0.01 }))).toBe(false)
  })
  it('is never nil when adjusted, added by hand or a Stock Entry row', () => {
    expect(isNilBalanceLedger(tb(5, { adj_debit: 100, adj_credit: 100 }))).toBe(false)
    expect(isNilBalanceLedger(tb(6, { upload_nature: 'Manual Ledger' }))).toBe(false)
    expect(isNilBalanceLedger(tb(7, { upload_nature: 'Stock Entry' }))).toBe(false)
  })
})

describe('markNotRequired', () => {
  const rows = new Map([[1, tb(1)], [2, tb(2, { debit: 50, credit: 50 })], [3, tb(3, { closing_balance: -900 })], [4, tb(4)]])
  it('turns an unsettled nil-balance ledger into Mapping not required, and nothing else', () => {
    const out = markNotRequired([
      { tb_row_id: 1, status: 'unmapped', confidence: 'none' },
      { tb_row_id: 2, status: 'conflict', confidence: 'none', conflict_candidates: '[]' },
      { tb_row_id: 3, status: 'unmapped', confidence: 'none' },
      { tb_row_id: 4, status: 'auto_high', confidence: 'high' },
    ], rows)
    expect(out.map(r => r.status)).toEqual([NOT_REQUIRED_STATUS, NOT_REQUIRED_STATUS, 'unmapped', 'auto_high'])
    expect(out[1].conflict_candidates).toBe('[]')   // the suggestions stay for whoever maps it later
  })
})
