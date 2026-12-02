import { describe, it, expect } from 'vitest'
import {
  nextAjeNo, parseAmount, toPaise, totalsOf, balancingAmount, checkLines, postBlockers, defaultAjeDate, dateInPeriod, periodBounds,
  ledgerEffects, ajeTagText, revisedBalance, buildReversal, canReverse, reimportChanges, riskKindOf, newLine, showDate,
} from './aje.js'

const period = { date_from: '2026-04-01', date_till: '2027-03-31' }
const line = (side, key, amount, name = key) => ({ ...newLine(side), ledger_key: key, ledger_name: name, amount })

describe('AJE number', () => {
  it('is sequential, drafts and reversals included, and never reused', () => {
    expect(nextAjeNo([])).toBe('AJE-001')
    expect(nextAjeNo([{ no: 'AJE-001' }, { no: 'AJE-002', status: 'draft' }])).toBe('AJE-003')
    expect(nextAjeNo([{ no: 'AJE-009' }])).toBe('AJE-010')
  })
})

describe('AJE date', () => {
  it('starts at the period end and must stay inside the period', () => {
    expect(defaultAjeDate(period)).toBe('2027-03-31')
    expect(dateInPeriod('2026-04-01', period)).toBe(true)
    expect(dateInPeriod('2027-03-31', period)).toBe(true)
    expect(dateInPeriod('2026-03-31', period)).toBe(false)
    expect(dateInPeriod('2027-04-01', period)).toBe(false)
    expect(dateInPeriod('2027-02-30', period)).toBe(false)
    expect(dateInPeriod('', period)).toBe(false)
  })
  it('reads the period from the entity period row and shows dates as dd-mm-yyyy', () => {
    expect(periodBounds(period)).toEqual({ start: '2026-04-01', end: '2027-03-31' })
    expect(periodBounds(null)).toBeNull()
    expect(showDate('2027-03-31')).toBe('31-03-2027')
  })
})

describe('amounts', () => {
  it('reads Indian-grouped text and rejects what is not an amount', () => {
    expect(parseAmount('1,23,456.78')).toBe(123456.78)
    expect(parseAmount(' 40000 ')).toBe(40000)
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('-5')).toBe(-5)
  })
  it('adds in paise so 0.10 + 0.20 equals 0.30', () => {
    const t = totalsOf([line('dr', 'a', '0.10'), line('dr', 'b', '0.20'), line('cr', 'c', '0.30')])
    expect(t.diffPaise).toBe(0)
    expect(toPaise(0.1) + toPaise(0.2)).toBe(toPaise(0.3))
  })
  it('the "=" key fills the amount that balances the entry', () => {
    const lines = [line('dr', 'a', '40000'), line('dr', 'b', '15000'), line('cr', 'c', '40000'), line('cr', 'd', '')]
    expect(balancingAmount(lines, 3)).toBe(15000)
    expect(balancingAmount([line('dr', 'a', '99'), line('cr', 'b', '10')], 0)).toBe(10)
    expect(balancingAmount([line('dr', 'a', '10'), line('dr', 'b', '5'), line('cr', 'c', '3')], 0)).toBeNull()
  })
})

describe('guards', () => {
  it('zero, negative, blank and missing ledgers are errors that block Post', () => {
    const lines = [line('dr', 'a', '0'), line('cr', 'b', '-5'), line('cr', 'c', ''), { ...newLine('dr'), amount: '10' }]
    const c = checkLines(lines)
    expect(c.errors).toBe(4)
    expect(c.byLine[lines[0].id].errors[0]).toMatch(/more than 0.00/)
  })
  it('the same ledger on both sides, or twice on one side, is a warning only', () => {
    const lines = [line('dr', 'sal', '100'), line('cr', 'sal', '100'), line('dr', 'int', '5'), line('dr', 'int', '6'), line('cr', 'x', '11')]
    const c = checkLines(lines)
    expect(c.errors).toBe(0)
    expect(c.byLine[lines[0].id].warnings.join(' ')).toMatch(/both Dr and Cr/)
    expect(c.byLine[lines[2].id].warnings.join(' ')).toMatch(/already a debit line/)
  })
  it('bank, cash and GST ledgers carry a warning', () => {
    expect(riskKindOf({ ledger_name: 'Bank of India CC A/c' })).toBe('bank')
    expect(riskKindOf({ ledger_name: 'Cash in Hand' })).toBe('cash')
    expect(riskKindOf({ ledger_name: 'GST Input Credit' })).toBe('gst')
    expect(riskKindOf({ ledger_name: 'Salaries' })).toBeNull()
    const lines = [line('dr', 'b', '10', 'HDFC Bank'), line('cr', 'x', '10', 'Interest Accrued')]
    const c = checkLines(lines)
    expect(c.errors).toBe(0)
    expect(c.warnings).toBe(1)
  })
})

