import legacy from '../data/legacyCompanyPolicy.json'
import { COMPANY_POLICY_VERSION, entityNouns, resetGeneralNote } from './generalNoteDefaults'
import { regulatoryStart } from './pointSections'
import { GN_TITLE_OLD, GN_TITLE_COMPANY } from './generalNoteText'

const aliases = {
  'Basis of Preparation of Financial Statements (AS-1)': 'Basis of Preparation of Financial Statements',
  'Valuation of Inventory (AS-2)': 'Valuation of Inventory',
  Depreciation: 'Depreciation and ammortization',
  'Revenue Recognition (AS-9)': 'Revenue Recognition',
  'Fixed Assets': 'Property, Plant & Equipment and Intangible Assets',
  'Investments (AS-13)': 'Investments',
  'Earnings per Share (AS-20)': 'Earnings per Share',
  'Taxes on Income & Deferred Tax Asset (AS-22)': 'Taxes on Income',
  'Impairment of Assets (AS-28)': 'Impairment of Assets',
  'Provision and Contingent Liabilities (AS-29)': 'Provision and Contingent Liabilities',
}
const linked = header => /^(Financial Ratios|Related Party Disclosure)$/i.test(header)
const extraMetadata = point => Object.keys(point).some(k => !['id', 'header', 'contentHtml'].includes(k) &&
  point[k] != null && !(Array.isArray(point[k]) && !point[k].length))

/** Upgrade recognized old boilerplate only. A user's changed HTML/formatting is never reconstructed. */
export function upgradeCompanyPolicy(saved, entity, ratios) {
  if (!saved || !Array.isArray(saved.points) || !entityNouns(entity).isCompany || saved.policyTemplateVersion) return saved
  if (Number.isInteger(saved.regulatoryStart) && saved.regulatoryStart !== legacy.findIndex(p => p.header === 'Financial Ratios')) return saved
  const known = saved.points.filter(p => legacy.some(old => old.header === p.header))
  // Unknown uploads, renamed/reordered templates and duplicate headings require explicit review.
  if (known.map(p => p.header).join('|') !== legacy.map(p => p.header).join('|')) return saved
  const sourceHtml = old => old.contentHtml?.replace('{{entityName}}', () => entity?.name || 'The Company')
  const unchanged = point => {
    const old = legacy.find(o => o.header === point.header)
    return old?.contentHtml != null && point.contentHtml === sourceHtml(old) && !extraMetadata(point)
  }
  const ordinary = known.filter(p => !linked(p.header))
  // Recognize an old default with local edits, rather than guessing at a mostly custom template.
  if (ordinary.filter(unchanged).length < Math.ceil(ordinary.length / 2)) return saved
  let fresh
  try { fresh = resetGeneralNote(entity, ratios, saved) } catch { return saved }
  const start = fresh.regulatoryStart
  const policies = [], disclosures = [], used = new Set()
  fresh.points.forEach((point, idx) => {
    const original = saved.points.find(p => (aliases[p.header] || p.header) === point.header)
    let next = point
    if (original) {
      used.add(original)
      if (!linked(original.header)) next = unchanged(original) ? { ...point, id: original.id } : original
    }
    ;(idx < start ? policies : disclosures).push(next)
  })
  const oldStart = regulatoryStart(saved)
  saved.points.forEach((point, idx) => {
    if (!used.has(point) && !unchanged(point)) {
      ;(oldStart >= 0 && idx >= oldStart ? disclosures : policies).push(point)
    }
  })
  return { ...fresh, points: [...policies, ...disclosures], regulatoryStart: policies.length,
    title: [GN_TITLE_OLD, GN_TITLE_COMPANY].includes(saved.title) ? fresh.title : saved.title,
    policyTemplatePrevious: saved, policyTemplateVersion: COMPANY_POLICY_VERSION }
}
