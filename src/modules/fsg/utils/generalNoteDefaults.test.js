import { describe, expect, it } from 'vitest'
import { defaultGeneralNote, resetGeneralNote, withNonCompanySections, markBlanks, unmarkFilled, withMarkedBlanks } from './generalNoteDefaults'
import { regulatoryStart, noteLabel } from './pointSections'
import { buildPolicyFilledWorkbook, parsePolicyWorkbook } from './policyWorkbook'
import { computeRatios } from './ratios'

const company = { name: 'Synthetic & Sons <Limited>', constitution_display: 'Company' }
const ratios = computeRatios(null)

describe('owner company default policy', () => {
  it('uses the workbook categories rather than the late Financial Ratios heading', () => {
    const note = defaultGeneralNote(company)
    expect(note.points).toHaveLength(41)
    expect(regulatoryStart(note)).toBe(18)
    expect(note.points[18].header).toBe('Expenditure in Foreign Currency')
    expect(noteLabel(note, 18)).toBe('(a)')
    expect(note.points[1].contentHtml).toContain('Companies (Accounting Standards) Rules, 2021')
    expect(note.points[15].header).toBe('Taxes on Income- only if MAT is applicable')
    expect(note.points.at(-2).header).toContain('if Company is an SMC')
  })

  it('fills only the name blank safely, retains alternatives and gives each note independent points', () => {
    const first = defaultGeneralNote(company)
    const second = defaultGeneralNote({ ...company, name: 'Second Company' })
    expect(first.points[0].contentHtml).toContain('Synthetic &amp; Sons &lt;Limited&gt; was incorporated')
    expect(first.points[5].contentHtml).toContain('(WDV)/straight line method (SLM)')
    expect(first.points[1].contentHtml).toContain('Hundreds/ Thousands/Lakhs/Crores')
    first.points[0].contentHtml = '<p>User override</p>'
    expect(second.points[0].contentHtml).toContain('Second Company was incorporated')
    expect(new Set([...first.points, ...second.points].map(p => p.id)).size).toBe(82)
  })

  it('provides real editable ratio and related-party tables under regulatory information', () => {
    const note = defaultGeneralNote(company)
    for (const heading of ['Financial Ratios', 'Related Party Disclosure']) {
      const index = note.points.findIndex(p => p.header === heading)
      expect(index).toBeGreaterThanOrEqual(18)
      expect(note.points[index].contentHtml).toContain('<table>')
      expect(note.points[index].contentHtml).not.toContain('[Table - kept')
    }
    expect(note.points.at(-1).contentHtml.match(/<table>/g)).toHaveLength(2)
  })

  it.each(['Partnership', 'Proprietorship', 'LLP'])('keeps the previous %s default separate', constitution_display => {
    const note = defaultGeneralNote({ constitution_display })
    expect(note.title).toBe('Significant Accounting Policies & Additional Regulatory Information')
    expect(note.points).toHaveLength(10)
    expect(note.points[0].header).toBe('Method of Accounting')
    expect(note.points.at(-2).header).toBe('Related Party Transaction')
    expect(regulatoryStart(note)).toBe(8)
    expect(noteLabel(note, 8)).toBe('(a)')
    expect(noteLabel(note, 9)).toBe('(b)')
    expect(note.points.some(p => p.header === 'Financial Ratios')).toBe(false)
  })

  it('adds non-company section metadata without rewriting or reordering saved points', () => {
    const entity = { constitution_display: 'Partnership' }
    const saved = { title: 'Significant Accounting Policies', points: [
      { id: 'a', header: 'Custom policy', contentHtml: '<p>Keep my policy</p>' },
      { id: 'b', header: 'Related Party Transaction', contentHtml: '<p>Keep figures 123</p>', comments: [{ html: '<p>Reviewed</p>' }] },
      { id: 'c', header: 'Contingent Liability', contentHtml: '<p>Keep my disclosure</p>' },
    ] }
    const updated = withNonCompanySections(saved, entity)
    expect(updated.regulatoryStart).toBe(1)
    expect(updated.points).toBe(saved.points)
    expect(saved.regulatoryStart).toBeUndefined()
    expect(withNonCompanySections(updated, entity)).toBe(updated)
    expect(withNonCompanySections({ ...saved, regulatoryStart: 2, title: 'My title' }, entity)).toMatchObject({ regulatoryStart: 2, title: 'My title' })
  })

  it('keeps empty and all-policy non-company notes editable in two sections', () => {
    const entity = { constitution_display: 'LLP' }
    const empty = withNonCompanySections({ title: 'My note', points: [] }, entity)
    expect(regulatoryStart(empty)).toBe(0)
    const allPolicy = withNonCompanySections({ points: [{ header: 'Custom policy' }], regulatoryStart: -1 }, entity)
    expect(regulatoryStart(allPolicy)).toBe(1)
    expect(allPolicy.points).toHaveLength(1)
    expect(withNonCompanySections({ ...allPolicy, regulatoryStart: 0 }, entity).regulatoryStart).toBe(0)
  })

  it('keeps the whole saved linked disclosures and snapshot when explicitly resetting ordinary wording', () => {
    const saved = defaultGeneralNote(company)
    saved.ratioAutoSnapshot = { synthetic: 123 }
    saved.position = 'last'
    saved.points[0].contentHtml = '<p>Old ordinary policy</p>'
    const linked = saved.points.filter(p => /Financial Ratios|Related Party Disclosure/.test(p.header))
    linked.forEach(p => { p.contentHtml = '<p>Reviewed custom disclosure 123</p>'; p.comments = [{ id: 'c1', html: '<p>Keep comment</p>' }] })
    const before = JSON.stringify(saved)
    const reset = resetGeneralNote(company, ratios, saved)
    expect(reset.points[0].contentHtml).toContain('was incorporated')
    expect(reset.points.filter(p => /Financial Ratios|Related Party Disclosure/.test(p.header))).toEqual(linked)
    expect(reset.ratioAutoSnapshot).toEqual(saved.ratioAutoSnapshot)
    expect(reset.position).toBe('last')
    expect(reset.regulatoryStart).toBe(18)
    expect(JSON.stringify(saved)).toBe(before)
  })

  it('allows later Excel wording changes while preserving ratio/RPT contents and category split', () => {
    const saved = defaultGeneralNote(company)
    const uploaded = defaultGeneralNote(company)
    uploaded.points[0].contentHtml = '<p>User uploaded replacement</p>'
    uploaded.points[18].contentHtml = '<p>User regulatory replacement</p>'
    const parsed = parsePolicyWorkbook(buildPolicyFilledWorkbook(uploaded), saved)
    expect(parsed.errors).toEqual([])
    expect(parsed.regulatoryStart).toBe(18)
    expect(parsed.points[0].contentHtml).toBe('<p>User uploaded replacement</p>')
    expect(parsed.points[18].contentHtml).toBe('<p>User regulatory replacement</p>')
    expect(parsed.points.find(p => p.header === 'Related Party Disclosure')).toEqual(saved.points.at(-1))
  })

  it('refuses an ambiguous reset without changing either saved disclosure', () => {
    const saved = defaultGeneralNote(company)
    saved.points.push({ ...saved.points.at(-1), id: 'second-related-party-section' })
    const before = JSON.stringify(saved)
    expect(() => resetGeneralNote(company, ratios, saved)).toThrow('one unambiguous section heading')
    expect(JSON.stringify(saved)).toBe(before)
  })
})

