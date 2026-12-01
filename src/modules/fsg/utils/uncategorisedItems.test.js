// T-101: the Uncategorised items listed in the generated statements' Annexures.
import { describe, expect, it } from 'vitest'
import { uncategorisedItems } from './annexureGrouping'

// Stand-in for displayAmt: the row's own figure.
const amount = (r, f) => Number(r[f]) || 0
const row = (name, cb, ob = 0, code = '') => ({ name, ledger_code: code, closing_balance: cb, opening_balance: ob })

const data = {
  elSections: [{ level1: 'Current liabilities', lines: [
    { level2: 'Trade payables', rows: [row('Creditor A', 500)], total: 500, prevTotal: 0 },
    { level2: 'Uncategorised Current Liabilities', rows: [row('Suspense', 300, 100, 'S1'), row('Nil ledger', 0, 0)], total: 300, prevTotal: 100 },
  ] }],
  assetSections: [],
  incomeSections: [],
  expenseSections: [
    { level1: 'Other expenses', lines: [{ level2: 'Rent', rows: [row('Rent', 50)] }], total: 50, prevTotal: 0 },
    { level1: 'Uncategorised Expenses', lines: [{ level2: 'x', rows: [row('Misc', 70)] }, { level2: 'y', rows: [row('Sundry', 30)] }], total: 100, prevTotal: 0 },
  ],
}

describe('uncategorisedItems', () => {
  it('lists every Uncategorised Balance Sheet line and P&L section, and nothing else', () => {
    const out = uncategorisedItems(data, { amount })
    expect(out.map(u => [u.statement, u.heading])).toEqual([
      ['Balance Sheet', 'Current liabilities - Uncategorised Current Liabilities'],
      ['Statement of Profit and Loss', 'Uncategorised Expenses'],
    ])
  })

  it('gives each ledger with a figure, its code and both years; the total is the face figure', () => {
    const [bs, pl] = uncategorisedItems(data, { amount })
    expect(bs.ledgers).toEqual([{ name: 'Suspense', code: 'S1', cy: 300, py: 100 }])
    expect([bs.total, bs.prevTotal]).toEqual([300, 100])
    expect(pl.ledgers.map(l => l.name)).toEqual(['Misc', 'Sundry'])
    expect(pl.total).toBe(100)
  })

  it('with a separate Previous Year Trial Balance takes the PY by ledger code, else blank', () => {
    const prevRowsByLedger = new Map([['s1', 80]])
    const [bs, pl] = uncategorisedItems({ ...data, prevRowsByLedger }, { amount, hasSeparatePYTB: true })
    expect(bs.ledgers[0].py).toBe(80)
    expect(pl.ledgers[0].py).toBe(null)
  })

  it('includes a whole "Uncategorised Assets" section whose line has no caption', () => {
    const out = uncategorisedItems({ ...data, elSections: [], assetSections: [{ level1: 'Uncategorised Assets', lines: [
      { level2: '', rows: [row('Unknown asset', -900)], total: -900, prevTotal: 0 },
    ] }] }, { amount })
    expect(out[0]).toMatchObject({ statement: 'Balance Sheet', heading: 'Uncategorised Assets', total: -900 })
    expect(out[0].ledgers.map(l => l.name)).toEqual(['Unknown asset'])
  })

  it('returns nothing when no bucket is uncategorised', () => {
    expect(uncategorisedItems({ elSections: [], assetSections: [], incomeSections: [], expenseSections: [] }, { amount })).toEqual([])
  })
})
