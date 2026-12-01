// T-104: the Previous Year never comes from this Trial Balance's own opening balances.
import { describe, expect, it } from 'vitest'
import { rowsWithoutOpeningAsPreviousYear, typedStockPY, attachCashFlowOpenings } from './previousYearSource'

const stock = (name, cat, ob, cb) => ({ id: name, tb_row_id: name, name, upload_nature: 'Stock Entry', level5_value: cat, opening_balance: String(ob), closing_balance: String(cb) })

describe('typedStockPY', () => {
  it('reads the Stock tab Previous Year rows by category', () => {
    const py = typedStockPY([
      { name: 'PY Opening Stock - Stock-in-Trade', closing_balance: -500 },
      { name: 'PY Closing Stock - Stock-in-Trade', closing_balance: -800 },
      { name: 'Opening Stock - Stock-in-Trade', closing_balance: -800 },
    ])
    expect(py).toEqual({ opening: { 'Stock-in-Trade': 500 }, closing: { 'Stock-in-Trade': 800 } })
  })
})

describe('rowsWithoutOpeningAsPreviousYear', () => {
  it('sets every opening balance to nil and keeps it for the Cash Flow', () => {
    const [r] = rowsWithoutOpeningAsPreviousYear([{ id: 1, name: 'Debtor', opening_balance: '-1200', closing_balance: '-1500' }])
    expect(r.opening_balance).toBe('0')
    expect(r._cyOpening).toBe('-1200')
    expect(r.closing_balance).toBe('-1500')
  })

  it('gives the Stock tab rows the typed Previous Year figures, with their stored signs', () => {
    const rows = rowsWithoutOpeningAsPreviousYear([
      stock('Opening Stock - Stock-in-Trade', 'Stock-in-Trade', 0, -800),
      stock('Closing Stock - PL - Stock-in-Trade', 'Stock-in-Trade', 0, 2600),
      stock('Closing Stock - BS - Stock-in-Trade', 'Stock-in-Trade', 0, -2600),
    ], { opening: { 'Stock-in-Trade': 500 }, closing: { 'Stock-in-Trade': 800 } })
    expect(rows.map(r => r.opening_balance)).toEqual(['-500', '800', '-800'])
  })

  it('without typed figures the stock rows have no Previous Year either', () => {
    const rows = rowsWithoutOpeningAsPreviousYear([stock('Closing Stock - BS - Finished Goods', 'Finished Goods', -888, -2608)])
    expect(rows[0].opening_balance).toBe('0')
  })

  it('a category typed for last year only gets its own Previous Year rows, modelled on an existing one', () => {
    const rows = rowsWithoutOpeningAsPreviousYear([
      stock('Opening Stock - Stock-in-Trade', 'Stock-in-Trade', 0, -800),
      stock('Closing Stock - PL - Stock-in-Trade', 'Stock-in-Trade', 0, 2600),
      stock('Closing Stock - BS - Stock-in-Trade', 'Stock-in-Trade', 0, -2600),
    ], { opening: {}, closing: { 'Raw Materials': 300 } })
    const added = rows.filter(r => r.level5_value === 'Raw Materials')
    expect(added.map(r => [r.name, r.opening_balance, r.closing_balance])).toEqual([
      ['Closing Stock - PL - Raw Materials', '300', '0'],
      ['Closing Stock - BS - Raw Materials', '-300', '0'],
    ])
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length)
  })
})

describe('attachCashFlowOpenings', () => {
  it('puts this year\'s opening on each Balance Sheet line for the Cash Flow', () => {
    const rows = rowsWithoutOpeningAsPreviousYear([{ name: 'Debtor', opening_balance: '-1200', closing_balance: '-1500' }])
    const processed = { elSections: [], assetSections: [{ lines: [{ rows, total: 1500, prevTotal: 0 }] }] }
    attachCashFlowOpenings(processed, (r, f) => -Number(r[f]))
    expect(processed.assetSections[0].lines[0].cfOpening).toBe(1200)
  })

  it('leaves a line alone when its rows still carry the opening (a Previous Year TB is used)', () => {
    const processed = { elSections: [{ lines: [{ rows: [{ opening_balance: '5' }], prevTotal: 7 }] }], assetSections: [] }
    attachCashFlowOpenings(processed, (r, f) => Number(r[f]))
    expect(processed.elSections[0].lines[0].cfOpening).toBeUndefined()
  })
})
