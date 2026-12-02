import { describe, it, expect } from 'vitest'
import { yearMismatch, pickBranchTB, previousYearOptions, groupPathOf, groupPathText, cleanGroupName, yearLabelOfTB } from './tbYear.js'

const periods = [
  { id: 2, year_label: '2026-27', date_from: '2026-04-01' },
  { id: 1, year_label: '2025-26', date_from: '2025-04-01' },
]
const tb = (id, entity_period_id, branch_name = '', tb_version = 1) => ({ id, entity_period_id, branch_name, tb_version })

describe('year check', () => {
  it('is silent when the Trial Balance is for the selected year', () => {
    expect(yearMismatch(tb(5, 2), periods, 2)).toBeNull()
  })
  it('names both years when they differ', () => {
    expect(yearMismatch(tb(5, 1), periods, 2)).toMatchObject({ tbYear: '2025-26', selectedYear: '2026-27', tbPeriodId: 1, selectedPeriodId: 2 })
  })
  it('stays silent with no Trial Balance or no year to compare', () => {
    expect(yearMismatch(null, periods, 2)).toBeNull()
    expect(yearMismatch(tb(5, null), periods, 2)).toBeNull()
    expect(yearMismatch(tb(5, 1), periods, null)).toBeNull()
  })
  it('reads the year label from the period', () => {
    expect(yearLabelOfTB(tb(5, 1), periods)).toBe('2025-26')
    expect(yearLabelOfTB(tb(5, 9), periods)).toBe('')
  })
})

describe('branch Trial Balance for the selected year', () => {
  const list = [tb(1, 1, 'Delhi'), tb(2, 1, 'Mumbai'), tb(3, 2, 'Delhi', 1), tb(4, 2, 'Delhi', 2), tb(5, 2, 'Mumbai')]
  it('does not open the first Trial Balance of another year', () => {
    expect(pickBranchTB(list, 2).entity_period_id).toBe(2)
  })
  it('keeps the branch that was open and takes its latest version', () => {
    expect(pickBranchTB(list, 2, 'mumbai').id).toBe(5)
    expect(pickBranchTB(list, 2, 'Delhi').id).toBe(4)
  })
  it('falls back to the first branch when that branch has no Trial Balance in the year', () => {
    expect(pickBranchTB(list, 2, 'Chennai').id).toBe(4)
  })
  it('returns null for a year without a Trial Balance', () => {
    expect(pickBranchTB(list, 3)).toBeNull()
  })
})

describe('previous year choices', () => {
  const all = [tb(1, 1), tb(2, 1, '', 2), tb(3, 2), tb(4, 0)]
  it('leaves out the selected year and lists the newest year first, newest version first', () => {
    const ids = previousYearOptions(all, [...periods, { id: 0, year_label: '2024-25', date_from: '2024-04-01' }], 2).map(t => t.id)
    expect(ids).toEqual([2, 1, 4])
  })
})

describe('group path', () => {
  it('removes the hidden Tally marker and repeats', () => {
    expect(cleanGroupName('&#4; Primary')).toBe('Primary')
    expect(cleanGroupName('\u0004Primary')).toBe('Primary')
  })
  it('lists the nearest group first and hides Primary in the cell text', () => {
    const row = { parent: 'Sundry Debtors', group_parent: 'Sundry Debtors', group_parent_1: 'Current Assets', group_parent_2: '&#4; Primary' }
    expect(groupPathOf(row)).toEqual(['Sundry Debtors', 'Current Assets', 'Primary'])
    expect(groupPathText(row)).toBe('Sundry Debtors › Current Assets')
    expect(groupPathText(row, { withPrimary: true })).toBe('Sundry Debtors › Current Assets › Primary')
  })
  it('keeps a lone Primary group', () => {
    expect(groupPathText({ parent: '&#4; Primary' })).toBe('Primary')
  })
})
