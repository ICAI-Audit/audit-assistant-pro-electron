// T-132: the figures of one engagement for the other VERA screens, read from the same calculation the Balance Sheet and
// the Statement of Profit and Loss use (fetchFinancialsData), so they can never differ from those screens.
// Read-only. Latest Trial Balance version of the year; for an Auditee with branches, the consolidated statements.
import { fsgApi } from '../api.js'
import { fetchFinancialsData } from '../hooks/useFinancials'
import { computeNonCorpPLLayout } from './plStructureNonCorp'
import { corpFaceNetProfit, corpFaceTail, TAX_SECTION_RX } from './plStructureCorp'
import { latestVersion } from './engagementFigurePick'
import { extractITRFigures } from './itrPull'
import { computeCompanyBSLayout, computeDynamicBSLayout } from './bsStructure'
import { hasMissingAlie } from './missingAlie'

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0 }
const round2 = (n) => Math.round(n * 100) / 100
const sum = (list, k) => (list || []).reduce((t, s) => t + num(s[k]), 0)
const sections = (list, rx) => (list || []).filter(s => rx.test(String(s.level1 || '').trim()))
const notes = (data, rx) => Object.values(data?.notes || {}).filter(n => rx.test(String(n.title || '').trim()))
const CAPITAL = /(partners?|owners?|proprietor|share ?holders?)\W{0,4}(funds?|capital)|capital account/i

// The Balance Sheet exactly as its screen lays it out (grouping, uncategorised lines and totals included).
function balanceSheetOf(data, entity) {
  const company = parseInt(entity?.constitution) === 3
  const layout = company ? computeCompanyBSLayout(data) : computeDynamicBSLayout(data, entity?.constitution)
  return { company, layout, line: (key) => layout.el.groups.flatMap(g => g.lines).find(l => l.key === key) }
}

/** The figures of one column of the statements: k = 'total' (Current Year) or 'prevTotal' (Previous Year). */
export function figuresFromData(data, entity, k = 'total') {
  const { company, layout, line } = balanceSheetOf(data, entity)
  const corporate = company || parseInt(entity?.constitution) === 2
  const side = k === 'total' ? 'cy' : 'py'
  let netProfit, profitBeforeTax
  const tax = sum((data.expenseSections || []).filter(s => TAX_SECTION_RX.test(String(s.level1 || '').trim())), k)
  if (corporate) {
    netProfit = corpFaceNetProfit(data)[side]
    profitBeforeTax = netProfit + tax - corpFaceTail(data.expenseSections).discAfterTax[side]
  } else {
    const items = computeNonCorpPLLayout(data, entity?.constitution_display).items || []
    netProfit = num(k === 'total' ? data.netProfit : data.prevNetProfit)
    const pbt = items.find(i => /^profit\b.{0,12}\bbefore tax/i.test(String(i.label || '').trim()))
    profitBeforeTax = pbt ? num(pbt[side]) : netProfit + tax
  }
  const asset = num(k === 'total' ? layout.totalAsset : layout.prevAsset)
  const lineOf = (key) => num(line(key)?.[k])
  const itr = k === 'total' ? extractITRFigures(data).fig : null
  const out = {
    turnover: sum(sections(data.incomeSections, /revenue from operation/i), k),
    profitBeforeTax, netProfit,
    totalAssets: asset,
    netWorth: company ? num(layout.el.groups.find(g => g.num === '1')?.[k]) : sum(sections(data.elSections, CAPITAL), k),
    paidUpCapital: company ? lineOf('share_capital') : null,
    reserves: company ? lineOf('reserves') : null,
    borrowings: company ? lineOf('ltb') + lineOf('stb') : sum(notes(data, /^(long|short).?term borrowings$/i), k),
    bankBorrowings: itr ? num(itr.ltBank) + num(itr.stBank) : null,
  }
  for (const key of Object.keys(out)) if (out[key] !== null) out[key] = round2(out[key])
  return out
}

function warningsOf(data, entity) {
  const out = []
  const { layout } = balanceSheetOf(data, entity)
  const diff = round2(num(layout.totalAsset) - num(layout.totalEL))
  if (Math.abs(diff) >= 1) out.push('The Balance Sheet does not tally.')
  const all = [...(data.elSections || []), ...(data.assetSections || []), ...(data.incomeSections || []), ...(data.expenseSections || [])]
  if (all.some(s => /uncategorised/i.test(s.level1 || '') && Math.abs(num(s.total)) >= 1)) out.push('Some ledgers are not mapped yet.')
  if (hasMissingAlie(data.missingAlie)) out.push('Some ledgers have no ALIE and are left out.')
  return out
}

async function loadPeriod(entity, period, ruleSetId) {
  if (!period?.found || !period.entityPeriodId) return null
  const tbs = (await fsgApi.getTBsForEntityPeriod(period.entityPeriodId)) || []
  if (!tbs.length) return null
  let tb, version
  if (entity.has_branches) {
    tb = { id: '__consolidated__', entity_id: entity.id, entity_period_id: period.entityPeriodId }
    version = 'all branches'
  } else {
    tb = latestVersion(tbs)
    version = tb.tb_version ? `Trial Balance version ${tb.tb_version}` : 'Trial Balance'
  }
  const ep = await fsgApi.getEntityPeriod(period.entityPeriodId).catch(() => null)
  const prevTB = !entity.has_branches && ep?.prev_tb_id && ep.prev_tb_id !== tb.id
    ? ((await fsgApi.getTBList(entity.id)) || []).find(t => t.id === ep.prev_tb_id) || null : null
  const data = await fetchFinancialsData(tb, prevTB, entity, ruleSetId)
  return data ? { data, version } : null
}

/**
 * { current, previous }: each null or { yearLabel, source, figures, warnings }.
 * The previous year is its own latest Trial Balance; without one, the Previous Year column of this year's statements.
 */
export async function loadEngagementFigures(summary) {
  if (!summary?.entityId) return { current: null, previous: null }
  const entity = ((await fsgApi.getEntities()) || []).find(e => Number(e.id) === Number(summary.entityId))
  if (!entity) return { current: null, previous: null }
  const sets = (await fsgApi.getRuleSets(entity.id).catch(() => [])) || []
  const ruleSetId = (sets.find(r => r.is_default) || sets[0])?.id ?? null
  const cur = await loadPeriod(entity, summary.current, ruleSetId)
  const prev = await loadPeriod(entity, summary.previous, ruleSetId)
  const pack = (p, label) => p && { yearLabel: label, source: p.version, figures: figuresFromData(p.data, entity), warnings: warningsOf(p.data, entity) }
  const current = pack(cur, summary.current.yearLabel)
  let previous = pack(prev, summary.previous.yearLabel)
  if (!previous && cur) {
    const figures = figuresFromData(cur.data, entity, 'prevTotal')
    if (Object.values(figures).some(v => Math.abs(num(v)) >= 1)) {
      previous = { yearLabel: summary.previous.yearLabel || 'Previous year', source: `previous year column of the ${summary.current.yearLabel} statements`, figures, warnings: [] }
    }
  }
  return { current, previous }
}
