import { describe, expect, it } from 'vitest'
import { noteLabel, regulatoryStart } from './pointSections'

const pts = (...headers) => headers.map((header, i) => ({ id: `p${i}`, header }))

describe('Additional Regulatory Information section', () => {
  const note = { points: pts('Overview', 'Use of Estimates', 'Financial Ratios', 'Regrouping', 'Wilful Defaulter') }

  it('starts at the Financial Ratios point and restarts the lettering at (a)', () => {
    expect(regulatoryStart(note)).toBe(2)
    expect([0, 1, 2, 3, 4].map((i) => noteLabel(note, i))).toEqual(['(a)', '(b)', '(a)', '(b)', '(c)'])
  })

  it('has no second section without a Financial Ratios point (non-corporate notes)', () => {
    const plain = { points: pts('Method of Accounting', 'Depreciation') }
    expect(regulatoryStart(plain)).toBe(-1)
    expect(noteLabel(plain, 1)).toBe('(b)')
  })

  it('a Company note whose Financial Ratios point was renamed still splits at point (p)', () => {
    const headers = Array.from({ length: 18 }, (_, i) => `Point ${i}`)
    const renamed = { title: 'Significant Accounting Policies & Additional Regulatory Information', points: pts(...headers) }
    expect(regulatoryStart(renamed)).toBe(15)
    expect(noteLabel(renamed, 15)).toBe('(a)')
    expect(regulatoryStart({ title: 'Significant Accounting Policies', points: pts(...headers) })).toBe(-1)
  })

  it('a stored start wins over the heading, and a stale one is ignored', () => {
    expect(regulatoryStart({ ...note, regulatoryStart: 0 })).toBe(0)
    expect(regulatoryStart({ ...note, regulatoryStart: 3 })).toBe(3)
    expect(regulatoryStart({ ...note, regulatoryStart: 99 })).toBe(-1)
    expect(regulatoryStart({ points: [] })).toBe(-1)
  })

  it('retains an empty regulatory tab at the end and when all points are removed', () => {
    expect(regulatoryStart({ ...note, regulatoryStart: note.points.length })).toBe(note.points.length)
    expect(regulatoryStart({ points: [], regulatoryStart: 0 })).toBe(0)
  })
})
