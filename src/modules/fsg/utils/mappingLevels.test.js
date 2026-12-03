import { describe, expect, it } from 'vitest'
import { alieOfMapping1, alieOfRow, firstMissing, levelState, mapping1Options } from './mappingLevels'
import { stockLedgersAtOpening } from '../../../../electron/fsg/shared/stockLedgers.js'

const lf = [
  { id: 1, alie: 'ASSETS', level1: 'Current assets', level2: 'Inventories', level3: 'Closing Stock (BS)' },
  { id: 2, alie: 'ASSETS', level1: 'Current assets', level2: 'Trade receivables', level3: 'Secured / Unsecured' },
  { id: 3, alie: 'Expenses', level1: 'Finance costs', level2: null, level3: null },
  { id: 4, alie: 'EQUITY AND LIABILITIES', level1: 'Non-current liabilities', level2: 'Borrowings', level3: 'Term loans', level5: 'from banks / from others' },
]

describe('mapping levels (T-127)', () => {
  it('lists only the chosen side', () => {
    expect(mapping1Options(lf, 'ASSETS')).toEqual(['Current assets'])
    expect(mapping1Options(lf, '')).toEqual([])
    expect(mapping1Options(lf, 'Income', [{ mapping1_resultant: 'My line', alie: 'Income' }, { mapping1_resultant: 'Other', alie: 'ASSETS' }])).toEqual(['My line'])
  })
  it('finds a ledger side', () => {
    expect(alieOfMapping1(lf, 'Finance costs')).toBe('Expenses')
    expect(alieOfRow(lf, { mapping1_resultant: 'My line', alie: 'Income' })).toBe('Income')
  })
  it('requires a level only where the format has it', () => {
    expect(levelState(lf, { m1: 'Finance costs' })[2]).toEqual({ show: false, required: false })
    let s = levelState(lf, { m1: 'Current assets' })
    expect(s[2].required).toBe(true)
    expect(s[3].show).toBe(false)
    s = levelState(lf, { m1: 'Current assets', m2: 'Trade receivables' })
    expect(s[3].required).toBe(true)
    s = levelState(lf, { m1: 'Non-current liabilities', m2: 'Borrowings', m3: 'Term loans' })
    expect(s[5]).toMatchObject({ show: true, required: true, options: ['from banks', 'from others'] })
    expect(s[4].show).toBe(false)
    expect(firstMissing(s, { alie: 'x', m1: 'a', m2: 'b', m3: 'c' })).toBe('Mapping 5')
    expect(levelState(lf, { m1: 'Custom' })[2]).toEqual({ show: true, required: false })
  })
})

describe('stock ledgers at opening value on import (T-128)', () => {
  const rows = () => [
    { name: 'Stock', parent: 'Stock-in-hand', opening_balance: -500, closing_balance: -120, debit: 0, credit: 380 },
    { name: 'Others', parent: 'x', opening_balance: 500, closing_balance: 500 },
  ]
  it('makes the Trial Balance match', () => {
    const r = rows()
    expect(stockLedgersAtOpening(r)).toMatchObject({ applied: true, ledgers: 1, closingStock: 120 })
    expect(r.reduce((s, x) => s + x.closing_balance, 0)).toBe(0)
  })
  it('leaves a Trial Balance that already matches', () => {
    const r = rows()
    r[1].closing_balance = 120
    expect(stockLedgersAtOpening(r).applied).toBe(false)
    expect(r[0].closing_balance).toBe(-120)
  })
})
