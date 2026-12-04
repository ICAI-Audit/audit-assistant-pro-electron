// T-127: which mapping levels a ledger must be given, from the choices made so far (ALIE, then Mapping 1, 2, 3 ...).
// Used by every categorisation screen: the red asterisk and the hiding of levels that do not apply.
import { natureLevelsFor } from './fixTargets'

export const ALIE_ORDER = ['ASSETS', 'EQUITY AND LIABILITIES', 'Income', 'Expenses']
export const ALIE_LABEL = { ASSETS: 'Assets', 'EQUITY AND LIABILITIES': 'Equity and Liabilities', Income: 'Income', Expenses: 'Expenses' }

// A Level Format cell may hold alternates ("Secured / Unsecured / Doubtful"): the ledger takes one of them.
const choices = (cell) => String(cell || '').split('/').map(x => x.trim()).filter(Boolean)
const has = (cell, v) => {
  const want = String(v || '').trim()
  return !!want && (String(cell || '').trim() === want || choices(cell).includes(want))
}

// The grids ask these for every row drawn, so the answers that do not depend on the row are kept per Level Format array.
const cache = new WeakMap()
function indexOf(lf) {
  const list = lf || []
  let ix = cache.get(list)
  if (ix) return ix
  ix = { alieOf: new Map(), byL1: new Map(), m1Of: new Map() }
  for (const r of list) {
    for (const c of new Set([String(r.level1 || '').trim(), ...choices(r.level1)])) {
      if (!c) continue
      if (r.alie && !ix.alieOf.has(c)) ix.alieOf.set(c, r.alie)
      if (!ix.byL1.has(c)) ix.byL1.set(c, [])
      ix.byL1.get(c).push(r)
    }
    if (!ix.m1Of.has(r.alie)) ix.m1Of.set(r.alie, new Set())
    for (const c of choices(r.level1)) ix.m1Of.get(r.alie).add(c)
  }
  if (lf) cache.set(list, ix)
  return ix
}

/** The ALIE a Mapping 1 belongs to, or '' when the Level Format does not have it (a custom line). */
export function alieOfMapping1(lf, m1) {
  return (m1 && indexOf(lf).alieOf.get(String(m1).trim())) || ''
}

/** The ALIE to show for a ledger: its Mapping 1's own side, else the side held on the ledger. */
export function alieOfRow(lf, row) {
  return alieOfMapping1(lf, row?.mapping1_resultant) || (ALIE_ORDER.includes(row?.alie) ? row.alie : '')
}

/** Mapping 1 choices under an ALIE, in Level Format order. `custom`: rows that may hold custom lines, offered too. */
export function mapping1Options(lf, alie, custom = []) {
  if (!alie) return []
  const ix = indexOf(lf)
  const out = new Set(ix.m1Of.get(alie) || [])
  for (const c of custom) {
    const m1 = c?.mapping1_resultant
    if (m1 && !out.has(m1) && !ix.alieOf.has(m1) && (!c.alie || c.alie === alie)) out.add(m1)
  }
  return [...out]
}

/**
 * Levels 2 to 7 for the choices made: { 2: {show, required}, 3: {...}, 4: {show, required, freeText, options, fixed}, ... }.
 * A level whose parent is not chosen yet is not shown. A custom line (not in the Level Format) has optional lower levels.
 */
export function levelState(lf, { m1, m2, m3, levelFormatId = null }) {
  const off = { show: false, required: false }
  const out = { 2: off, 3: off, 4: off, 5: off, 6: off, 7: off }
  if (!m1) return out
  const l1 = indexOf(lf).byL1.get(String(m1).trim()) || []
  if (!l1.length) { // custom Mapping 1
    out[2] = { show: true, required: false }
    out[3] = { show: !!m2, required: false }
    return out
  }
  const need2 = l1.some(r => r.level2)
  out[2] = { show: need2 || !!m2, required: need2 }
  if (need2 && !m2) return out
  const l2 = l1.filter(r => (m2 ? has(r.level2, m2) : !r.level2))
  if (!l2.length) { // custom Mapping 2
    out[3] = { show: true, required: false }
    return out
  }
  const need3 = l2.some(r => r.level3)
  out[3] = { show: need3 || !!m3, required: need3 }
  if (need3 && !m3) return out
  const l3 = l2.filter(r => (m3 ? has(r.level3, m3) : !r.level3))
  const base = l3.find(r => r.id === levelFormatId) || l3[0]
  // The level 4-7 rule is the Recategorisation screen's own (utils/fixTargets.js).
  for (const n of natureLevelsFor(lf, { mapping1_resultant: m1, mapping2_resultant: m2, mapping3_resultant: m3, level_format_id: base?.id })) {
    out[n.level] = { show: true, required: n.required, freeText: n.freeText, options: n.options, fixed: n.fixed }
  }
  return out
}

/** The first required level still blank ('ALIE', 'Mapping 1' ...), or '' when all are filled. values: { alie, m1..m7 }. */
export function firstMissing(state, values) {
  if (!values.alie) return 'ALIE'
  if (!values.m1) return 'Mapping 1'
  for (const l of [2, 3, 4, 5, 6, 7]) if (state[l].required && !values[`m${l}`]) return `Mapping ${l}`
  return ''
}
