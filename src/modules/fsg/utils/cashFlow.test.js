import { describe, expect, it } from 'vitest'
import { buildCashFlow, CFS_LAYOUT, movementLabel, moveCustomRow } from './cashFlow'

const label = (id) => CFS_LAYOUT.find(r => r.id === id).label

describe('Cash Flow wording (T-144)', () => {
  it('says only what happened, in brackets for an outflow', () => {
    expect(movementLabel(label('w_inv'), -500, 0)).toBe('(Increase) in inventories')
    expect(movementLabel(label('w_inv'), 500, 0)).toBe('Decrease in inventories')
    expect(movementLabel(label('w_tp'), 500, 0)).toBe('Increase in trade payables')
    expect(movementLabel(label('w_tp'), -500, 0)).toBe('(Decrease) in trade payables')
    expect(movementLabel(label('t_net'), -1, -9)).toBe('Net (decrease) in cash and cash equivalents (A + B + C)')
    expect(movementLabel(label('t_net'), 9, 0)).toBe('Net increase in cash and cash equivalents (A + B + C)')
  })
  it('keeps both words when the two years moved opposite ways, or there is nothing', () => {
    expect(movementLabel(label('w_inv'), -500, 300)).toBe(label('w_inv'))
    expect(movementLabel(label('w_inv'), 0, 0)).toBe(label('w_inv'))
    expect(movementLabel(label('b_ppe'), -500, 0)).toBe(label('b_ppe'))
  })
  it('uses the year that has a figure', () => {
    expect(movementLabel(label('w_tr'), 0, -10)).toBe('(Increase) in trade receivables')
  })
})

describe('Moving a row of your own (T-144)', () => {
  const rows = [{ id: 'x', section: 'B', label: 'X' }, { id: 'y', section: 'C', label: 'Y' }, { id: 'z', section: 'B', label: 'Z' }]
  const order = (custom) => buildCashFlow({}, { custom }).rows.filter(r => r.kind !== 'head' && r.kind !== 'caption').map(r => r.custom ? r.customId : r.id)
  it('moves up among the rows of its section', () => {
    const once = moveCustomRow(rows, 'x', -1)
    expect(once.find(c => c.id === 'x').before).toBe('b_div')
    const o = order(once)
    expect(o.indexOf('x')).toBe(o.indexOf('b_div') - 1)
    expect(o.indexOf('z')).toBe(o.indexOf('t_inv') - 1)
  })
  it('never leaves its section', () => {
    let list = rows
    for (let i = 0; i < 20; i++) list = moveCustomRow(list, 'x', -1)
    const o = order(list)
    expect(o.indexOf('x')).toBe(o.indexOf('b_ppe') - 1)
    expect(o.indexOf('x')).toBeGreaterThan(o.indexOf('t_op'))
    for (let i = 0; i < 20; i++) list = moveCustomRow(list, 'y', 1)
    expect(order(list).indexOf('y')).toBe(order(list).indexOf('t_fin') - 1)
    expect(list.find(c => c.id === 'y').section).toBe('C')
  })
  it('two rows of your own change places', () => {
    const o = order(moveCustomRow(rows, 'z', -1))
    expect(o.indexOf('z')).toBeLessThan(o.indexOf('x'))
  })
  it('keeps the totals', () => {
    const withFig = [{ id: 'x', section: 'B', label: 'X', cy: 100 }]
    const a = buildCashFlow({}, { custom: withFig }).cy.t_inv
    const b = buildCashFlow({}, { custom: moveCustomRow(withFig, 'x', -1) }).cy.t_inv
    expect(a).toBe(100)
    expect(b).toBe(100)
  })
})