describe('blanks to fill shown as {…} in red (T-147)', () => {
  const RED = '<span data-fill="" style="color:#dc2626">'
  it('the default Company Overview has its blanks in braces and red', () => {
    const overview = defaultGeneralNote(company).points.find(p => /Company Overview/.test(p.header))
    expect(overview.contentHtml).toContain(`${RED}{date of incorporation}</span>`)
    expect(overview.contentHtml).toContain('{nature of business, e.g. manufacturing / trading of ...}')
    expect(overview.contentHtml).not.toContain('[date of incorporation]')
  })
  it('the default policies name the Income-tax Act, 2025, not 1961', () => {
    const all = defaultGeneralNote(company).points.map(p => p.contentHtml).join(' ')
    expect(all).not.toMatch(/1961/)
    expect(all).toMatch(/Income-tax Act, 2025/)
  })
  it('marks only text, once', () => {
    const once = markBlanks('<p>On {date} at <a href="x{y}">link</a></p>')
    expect(once).toBe(`<p>On ${RED}{date}</span> at <a href="x{y}">link</a></p>`)
    expect(markBlanks(once)).toBe(once)
  })
  it('drops the red once the blank is filled in', () => {
    expect(unmarkFilled(`<p>On ${RED}12 May 2020</span>.</p>`)).toBe('<p>On 12 May 2020.</p>')
    expect(unmarkFilled(`<p>On ${RED}{date}</span>.</p>`)).toBe(`<p>On ${RED}{date}</span>.</p>`)
  })
  it('a saved note with the old [ ] blanks gets the { } form; other text is untouched', () => {
    const saved = { points: [
      { id: 'a', header: 'Company Overview', contentHtml: '<p>Incorporated on [date of incorporation].</p>' },
      { id: 'b', header: 'Other', contentHtml: '<p>Plain [text] stays.</p>' },
    ] }
    const out = withMarkedBlanks(saved)
    expect(out.points[0].contentHtml).toBe(`<p>Incorporated on ${RED}{date of incorporation}</span>.</p>`)
    expect(out.points[1]).toBe(saved.points[1])
    expect(withMarkedBlanks(out)).toBe(out)
  })
})

describe('saved notes with the old default wording (T-147)', () => {
  it('get the Income-tax Act, 2025 and the {date} blank; nothing else changes', () => {
    const saved = { points: [
      { id: 't', header: 'Taxes on Income', contentHtml: '<p>Provision for current tax ... in accordance with the Income-tax Act, 1961. Current tax assets ...</p>' },
      { id: 'f', header: 'Foreign Currency', contentHtml: '<p>amortized over the balance period of such long term loan not beyond -------</p>' },
      { id: 'u', header: 'Own', contentHtml: '<p>My note on the Income-tax Act, 1961 history.</p>' },
    ] }
    const out = withMarkedBlanks(saved)
    expect(out.points[0].contentHtml).toContain('in accordance with the Income-tax Act, 2025.')
    expect(out.points[1].contentHtml).toContain('not beyond <span data-fill="" style="color:#dc2626">{date}</span>')
    expect(out.points[2]).toBe(saved.points[2])
  })
})
