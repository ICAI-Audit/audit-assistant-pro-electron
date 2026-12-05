import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx-js-style'
import { buildPolicyFilledWorkbook, parsePolicyWorkbook, POLICY_CATEGORIES, POLICY_HEADERS } from './policyWorkbook'
import { noteLabel, regulatoryStart } from './pointSections'

const [policy, other] = POLICY_CATEGORIES
const workbook = (rows, headers = POLICY_HEADERS) => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...rows]), 'Policy')
  return XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
}

describe('Policy Excel disclosure categories', () => {
  it('groups mixed rows into the two tabs and keeps paragraphs, bullets and order within each', () => {
    const parsed = parsePolicyWorkbook(workbook([
      [other, 'Custom disclosure', 'Paragraph', 'Disclosure text'],
      [policy, 'Basis', 'Paragraph', 'Policy text'],
      ['', '', 'Bullet', 'First\nSecond'],
      [other, 'Another disclosure', 'Paragraph', 'Other text'],
      [policy, 'Estimates', 'Paragraph', 'Estimates text'],
    ]))
    expect(parsed.errors).toEqual([])
    expect(parsed.points.map(p => p.header)).toEqual(['Basis', 'Estimates', 'Custom disclosure', 'Another disclosure'])
    expect(parsed.regulatoryStart).toBe(2)
    expect(parsed.points[0].contentHtml).toContain('<li><p>Second</p></li>')
    expect(parsed.points[2].contentHtml).toBe('<p>Disclosure text</p>')
    expect(parsed.points.map((_, i) => noteLabel(parsed, i))).toEqual(['(a)', '(b)', '(a)', '(b)'])
  })

  it('round trips the explicit split even after regulatory headings were renamed', () => {
    const note = { regulatoryStart: 1, points: [
      { header: 'Policy', contentHtml: '<p>Policy wording</p>' },
      { header: 'Custom disclosure', contentHtml: '<p>Disclosure wording</p>' },
    ] }
    const wb = buildPolicyFilledWorkbook(note)
    const rows = XLSX.utils.sheet_to_json(wb.Sheets.Policy, { header: 1 })
    expect(rows[0]).toEqual(POLICY_HEADERS)
    expect(rows[1][0]).toBe(policy)
    expect(rows[2][0]).toBe(other)
    const back = parsePolicyWorkbook(wb, note)
    expect(back.regulatoryStart).toBe(1)
    expect(back.points.map(p => p.contentHtml)).toEqual(note.points.map(p => p.contentHtml))
  })

  it('keeps same-named tables from their own tab', () => {
    const note = { regulatoryStart: 1, points: [
      { header: 'Shared heading', contentHtml: '<table><tr><td>Policy table</td></tr></table>' },
      { header: 'Shared heading', contentHtml: '<table><tr><td>Disclosure table</td></tr></table>' },
    ] }
    const back = parsePolicyWorkbook(buildPolicyFilledWorkbook(note), note)
    expect(back.warnings).toEqual([])
    expect(back.points.map(p => p.contentHtml)).toEqual(note.points.map(p => p.contentHtml))
  })

  it('supports only other disclosures, including a split at the first point', () => {
    const back = parsePolicyWorkbook(workbook([[other, 'Custom disclosure', 'Paragraph', 'Other text']]))
    expect(back.errors).toEqual([])
    expect(back.regulatoryStart).toBe(0)
    expect(regulatoryStart(back)).toBe(0)
    expect(noteLabel(back, 0)).toBe('(a)')
  })

  it('preserves the table when a uniquely named section is reclassified to Other Disclosure', () => {
    const note = { regulatoryStart: -1, points: [
      { header: 'Financial Ratios', contentHtml: '<table><tr><td>Saved ratio</td></tr></table>' },
    ] }
    const back = parsePolicyWorkbook(workbook([[other, 'Financial Ratios', 'Table', '']]), note)
    expect(back.warnings).toEqual([])
    expect(back.points[0].contentHtml).toBe(note.points[0].contentHtml)
    expect(back.regulatoryStart).toBe(0)
  })

  it('honours all-policy classification even with a Financial Ratios heading', () => {
    const back = parsePolicyWorkbook(workbook([[policy, 'Basis', '', 'Text'], [policy, 'Financial Ratios', '', 'Text']]))
    expect(back.regulatoryStart).toBe(-1)
    expect(regulatoryStart(back)).toBe(-1)
  })

  it.each([
    [['Unknown category', 'Heading', 'Paragraph', 'Text']],
    [['', 'Heading', 'Paragraph', 'Text']],
    [[other, '', 'Paragraph', 'Orphan text']],
    [[policy, 'Basis', '', 'Text'], [other, '', '', 'Changed category without heading']],
  ])('refuses invalid classifications without returning replacement points: %j', (...rows) => {
    const back = parsePolicyWorkbook(workbook(rows))
    expect(back.errors.length).toBeGreaterThan(0)
    expect(back.points).toEqual([])
  })

  it('continues to read the older three-column template', () => {
    const back = parsePolicyWorkbook(workbook([['Basis', 'Paragraph', 'Legacy wording']], ['Section heading', 'Type', 'Text']))
    expect(back.errors).toEqual([])
    expect(back.points[0].contentHtml).toBe('<p>Legacy wording</p>')
    expect(back.regulatoryStart).toBeUndefined()
  })

  const protectedNote = () => ({
    regulatoryStart: 1, ratioAutoSnapshot: { current: { cy: 1.23 } },
    points: [
      { id: 'basis', header: 'Basis', contentHtml: '<p>Original policy</p>' },
      { id: 'ratio', header: 'Financial Ratios', contentHtml: '<p><strong>CA wording</strong></p><table><tr><td style="background-color:yellow">1.23</td></tr></table>', comments: [{ html: '<p>Ratio review</p>' }] },
      { id: 'rpt', header: 'Related Party Disclosure', contentHtml: '<p>Saved relationships and basis</p><table><tr><td>1,50,000.00</td></tr></table>', comments: [{ html: '<p>RPT review</p>' }] },
    ],
  })

  it('changes the ratio/RPT sequence without changing any saved disclosure fields', () => {
    const note = protectedNote()
    const before = JSON.stringify(note)
    const back = parsePolicyWorkbook(workbook([
      [policy, 'Basis', '', 'Revised policy'],
      [other, 'RPT', 'Paragraph', 'Stale template disclosure'],
      [other, 'Custom disclosure', '', 'Custom text'],
      [other, '(q) Financial Ratios', 'Paragraph', 'Stale ratio figures'],
    ]), note)
    expect(back.errors).toEqual([])
    expect(back.regulatoryStart).toBe(1)
    expect(back.points[0].contentHtml).toBe('<p>Revised policy</p>')
    expect(back.points[1]).toEqual(note.points[2])
    expect(back.points[3]).toEqual(note.points[1])
    expect(JSON.stringify(note)).toBe(before)
  })

  it('retains omitted protected disclosures rather than deleting them on upload', () => {
    const note = protectedNote()
    const back = parsePolicyWorkbook(workbook([[policy, 'Basis', '', 'New policy']]), note)
    expect(back.points.slice(1)).toEqual(note.points.slice(1))
    expect(back.regulatoryStart).toBe(1)
    expect(back.warnings.filter(w => w.includes('omitted'))).toHaveLength(2)
  })

  it('also protects disclosures from legacy files and keeps them under Additional Regulatory Information', () => {
    const note = protectedNote()
    const back = parsePolicyWorkbook(workbook([
      ['Financial Ratios', 'Paragraph', 'Replace the ratios'],
      ['Related Party Disclosure', 'Paragraph', 'Replace RPT'],
    ], ['Section heading', 'Type', 'Text']), note)
    expect(back.points).toEqual(note.points.slice(1))
    expect(back.regulatoryStart).toBe(0)
  })

  it('refuses duplicate protected section headings rather than applying an ambiguous replacement', () => {
    const note = protectedNote()
    const back = parsePolicyWorkbook(workbook([
      [other, 'Financial Ratios', '', 'First'],
      [other, 'Financial Ratios', '', 'Second'],
    ]), note)
    expect(back.errors.length).toBeGreaterThan(0)
    expect(back.points).toEqual([])
  })
})
