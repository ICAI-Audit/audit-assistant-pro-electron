import { describe, it, expect } from 'vitest'
import {
  tbLedgers, summariseByVoucherType, totalsByVoucherType, buildWorksheet, finalAmount,
  buildRelatedPartyNoteHtml, findRelatedPartyPoint, defaultNature, fmtDrCr,
  captureSummary, summaryNeedsPull, worksheetNeedsBuild, matchKey, periodDates, friendlyError, isCompanyEntity,
  preparedTable, shouldPromptCopy, withRelatedPartyTable, relatedPartyTarget, replaceTablesOnly,
  storedVouchers, ledgersToFetch, mergeVouchers, pruneVouchers, vouchersDataset,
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

  it('remakes the summary only when it is missing or the marked ledgers changed', () => {
    expect(summaryNeedsPull({ rpLedgers: two, summary: null })).toBe(true)
    expect(summaryNeedsPull({ rpLedgers: [], summary: null })).toBe(false)
    const summary = captureSummary(ds, '2026-12-01T09:00:00.000Z', rp)
    expect(summary).toMatchObject({ ledgers: ['Director A Loan', 'Sister Concern Pvt Ltd', 'Not In Day Book'], datasetLoadedAt: '2026-12-01T09:00:00.000Z', source: { company: 'Synthetic Co' }, unmatched: ['Not In Day Book'] })
    expect(summary.rows).toHaveLength(4)
    expect(summaryNeedsPull({ rpLedgers: rp, summary })).toBe(false)
    expect(summaryNeedsPull({ rpLedgers: [...rp].reverse(), summary })).toBe(false) // order does not matter
    expect(summaryNeedsPull({ rpLedgers: two, summary })).toBe(true) // a ledger removed since
  })

  it('builds or refreshes the worksheet only when needed', () => {
    const summary = { ...captureSummary(ds, null, two), capturedAt: '2026-12-01T10:00:00.000Z' }
    expect(worksheetNeedsBuild({ rpLedgers: two, summary, worksheet: null })).toBe(true)
    const worksheet = { ...buildWorksheet({ rpLedgers: two, summaryRows: summary.rows, ledgers: tbLedgers(tbRows) }), builtAt: '2026-12-01T10:05:00.000Z' }
    expect(worksheetNeedsBuild({ rpLedgers: two, summary, worksheet })).toBe(false)
    expect(worksheetNeedsBuild({ rpLedgers: two, summary: { ...summary, capturedAt: '2026-12-01T11:00:00.000Z' }, worksheet })).toBe(true)
    expect(worksheetNeedsBuild({ rpLedgers: rp.slice(0, 1), summary, worksheet })).toBe(true)
    expect(worksheetNeedsBuild({ rpLedgers: [], summary, worksheet })).toBe(false)
  })
})

