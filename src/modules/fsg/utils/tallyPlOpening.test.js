// T-130: the Profit & Loss A/c's opening is Tally's own closing on the day before the period.
import { describe, expect, it } from 'vitest'
import { parseTallyTBXml, periodiseTallyRows } from '../../../../electron/fsg/services/tally-odbc.js'

const xml = (o, d, c, cl) => `<LEDGER NAME="Profit &amp; Loss A/c"><OPENINGBALANCE>${o}</OPENINGBALANCE><DEBITTOTALS>${d}</DEBITTOTALS><CREDITTOTALS>${c}</CREDITTOTALS><CLOSINGBALANCE>${cl}</CLOSINGBALANCE></LEDGER>`
const run = (a, b) => periodiseTallyRows(parseTallyTBXml(a), parseTallyTBXml(b)).rows[0]

describe('Profit & Loss A/c opening (T-130)', () => {
  it('includes last year\'s loss', () => {
    const r = run(xml('-1.23', '', '', '-2614891.37'), xml('-0.77', '', '7217357.00', '-1.23'))
    expect(r.opening_net).toBeCloseTo(1.23)
    expect(r.closing_net).toBeCloseTo(1.23)
  })
  it('keeps entries of the year', () => {
    const r = run(xml('0', '-14242577.16', '', '-28136166.82'), xml('0', '', '14242577.16', '0'))
    expect(r.opening_net).toBeCloseTo(0)
    expect(r.closing_net).toBeCloseTo(14242577.16)
  })
})
