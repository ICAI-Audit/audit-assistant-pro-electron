import { describe, expect, it } from 'vitest'
import legacy from '../data/legacyCompanyPolicy.json'
import { upgradeCompanyPolicy } from './companyPolicyUpgrade'
import { COMPANY_POLICY_VERSION } from './generalNoteDefaults'

const entity = { name: 'Synthetic Company', constitution_display: 'Company' }
const fixture = () => ({ title: 'Significant Accounting Policies & Additional Regulatory Information', position: 'last', ratioAutoSnapshot: { saved: 123 }, points: legacy.map((p, i) => ({ id: `legacy-${i}`, header: p.header, contentHtml: p.contentHtml?.replace('{{entityName}}',entity.name) || '<p>Saved linked disclosure 123</p>' })) })

describe('existing company default upgrade', () => {
  it('updates recognized old boilerplate and keeps edited sections, linked disclosures and placement', () => {
    const saved = fixture()
    const revaluation = saved.points.find(p => p.header === 'Revaluation of Property, Plant & Equipment')
    revaluation.contentHtml = '<p><strong>User reviewed revaluation</strong></p>'
    revaluation.comments = [{ html: '<p>Keep review</p>' }]
    const before = JSON.stringify(saved)
    const next = upgradeCompanyPolicy(saved, entity)
    expect(next.points).toHaveLength(41)
    expect(next.regulatoryStart).toBe(18)
    expect(next.position).toBe('last')
    expect(next.points[1].contentHtml).toContain('Companies (Accounting Standards) Rules, 2021')
    expect(next.points.find(p => p.header === revaluation.header)).toBe(revaluation)
    for (const heading of ['Financial Ratios','Related Party Disclosure']) {
      expect(next.points.find(p => p.header === heading)).toEqual(saved.points.find(p => p.header === heading))
    }
    expect(next.ratioAutoSnapshot).toEqual(saved.ratioAutoSnapshot)
    expect(next.policyTemplatePrevious).toBe(saved)
    expect(JSON.stringify(saved)).toBe(before)
    expect(upgradeCompanyPolicy(next,entity)).toBe(next)
  })

  it('retains custom extra points and edited obsolete sections in their original category', () => {
    const saved = fixture()
    const obsolete = saved.points.find(p => p.header === 'Treatment of Expenses')
    obsolete.contentHtml = '<p>Custom expense policy</p>'
    const extra = { id: 'extra', header: 'My extra disclosure', contentHtml: '<p>Keep this</p>' }
    saved.points.push(extra)
    saved.title = 'My custom policy title'
    const next = upgradeCompanyPolicy(saved,entity)
    expect(next.title).toBe(saved.title)
    expect(next.regulatoryStart).toBe(19)
    expect(next.points.slice(0,19)).toContain(obsolete)
    expect(next.points.slice(19)).toContain(extra)
  })

  it('treats formatting changes and comments as user edits', () => {
    const saved = fixture()
    saved.points[2].contentHtml = saved.points[2].contentHtml.replace('<p>','<p style="text-align: right;">')
    saved.points[3].comments = [{ html: '<p>Reviewed</p>' }]
    const next = upgradeCompanyPolicy(saved,entity)
    expect(next.points).toContain(saved.points[2])
    expect(next.points).toContain(saved.points[3])
  })

  it('leaves later uploads, custom templates, renamed headings and non-companies untouched', () => {
    const saved = fixture()
    const uploaded = { ...saved, policyTemplateVersion: COMPANY_POLICY_VERSION }
    expect(upgradeCompanyPolicy(uploaded,entity)).toBe(uploaded)
    const renamed = fixture(); renamed.points[1].header = 'User custom basis'
    expect(upgradeCompanyPolicy(renamed,entity)).toBe(renamed)
    const categorized = { ...saved, regulatoryStart: 3 }
    expect(upgradeCompanyPolicy(categorized,entity)).toBe(categorized)
    expect(upgradeCompanyPolicy(saved,{constitution_display:'Partnership'})).toBe(saved)
    const custom = fixture(); custom.points.forEach(p => { p.contentHtml = '<p>Entirely uploaded custom content</p>' })
    expect(upgradeCompanyPolicy(custom,entity)).toBe(custom)
    const empty = {points:[]}; expect(upgradeCompanyPolicy(empty,entity)).toBe(empty)
  })

  it('leaves ambiguous extra linked disclosures untouched instead of falling back to fresh defaults', () => {
    const saved = fixture()
    saved.points.push({ id: 'extra-rpt', header: 'RPT custom disclosure', contentHtml: '<p>Keep this too</p>' })
    expect(upgradeCompanyPolicy(saved,entity)).toBe(saved)
  })
})
