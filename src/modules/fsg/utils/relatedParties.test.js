import { describe, it, expect } from 'vitest'
import {
  tbLedgers, summariseByVoucherType, totalsByVoucherType, buildWorksheet, finalAmount,
  buildRelatedPartyNoteHtml, findRelatedPartyPoint, defaultNature, fmtDrCr,
  captureSummary, summaryNeedsPull, worksheetNeedsBuild,
} from './relatedParties'

// Synthetic data only.
const tbRows = [
  { name: 'Director A Loan', parent: 'Unsecured Loans', group_parent: 'Loans (Liability)', opening_balance: 100000, debit: 20000, credit: 50000, closing_balance: 130000 },
  { name: 'Sister Concern Pvt Ltd', parent: 'Sundry Debtors', opening_balance: 0, debit: 59000, credit: 9000, closing_balance: -50000 },
  { name: 'Cash', parent: 'Cash-in-Hand', opening_balance: -1000, debit: 0, credit: 0, closing_balance: -1000 },
]
// Ledger Analysis lines: Dr positive.
const lines = [
  { voucherId: 'v1', date: '2025-05-01', voucherType: 'Sales', ledger: 'Sister Concern Pvt Ltd', amount: 59000 },
  { voucherId: 'v1', date: '2025-05-01', voucherType: 'Sales', ledger: 'Sales', amount: -59000 },
  { voucherId: 'v2', date: '2025-06-01', voucherType: 'Receipt', ledger: 'sister concern pvt  ltd', amount: -9000 },
  { voucherId: 'v3', date: '2025-07-01', voucherType: 'Receipt', ledger: 'Director A Loan', amount: -30000 },
  { voucherId: 'v4', date: '2025-08-01', voucherType: 'Receipt', ledger: 'Director A Loan', amount: -20000 },
  { voucherId: 'v5', date: '2025-09-01', voucherType: 'Payment', ledger: 'Director A Loan', amount: 20000 },
]
const rp = [{ name: 'Director A Loan' }, { name: 'Sister Concern Pvt Ltd' }, { name: 'Not In Day Book' }]

describe('related parties', () => {
  it('lists TB ledgers with FSG signs', () => {
    const l = tbLedgers(tbRows)
    expect(l.map((x) => x.name)).toEqual(['Cash', 'Director A Loan', 'Sister Concern Pvt Ltd'])
    expect(fmtDrCr(-50000)).toBe('50,000.00 Dr')
    expect(fmtDrCr(130000)).toBe('1,30,000.00 Cr')
  })

  it('summarises RP ledgers by voucher type with distinct voucher counts', () => {
    const { rows, unmatched } = summariseByVoucherType(lines, rp)
    expect(unmatched).toEqual(['Not In Day Book'])
    expect(rows).toEqual([
      { ledger: 'Director A Loan', voucherType: 'Payment', count: 1, debit: 20000, credit: 0 },
      { ledger: 'Director A Loan', voucherType: 'Receipt', count: 2, debit: 0, credit: 50000 },
      { ledger: 'Sister Concern Pvt Ltd', voucherType: 'Receipt', count: 1, debit: 0, credit: 9000 },
      { ledger: 'Sister Concern Pvt Ltd', voucherType: 'Sales', count: 1, debit: 59000, credit: 0 },
    ])
    const t = totalsByVoucherType(rows)
    expect(t.find((x) => x.voucherType === 'Receipt')).toEqual({ voucherType: 'Receipt', count: 3, debit: 0, credit: 59000 })
  })

  it('builds the worksheet with year-end balances and keeps edits on rebuild', () => {
    const ledgers = tbLedgers(tbRows)
    const { rows: summaryRows } = summariseByVoucherType(lines, rp)
    const ws = buildWorksheet({ rpLedgers: rp.slice(0, 2), summaryRows, ledgers })
    expect(ws.parties).toHaveLength(2)
    const dir = ws.parties[0]
    const dirRows = ws.rows.filter((r) => r.partyId === dir.id)
    expect(dirRows.map((r) => [r.kind, r.voucherType, r.side, r.extracted, r.nature])).toEqual([
      ['txn', 'Payment', 'Dr', 20000, 'Amount paid'],
      ['txn', 'Receipt', 'Cr', 50000, 'Amount received'],
      ['balance', '', 'Cr', 130000, 'Balance payable at year end'],
    ])

    // CA edits, adds a manual row, then rebuilds from a changed summary.
    dir.name = 'Mr. A (Director)'; dir.relation = 'Director'
    dirRows[1].adjustment = -5000; dirRows[1].basis = 'Contra entry reversed'; dirRows[1].nature = 'Loan taken'
    ws.rows.push({ id: 'm1', partyId: dir.id, kind: 'txn', voucherType: '', side: '', nature: 'Guarantee given', extracted: 0, adjustment: 100000, basis: 'Board minutes', manual: true })
    const changed = summaryRows.map((r) => (r.voucherType === 'Receipt' && r.ledger === 'Director A Loan' ? { ...r, credit: 60000 } : r))
    const ws2 = buildWorksheet({ rpLedgers: rp.slice(0, 2), summaryRows: changed, ledgers, previous: ws })
    const p2 = ws2.parties[0]
    expect(p2).toMatchObject({ id: dir.id, name: 'Mr. A (Director)', relation: 'Director' })
    const receipt = ws2.rows.find((r) => r.partyId === p2.id && r.voucherType === 'Receipt')
    expect(receipt).toMatchObject({ extracted: 60000, adjustment: -5000, basis: 'Contra entry reversed', nature: 'Loan taken' })
    expect(finalAmount(receipt)).toBe(55000)
    expect(ws2.rows.find((r) => r.id === 'm1')).toBeTruthy()

    // A row unticked by the CA stays unticked after a refresh.
    ws2.rows.find((r) => r.partyId === p2.id && r.voucherType === 'Payment').hidden = true
    const ws3 = buildWorksheet({ rpLedgers: rp.slice(0, 2), summaryRows: changed, ledgers, previous: ws2 })
    expect(ws3.rows.find((r) => r.partyId === p2.id && r.voucherType === 'Payment').hidden).toBe(true)
    expect(ws3.rows.find((r) => r.partyId === p2.id && r.voucherType === 'Receipt').hidden).toBe(false)
  })

  it('writes the note with final figures, leaving out nil rows and escaping text', () => {
    const ws = {
      parties: [{ id: 'p1', name: 'A & Sons <Pvt>', relation: 'Associate' }, { id: 'p2', name: 'Nil party', relation: 'Other' }],
      rows: [
        { id: 'r1', partyId: 'p1', kind: 'balance', nature: 'Balance payable at year end', extracted: 1000, adjustment: 0 },
        { id: 'r2', partyId: 'p1', kind: 'txn', nature: 'Sale of goods / services', extracted: 250000, adjustment: -50000 },
        { id: 'r3', partyId: 'p2', kind: 'txn', nature: 'x', extracted: 100, adjustment: -100 },
      ],
    }
    const html = buildRelatedPartyNoteHtml(ws, { isCompany: true })
    expect(html).toContain('A &amp; Sons &lt;Pvt&gt;')
    expect(html).not.toContain('Nil party')
    expect(html.indexOf('Sale of goods')).toBeLessThan(html.indexOf('Balance payable'))
    expect(html).toContain('2,00,000.00')
    expect(buildRelatedPartyNoteHtml(ws, { isCompany: false })).toContain('Transaction with Related Party')
    expect(buildRelatedPartyNoteHtml({ parties: [], rows: [] }, { isCompany: true })).toContain('Nil')

    // Unticked rows are left out; a party with every row unticked drops out of table A too.
    const hiddenWs = { ...ws, rows: ws.rows.map((r) => (r.id === 'r2' ? { ...r, hidden: true } : r)) }
    const h1 = buildRelatedPartyNoteHtml(hiddenWs, { isCompany: true })
    expect(h1).not.toContain('Sale of goods')
    expect(h1).toContain('Balance payable')
    const allHidden = { ...ws, rows: ws.rows.map((r) => ({ ...r, hidden: true })) }
    expect(buildRelatedPartyNoteHtml(allHidden, { isCompany: true })).not.toContain('A &amp; Sons')
  })

  it('finds the RP point and names natures', () => {
    expect(findRelatedPartyPoint([{ header: 'Revenue' }, { header: 'Related Party Disclosure' }])).toBe(1)
    expect(findRelatedPartyPoint([{ header: 'Related Party Transaction' }])).toBe(0)
    expect(findRelatedPartyPoint([{ header: 'Revenue' }])).toBe(-1)
    expect(defaultNature('Journal', 'Dr')).toBe('Journal entry (debited to party)')
    expect(defaultNature('Credit Note', 'Cr')).toBe('Sales return / credit note')
  })
})

