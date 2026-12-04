// T-122: Tally groups read from the top down, so one filter on Tally Group 1 gives a main group's total.
import { describe, expect, it } from 'vitest'
import { tallyGroupPath, groupDepth, groupColumns, groupTotals, cleanGroupName, VERA_STOCK_GROUP } from '../../../../electron/fsg/shared/tallyGroups.js'

const PRIMARY = '&#4; Primary'
const led = (bottomUp, extra = {}) => {
  const cols = ['parent', 'group_parent', 'group_parent_1', 'group_parent_2', 'group_parent_3']
  const r = { ...extra }
  bottomUp.forEach((g, i) => { r[cols[i]] = g })
  return r
}

describe('tallyGroupPath', () => {
  it('puts the main group first whatever column Tally left it in', () => {
    expect(tallyGroupPath(led(['Sales Accounts', PRIMARY]))).toEqual(['Sales Accounts'])
    expect(tallyGroupPath(led(['SALE OF VEHICLE', 'Sales Accounts', PRIMARY]))).toEqual(['Sales Accounts', 'SALE OF VEHICLE'])
    expect(tallyGroupPath(led(['BAPL-SURI', 'BRANCH STOCK TRANSFER', 'Sales Accounts', PRIMARY])))
      .toEqual(['Sales Accounts', 'BRANCH STOCK TRANSFER', 'BAPL-SURI'])
  })
  it('drops the hidden character Tally sends with Primary', () => {
    expect(cleanGroupName('&#4; Primary')).toBe('Primary')
    expect(tallyGroupPath(led(['Mul Control', 'Sundry Creditors', 'Current Liabilities', PRIMARY])))
      .toEqual(['Current Liabilities', 'Sundry Creditors', 'Mul Control'])
  })
  it('shows a ledger directly under Primary (Profit & Loss A/c) as a line of its own, as Tally does', () => {
    expect(tallyGroupPath({ name: 'Profit & Loss A/c', parent: PRIMARY, group_parent: '' })).toEqual(['Profit & Loss A/c'])
  })
  it('labels rows VERA added instead of mixing them into a Tally group', () => {
    expect(tallyGroupPath({ upload_nature: 'Stock Entry', name: 'Closing Stock - BS' })).toEqual([VERA_STOCK_GROUP])
  })
})

describe('groupTotals', () => {
  it('totals each group and sub-group, tree order', () => {
    const items = [
      { path: ['Sales Accounts', 'SALE OF VEHICLE'], opening: 0, debit: 10, credit: 110, closing: 100 },
      { path: ['Sales Accounts', 'BRANCH STOCK TRANSFER', 'BAPL-SURI'], opening: 0, debit: 0, credit: 50, closing: 50 },
      { path: ['Sales Accounts'], opening: 0, debit: 0, credit: 7, closing: 7 },
      { path: ['Indirect Expenses', 'Conveyance'], opening: 0, debit: 30, credit: 0, closing: -30 },
    ]
    const t = groupTotals(items)
    expect(t.map(x => [x.level, x.name, x.ledgers, x.closing])).toEqual([
      [1, 'Indirect Expenses', 1, -30],
      [2, 'Conveyance', 1, -30],
      [1, 'Sales Accounts', 3, 157],
      [2, 'BRANCH STOCK TRANSFER', 1, 50],
      [3, 'BAPL-SURI', 1, 50],
      [2, 'SALE OF VEHICLE', 1, 100],
    ])
    expect(groupDepth(items.map(i => i.path))).toBe(3)
    expect(groupColumns(['Sales Accounts'], 3)).toEqual({ 'Tally Group 1': 'Sales Accounts', 'Tally Group 2': '', 'Tally Group 3': '' })
  })
})