describe('Tally and display helpers', () => {
  it('matches a TB ledger to the Tally ledger despite case, spacing and punctuation', () => {
    expect(matchKey('M/s. A & B Pvt. Ltd.')).toBe(matchKey('M/S A AND B PVT LTD'))
    const { rows, unmatched } = summariseByVoucherType(
      [{ voucherId: 'x1', voucherType: 'Sales', ledger: 'M/S A AND B PVT LTD', amount: 500 }],
      [{ name: 'M/s. A & B Pvt. Ltd.' }])
    expect(unmatched).toEqual([])
    expect(rows[0]).toMatchObject({ ledger: 'M/s. A & B Pvt. Ltd.', voucherType: 'Sales', count: 1, debit: 500 })
  })

  it('takes the financial year from the FSG period, else from the TB period text', () => {
    expect(periodDates({ date_from: '2026-04-01', date_till: '2027-03-31' }, '')).toEqual({ from: '2026-04-01', to: '2027-03-31' })
    expect(periodDates(null, '2026-04-01 To 2027-03-31')).toEqual({ from: '2026-04-01', to: '2027-03-31' })
    expect(periodDates(null, '')).toEqual({ from: '', to: '' })
  })

  it('turns IPC and Tally errors into plain words', () => {
    expect(friendlyError(new Error("Error invoking remote method 'fsg:relatedParties:save': Error: No handler registered for 'fsg:relatedParties:save'")))
      .toMatch(/Close VERA and open it again/)
    expect(friendlyError(new Error("Error invoking remote method 'fsg:relatedParties:save': Error: This Financial Year is locked or final.")))
      .toBe('This Financial Year is locked or final.')
    expect(friendlyError(new Error('connect ECONNREFUSED 127.0.0.1:9000'), { tally: true })).toMatch(/Could not reach Tally/)
    // Ledger Analysis' own plain message is kept as it is
    expect(friendlyError(new Error('Nothing is listening on localhost:9000. Open Tally with the company loaded (F1 Help > Settings > Connectivity).'), { tally: true }))
      .toMatch(/^Nothing is listening on localhost:9000/)
  })

  it('knows a company from a firm, LLP or proprietorship', () => {
    expect(isCompanyEntity({ constitution_display: 'Private Limited Company' })).toBe(true)
    expect(isCompanyEntity({ constitution_display: 'Partnership Firm' })).toBe(false)
    expect(isCompanyEntity({ constitution_display: 'LLP' })).toBe(false)
    expect(isCompanyEntity({ constitution_display: 'Proprietorship' })).toBe(false)
  })
})

describe('bringing the prepared table into A/c Policy', () => {
  const ws = {
    builtAt: '2026-12-01T10:00:00.000Z',
    editedAt: '2026-12-01T10:30:00.000Z',
    parties: [{ id: 'p1', name: 'Mr. A', relation: 'Director' }],
    rows: [
      { id: 'r1', partyId: 'p1', kind: 'txn', nature: 'Loan taken', extracted: 50000, adjustment: 0 },
      { id: 'r2', partyId: 'p1', kind: 'txn', nature: 'Hidden', extracted: 9, adjustment: 0, hidden: true },
    ],
  }

  it('describes the prepared table, or nothing when no row goes into the note', () => {
    expect(preparedTable({ worksheet: ws }, { isCompany: true })).toMatchObject({ parties: 1, rows: 1, total: 50000, editedAt: '2026-12-01T10:30:00.000Z' })
    expect(preparedTable({ worksheet: { ...ws, rows: [ws.rows[1]] } })).toBeNull()
    expect(preparedTable({ worksheet: null })).toBeNull()
  })

  it('asks only for a table newer than A/c Policy, not declined and not snoozed', () => {
    const at = { entityPeriodId: 7, snoozed: new Set() }
    expect(shouldPromptCopy({ worksheet: ws }, at)).toBe(true)
    expect(shouldPromptCopy({ worksheet: ws, sentAt: '2026-12-01T11:00:00.000Z' }, at)).toBe(false) // posted after the last edit
    expect(shouldPromptCopy({ worksheet: ws, sentAt: '2026-12-01T10:00:00.000Z' }, at)).toBe(true) // edited after posting
    expect(shouldPromptCopy({ worksheet: ws, promptDeclinedAt: ws.editedAt }, at)).toBe(false) // No for this version
    expect(shouldPromptCopy({ worksheet: { ...ws, editedAt: '2026-12-01T12:00:00.000Z' }, promptDeclinedAt: ws.editedAt }, at)).toBe(true) // changed since No
    expect(shouldPromptCopy({ worksheet: ws }, { entityPeriodId: 7, snoozed: new Set([`7|${ws.editedAt}`]) })).toBe(false) // Maybe later
    expect(shouldPromptCopy({ worksheet: { ...ws, rows: [ws.rows[1]] } }, at)).toBe(false) // nothing to copy
  })

  it('places the table in the Related Party point, or adds the point', () => {
    const note = { title: 'Policy', points: [{ id: 'a', header: 'Revenue', contentHtml: '<p>x</p>' }, { id: 'b', header: 'Related Party Disclosure', contentHtml: '<p>old</p>' }] }
    const r1 = withRelatedPartyTable(note, '<p>new</p>', { isCompany: true })
    expect(r1.target).toEqual({ exists: true, label: '(b)', header: 'Related Party Disclosure' })
    expect(r1.note.points.map((p) => p.contentHtml)).toEqual(['<p>x</p>', '<p>new</p>'])
    expect(note.points[1].contentHtml).toBe('<p>old</p>') // the original note is not changed
    const r2 = withRelatedPartyTable({ points: [note.points[0]] }, '<p>new</p>', { isCompany: false })
    expect(r2.target).toMatchObject({ exists: false, label: '(b)', header: 'Related Party Transaction' })
    expect(r2.note.points[1]).toMatchObject({ header: 'Related Party Transaction', contentHtml: '<p>new</p>' })
    expect(relatedPartyTarget(note, { isCompany: true })).toEqual(r1.target)
  })
})