describe('moving between steps', () => {
  const ds = { company: 'Synthetic Co', from: '2025-04-01', to: '2026-03-31', lines }
  const two = rp.slice(0, 2)

  it('pulls the summary only when it is missing or out of date', () => {
    const opts = { hasLines: true, loadedAt: 'L1' }
    expect(summaryNeedsPull({ rpLedgers: two, summary: null }, opts)).toBe(true)
    expect(summaryNeedsPull({ rpLedgers: two, summary: null }, { hasLines: false, loadedAt: 'L1' })).toBe(false)
    expect(summaryNeedsPull({ rpLedgers: [], summary: null }, opts)).toBe(false)
    const summary = captureSummary(ds, 'L1', two)
    expect(summary).toMatchObject({ ledgers: ['Director A Loan', 'Sister Concern Pvt Ltd'], datasetLoadedAt: 'L1', source: { company: 'Synthetic Co' } })
    expect(summary.rows).toHaveLength(4)
    expect(summaryNeedsPull({ rpLedgers: two, summary }, opts)).toBe(false)
    expect(summaryNeedsPull({ rpLedgers: [...two].reverse(), summary }, opts)).toBe(false) // order does not matter
    expect(summaryNeedsPull({ rpLedgers: rp, summary }, opts)).toBe(true) // a ledger marked since
    expect(summaryNeedsPull({ rpLedgers: two, summary }, { hasLines: true, loadedAt: 'L2' })).toBe(true) // Ledger Analysis loaded again
  })

  it('builds or refreshes the worksheet only when needed', () => {
    const summary = { ...captureSummary(ds, 'L1', two), capturedAt: '2026-12-01T10:00:00.000Z' }
    expect(worksheetNeedsBuild({ rpLedgers: two, summary, worksheet: null })).toBe(true)
    const worksheet = { ...buildWorksheet({ rpLedgers: two, summaryRows: summary.rows, ledgers: tbLedgers(tbRows) }), builtAt: '2026-12-01T10:05:00.000Z' }
    expect(worksheetNeedsBuild({ rpLedgers: two, summary, worksheet })).toBe(false)
    expect(worksheetNeedsBuild({ rpLedgers: two, summary: { ...summary, capturedAt: '2026-12-01T11:00:00.000Z' }, worksheet })).toBe(true)
    expect(worksheetNeedsBuild({ rpLedgers: rp.slice(0, 1), summary, worksheet })).toBe(true)
    expect(worksheetNeedsBuild({ rpLedgers: [], summary, worksheet })).toBe(false)
  })
})