describe('Post', () => {
  const ok = [line('dr', 'sal', '40000', 'Salaries'), line('cr', 'out', '40000', 'Outstanding Salaries')]
  it('is allowed only when Dr = Cr exactly, with a Dr and a Cr line, a reason and a date in the period', () => {
    expect(postBlockers({ lines: ok, date: '2027-03-31', period, reason: 'Accrual' })).toEqual([])
    expect(postBlockers({ lines: [...ok, line('dr', 'z', '0.01')], date: '2027-03-31', period, reason: 'Accrual' }).join(' ')).toMatch(/Difference is 0.01/)
    expect(postBlockers({ lines: [ok[0]], date: '2027-03-31', period, reason: 'Accrual' }).join(' ')).toMatch(/one debit line and one credit line/)
    expect(postBlockers({ lines: ok, date: '2027-03-31', period, reason: '' }).join(' ')).toMatch(/Choose a reason/)
    expect(postBlockers({ lines: ok, date: '2028-01-01', period, reason: 'Accrual' }).join(' ')).toMatch(/must fall in the period/)
  })
  it('warnings do not block it', () => {
    const lines = [line('dr', 'b', '10', 'Bank A/c'), line('cr', 'x', '10', 'Accrued')]
    expect(postBlockers({ lines, date: '2027-03-31', period, reason: 'Provision' })).toEqual([])
  })
})

describe('effect on ledgers', () => {
  const e1 = { id: 1, no: 'AJE-001', status: 'posted', lines: [{ side: 'dr', ledger_key: 'sal', amount: '40000' }, { side: 'cr', ledger_key: 'out', amount: '40000' }] }
  const e2 = { id: 2, no: 'AJE-002', status: 'posted', lines: [{ side: 'dr', ledger_key: 'sal', amount: '1000' }, { side: 'cr', ledger_key: 'x', amount: '1000' }] }
  const draft = { id: 3, no: 'AJE-003', status: 'draft', lines: [{ side: 'dr', ledger_key: 'sal', amount: '9' }] }
  it('sums posted entries per ledger; a draft has no effect and no tag', () => {
    const eff = ledgerEffects([e1, e2, draft])
    expect(eff.get('sal').dr).toBe(41000)
    expect(eff.get('out').cr).toBe(40000)
    expect(ajeTagText(eff.get('sal'))).toBe('AJE-001 +1')
    expect(ajeTagText(eff.get('out'))).toBe('AJE-001')
    expect(ajeTagText(undefined)).toBe('')
  })
  it('revised balance = closing balance + AJE effect (balances are Cr positive)', () => {
    const eff = ledgerEffects([e1])
    expect(revisedBalance(-1840000, eff.get('sal'))).toBe(-1880000)
    expect(revisedBalance(0, eff.get('out'))).toBe(40000)
    expect(revisedBalance(5, undefined)).toBe(5)
  })
  it('a reversal is a new linked entry on the opposite sides, and the pair nets to nothing', () => {
    expect(canReverse(e1)).toBe(true)
    const rev = buildReversal(e1, { no: 'AJE-004', date: '2027-03-31', by: 'Prateek K', at: 'x' })
    expect(rev.reverses_id).toBe(1)
    expect(rev.lines.map(l => l.side)).toEqual(['cr', 'dr'])
    const eff = ledgerEffects([{ ...e1, status: 'reversed', reversal_id: 4 }, { ...rev, id: 4 }])
    const sal = eff.get('sal')
    expect(sal.dr).toBe(40000)
    expect(sal.cr).toBe(40000)
    expect(revisedBalance(-1840000, sal)).toBe(-1840000)
    expect(canReverse({ ...e1, status: 'reversed' })).toBe(false)
    expect(canReverse({ ...rev, id: 4 })).toBe(false)
  })
})

describe('re-import notice', () => {
  it('lists ledgers with an entry whose imported balance changed', () => {
    const eff = ledgerEffects([{ id: 1, no: 'AJE-002', status: 'posted', lines: [{ side: 'dr', ledger_key: 'sal', amount: 1 }, { side: 'cr', ledger_key: 'out', amount: 1 }, { side: 'cr', ledger_key: 'same', amount: 1 }] }])
    const changes = reimportChanges({ sal: 1840000, out: 0, same: 5 }, { sal: 1890000, out: 40000, same: 5, other: 9 }, eff)
    expect(changes.map(c => c.ledger_key)).toEqual(['out', 'sal'])
    expect(changes.find(c => c.ledger_key === 'sal').change).toBe(50000)
    expect(changes[0].entries[0].no).toBe('AJE-002')
  })
})