describe('Related Party name and the name shown in the note', () => {
  const rp = [{ name: 'Director A Loan' }]
  it('a new party copies the ledger into both names, linked', () => {
    const ws = buildWorksheet({ rpLedgers: rp, summaryRows: [], ledgers: [] })
    expect(ws.parties[0]).toMatchObject({ ledger: 'Director A Loan', rpName: 'Director A Loan', name: 'Director A Loan', nameLinked: true })
  })
  it('a note name changed by hand is kept on rebuild; a linked one follows the Related Party name', () => {
    const prev = buildWorksheet({ rpLedgers: rp, summaryRows: [], ledgers: [] })
    const edited = { ...prev, parties: [{ ...prev.parties[0], rpName: 'Mr A', name: 'Mr A (Director)', nameLinked: false }] }
    expect(buildWorksheet({ rpLedgers: rp, summaryRows: [], ledgers: [], previous: edited }).parties[0]).toMatchObject({ rpName: 'Mr A', name: 'Mr A (Director)', nameLinked: false })
    const linked = { ...prev, parties: [{ ...prev.parties[0], rpName: 'Mr A', name: 'Mr A', nameLinked: true }] }
    expect(buildWorksheet({ rpLedgers: rp, summaryRows: [], ledgers: [], previous: linked }).parties[0]).toMatchObject({ rpName: 'Mr A', name: 'Mr A', nameLinked: true })
  })
  it('a working saved before rpName existed keeps its one name for both', () => {
    const old = { parties: [{ id: 'p1', ledger: 'Director A Loan', name: 'Mr A', relation: 'Director' }], rows: [] }
    expect(buildWorksheet({ rpLedgers: rp, summaryRows: [], ledgers: [], previous: old }).parties[0]).toMatchObject({ id: 'p1', rpName: 'Mr A', name: 'Mr A', nameLinked: true, relation: 'Director' })
  })
})

