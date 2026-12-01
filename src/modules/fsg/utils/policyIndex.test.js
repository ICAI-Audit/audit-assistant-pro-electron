import { describe, it, expect } from 'vitest'
import { htmlToPlainText, policyIndexEntries, searchPolicyIndex } from './policyIndex'

const points = [
  { id: 'p1', header: 'Method of Accounting', contentHtml: '<p>The accounts are prepared on the accrual basis.</p>' },
  { id: 'p2', header: 'Use of Estimates', contentHtml: '<p>Estimates &amp; judgements are reviewed.</p>' },
  { id: 'p3', header: 'Inventories', contentHtml: '<ul><li>Valued at lower of cost and <b>net realisable value</b></li></ul>' },
  { id: 'p4', header: 'Financial Ratios', contentHtml: '<table><tr><td>Current Ratio</td></tr></table>', comments: [{ id: 'c1', html: '<p>Variance explained by higher debtors.</p>' }] },
]
const entries = policyIndexEntries(points)
const ids = (q) => searchPolicyIndex(entries, q).map((e) => e.id)

describe('policy index', () => {
  it('letters entries as printed and numbers them by position', () => {
    expect(entries.map((e) => e.no)).toEqual(['(a)', '(b)', '(c)', '(d)'])
    expect(entries[2]).toMatchObject({ serial: 3, label: 'Inventories' })
  })

  it('drops tags and entities from the body text', () => {
    expect(htmlToPlainText('<p>A&nbsp;&amp;&nbsp;B</p><p>C</p>')).toBe('A & B C')
  })

  it('finds every entry for an empty query', () => {
    expect(ids('  ')).toEqual(['p1', 'p2', 'p3', 'p4'])
  })

  it('finds a point by its printed letter only when given in brackets', () => {
    expect(ids('(c)')).toEqual(['p3'])
    expect(ids('c)')).toEqual(['p3'])
    expect(ids('(z)')).toEqual([])
  })

  it('finds a point by its position, then text containing the number', () => {
    expect(ids('3')).toEqual(['p3'])
    expect(ids('(2)')).toEqual(['p2'])
  })

  it('lists a bare letter match first, then text matches', () => {
    expect(ids('b')[0]).toBe('p2')
    expect(ids('b').length).toBeGreaterThan(1)
  })

  it('finds by heading, body and ratio comments, case-insensitively', () => {
    expect(ids('inventor')).toEqual(['p3'])
    expect(ids('NET REALISABLE')).toEqual(['p3'])
    expect(ids('accrual')).toEqual(['p1'])
    expect(ids('estimates & judgements')).toEqual(['p2'])
    expect(ids('higher debtors')).toEqual(['p4'])
    expect(ids('nothing like this')).toEqual([])
  })
})