describe('vouchers kept from Tally', () => {
  const L = (voucherId, ledger, amount, voucherType = 'Payment') => ({ voucherId, date: '2025-05-01', voucherType, voucherNo: '1', ledger, amount })
  const period = { from: '2025-04-01', to: '2026-03-31' }
  const ds1 = { company: 'Synthetic', from: period.from, to: period.to, lines: [L('V1', 'Mr A', 100), L('V1', 'Cash', -100), L('V2', 'Mr A', 50), L('V2', 'Mr B', -50)] }
  it('asks Tally only for ledgers never fetched, and keeps the ones Tally did not have', () => {
    const v = mergeVouchers(null, ds1, ['Mr A', 'Ghost'])
    expect(ledgersToFetch([{ name: 'Mr A' }, { name: 'Ghost' }], v)).toEqual([])
    expect(ledgersToFetch([{ name: 'mr  a' }, { name: 'Mr B' }], v)).toEqual(['Mr B'])
  })
  it('merges a later fetch, replacing a voucher fetched again rather than counting it twice', () => {
    const v1 = mergeVouchers(null, ds1, ['Mr A'])
    const v2 = mergeVouchers(v1, { ...ds1, lines: [L('V2', 'Mr A', 50), L('V2', 'Mr B', -50), L('V3', 'Mr B', 10), L('V3', 'Cash', -10)] }, ['Mr B'])
    expect(v2.lines.filter((l) => l.voucherId === 'V2')).toHaveLength(2)
    expect(new Set(v2.lines.map((l) => l.voucherId))).toEqual(new Set(['V1', 'V2', 'V3']))
    expect(v2.ledgers.map((l) => l.name)).toEqual(['Mr A', 'Mr B'])
    const s = captureSummary(vouchersDataset(v2), v2.fetchedAt, [{ name: 'Mr A' }, { name: 'Mr B' }])
    expect(s.rows.find((r) => r.ledger === 'Mr B' && r.voucherType === 'Payment')).toMatchObject({ count: 2 })
    expect(mergeVouchers(v2, { ...ds1, lines: [L('V9', 'Mr A', 1)] }, ['Mr A'], { replace: true }).lines.map((l) => l.voucherId)).toEqual(['V9'])
  })
  it('drops an unmarked ledger and the vouchers that touch no marked ledger', () => {
    const v = mergeVouchers(null, ds1, ['Mr A', 'Mr B'])
    const p = pruneVouchers(v, [{ name: 'Mr B' }])
    expect(p.ledgers.map((l) => l.name)).toEqual(['Mr B'])
    expect(new Set(p.lines.map((l) => l.voucherId))).toEqual(new Set(['V2']))
  })
  it('belongs to its financial year only', () => {
    const v = mergeVouchers(null, ds1, ['Mr A'])
    expect(storedVouchers({ vouchers: v }, period)).toBe(v)
    expect(storedVouchers({ vouchers: v }, { from: '2024-04-01', to: '2025-03-31' })).toBeNull()
    expect(storedVouchers({}, period)).toBeNull()
  })
})

describe('copying the prepared table keeps the wording of the point (T-147)', () => {
  const A = '<table><tbody><tr><td><p>A new</p></td></tr></tbody></table>'
  const B = '<table><tbody><tr><td><p>B new</p></td></tr></tbody></table>'
  const prepared = `<p>Standard text</p><p>A.</p>${A}<p>B.</p>${B}`
  it('swaps only the tables, in order', () => {
    const mine = '<p>My own words</p><table><tbody><tr><td><p>old A</p></td></tr></tbody></table><p>More of mine</p><table><tbody><tr><td><p>old B</p></td></tr></tbody></table><p>End</p>'
    expect(replaceTablesOnly(mine, prepared)).toBe(`<p>My own words</p>${A}<p>More of mine</p>${B}<p>End</p>`)
  })
  it('adds a missing second table after the last one', () => {
    const mine = '<p>Mine</p><table><tbody><tr><td><p>old</p></td></tr></tbody></table><p>After</p>'
    expect(replaceTablesOnly(mine, prepared)).toBe(`<p>Mine</p>${A}${B}<p>After</p>`)
  })
  it('a point with no table takes the whole prepared body', () => {
    expect(replaceTablesOnly('<p>only words</p>', prepared)).toBe(prepared)
  })
  it('is what Copy / Post to Notes writes into the Related Party point', () => {
    const note = { points: [{ id: 'b', header: 'Related Party Disclosure', contentHtml: '<p>Keep me</p><table><tbody><tr><td><p>old</p></td></tr></tbody></table>' }] }
    const r = withRelatedPartyTable(note, prepared, { isCompany: true })
    expect(r.note.points[0].contentHtml).toBe(`<p>Keep me</p>${A}${B}`)
  })
})
