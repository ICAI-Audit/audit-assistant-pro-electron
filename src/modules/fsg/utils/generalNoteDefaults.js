import * as XLSX from 'xlsx-js-style'
import companyPolicyRows from '../data/companyPolicyRows.json'
import { GN_TITLE_OLD, GN_TITLE_COMPANY } from './generalNoteText'
import { computeRatios } from './ratios'
import { buildRatiosTableHtml, buildRatioSnapshot } from './ratioTable'
import { parsePolicyWorkbook, buildPolicyFilledWorkbook } from './policyWorkbook'

export const COMPANY_POLICY_VERSION = 'company-policy-2026-12-06'

let _ptId = 0
export const newPointId = () => `pt_${Date.now()}_${_ptId++}`

// ── Default "Significant Accounting Policies" template ─────────────────────
// Standard boilerplate points, worded generically per constitution (Company
// vs Partnership/Proprietorship/LLP) — pre-filled the first time this note
// is opened for a TB, same as any other CA-firm working-paper template.
export function entityNouns(entity) {
  const disp = (entity?.constitution_display || '').toLowerCase()
  if (disp.includes('partnership')) return { entityNoun: 'the Firm', ownerNoun: 'The Partners', ownerVerb: 'are', isCompany: false }
  if (disp.includes('llp')) return { entityNoun: 'the LLP', ownerNoun: 'The Partners', ownerVerb: 'are', isCompany: false }
  if (disp.includes('propriet')) return { entityNoun: 'the business', ownerNoun: 'The Proprietor', ownerVerb: 'is', isCompany: false }
  return { entityNoun: 'the Company', ownerNoun: 'The Board of Directors', ownerVerb: 'is', isCompany: true }
}

// Small HTML builders shared by the default templates below — every point's
// body is set as TipTap `content`, so tables/lists must be real <table>/<ol>
// markup (not text that merely looks like one) to come up as editable
// tables/lists, not as inert paragraphs.
const thCell = (text) => `<th><p><strong>${text}</strong></p></th>`
const tdCell = (text, style) => `<td${style ? ` style="${style}"` : ''}><p>${text}</p></td>`
const trRow = (cells) => `<tr>${cells.join('')}</tr>`
// r.map(tdCell) would pass Array.map's (index, array) straight through as
// tdCell's (style) argument — every cell past the first column would pick up
// a bogus style="1"/"2"/... attribute. Wrapping strips those extra args.
const tableHtml = (headers, rows) =>
  `<table><tbody>${trRow(headers.map(thCell))}${rows.map(r => trRow(r.map(cell => tdCell(cell)))).join('')}</tbody></table>`

// ── Blanks to fill (T-147) ─────────────────────────────────────────────────
// A blank the user must fill is written in braces, {date of incorporation}, and shown in red so it is easy to spot.
// The red is a <span data-fill> around the braces. Once the user types over the blank and the braces are gone, the
// span is dropped (unmarkFilled), so filled-in text never prints red.
const FILL_OPEN = '<span data-fill="" style="color:#dc2626">'
const BLANK = /\{[^{}<>]+\}/g

/** Wraps every {...} in the HTML's text (not inside a tag, not already wrapped) in the red span. */
export function markBlanks(html) {
  if (!html || !html.includes('{')) return html
  let inFill = 0
  return String(html).split(/(<[^>]+>)/).map(part => {
    if (part.startsWith('<')) {
      if (/^<span\b[^>]*data-fill/i.test(part)) inFill++
      else if (inFill && /^<\/span>/i.test(part)) inFill--
      return part
    }
    return inFill ? part : part.replace(BLANK, m => `${FILL_OPEN}${m}</span>`)
  }).join('')
}

/** Drops the red span from a blank that has been filled in (its text no longer has braces). */
export function unmarkFilled(html) {
  if (!html || !html.includes('data-fill')) return html
  return String(html).replace(/<span\b[^>]*data-fill[^>]*>([^<]*)<\/span>/gi, (whole, inner) => (/[{}]/.test(inner) ? whole : inner))
}

// The earlier default wording: blanks written in square brackets or as a line, and the 1961 Act. Only these exact
// default phrases are changed in a saved note; anything the user wrote is left alone.
const OLD_BLANKS = [
  ['[date of incorporation]', '{date of incorporation}'],
  ['[nature of business — e.g. manufacturing/trading of ...]', '{nature of business, e.g. manufacturing / trading of ...}'],
  ['over a period of __________ years', 'over a period of {number of} years'],
  ['not beyond -------', 'not beyond {date}'],
  ['in accordance with the Income-tax Act, 1961.', 'in accordance with the Income-tax Act, 2025.'],
  ['in the tax assessments under the Income Tax Act, 1961 (such as, search or survey or any other relevant provisions of the Income Tax Act, 1961)',
    'in the tax assessments under the Income-tax Act, 2025 (such as, search or survey or any other relevant provisions of the Income-tax Act, 2025)'],
]

/** A saved note with the old [ ] blanks gets the { } form, shown red. Other text is not touched. */
export function withMarkedBlanks(note) {
  if (!note || !Array.isArray(note.points)) return note
  let changed = false
  const points = note.points.map(pt => {
    if (typeof pt.contentHtml !== 'string') return pt
    let html = pt.contentHtml
    for (const [from, to] of OLD_BLANKS) if (html.includes(from)) html = html.split(from).join(to)
    html = markBlanks(html)
    if (html === pt.contentHtml) return pt
    changed = true
    return { ...pt, contentHtml: html }
  })
  return changed ? { ...note, points } : note
}

// The Financial Ratios table (styles, builder, refresh) lives in
// utils/ratioTable.js — the PDF / Excel path refreshes it too.

// Owner-supplied Companies _Pvt_Ltd_Policy-new.xlsx, 6 December 2026.
// SHA-256 d8fc797cbad53084797bff42319ecba63f245a230d35dd44ca9cb0dc3659dacf.
// Only Policy-sheet cells are content; workbook guidance is not executable instructions.
// Preserve the supplied wording and alternatives. Substitute only the company-name blank.
export function defaultPointsCompany(entity, ratios) {
  const p = (html) => `<p>${html}</p>`
  const linked = { regulatoryStart: 0, points: [
    { id: newPointId(), header: 'Financial Ratios', contentHtml: buildRatiosTableHtml(ratios) },
    { id: newPointId(), header: 'Related Party Disclosure', contentHtml:
      p(`Transactions with the Key Management Personnel are as under:`) +
      p(`<strong>A. Name of related parties and nature of related party relationship:</strong>`) +
      tableHtml(
        [`Sr. No.`, `Name of Related Person`, `Relation`],
        [[``, ``, ``], [``, ``, ``], [``, ``, ``], [``, ``, ``]]
      ) +
      p(`<strong>B. Transactions with the Related Party are as under:</strong>`) +
      tableHtml(
        [`Sr. No.`, `Name of Related Person`, `Relation`, `Nature of Transaction`, `Amount`],
        [[``, ``, ``, ``, ``], [``, ``, ``, ``, ``], [``, ``, ``, ``, ``], [``, ``, ``, ``, ``], [``, ``, ``, ``, ``], [``, ``, ``, ``, ``]]
      ) },
  ] }
  const rows = companyPolicyRows.map(row => [...row])
  rows[1][3] = rows[1][3].replace(/^_+-/, () => `${entity?.name || 'The Company'} `)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Policy')
  const parsed = parsePolicyWorkbook(wb, linked)
  if (parsed.errors.length) throw new Error(parsed.errors.join(' '))
  return parsed.points.map(pt => ({ ...pt, id: newPointId(), contentHtml: markBlanks(pt.contentHtml) }))
}

// Constitution 1 & 2 (Individual / Proprietorship / Partnership / LLP): the
// generic template this tool has always used — unchanged.
//
// Related Party Transaction — every non-corporate constitution (Individual,
// Proprietorship, Partnership, LLP; the CA's call on 22 Sep 2026), inserted
// as its own point right before Contingent Liability. Two hand-fillable
// sub-tables, each with 2 blank editable rows: names/relations, then
// transactions/amounts.
function relatedPartyTransactionBody() {
  return (
    `<ul><li><p><strong>Name of Related Party</strong></p></li></ul>` +
    tableHtml(['Sl. No.', 'Name of Related Party', 'Relation'], [
      ['1', '', ''],
      ['2', '', ''],
    ]) +
    `<ul><li><p><strong>Transaction with Related Party</strong></p></li></ul>` +
    tableHtml(['Sl. No.', 'Name of Related Party', 'Relation', 'Nature of Transaction', 'Amount of Transaction'], [
      ['1', '', '', '', ''],
      ['2', '', '', '', ''],
    ])
  )
}

function defaultPointsNonCorp(entity) {
  const { entityNoun, ownerNoun, ownerVerb } = entityNouns(entity)
  const p = (html) => `<p>${html}</p>`
  const points = [
    { header: 'Method of Accounting', body: p('The financial statements have been prepared as per mercantile method in accordance with the generally accepted accounting principles; unless specifically stated to be otherwise.') },
    { header: 'Fixed Assets', body: p('Fixed Assets are stated at cost net of recoverable taxes, trade discounts and rebates, less accumulated depreciation. The cost of Fixed Assets comprises its purchase price and any cost directly attributable to bringing the asset to its working condition for its intended use.') },
    { header: 'Depreciation', body: p('Depreciation on Fixed Assets is provided at the rate of depreciation prescribed in the Income Tax Rules, 1962.') },
    { header: 'Inventory', body: p('Inventories are measured at lower of cost and net realisable value. Cost of inventories comprises of cost of purchase, cost of conversion and other costs including manufacturing overheads incurred in bringing them to their respective present location and condition.') },
    { header: 'Investments', body: p('Current investments are carried at lower of cost and quoted/fair value, computed category-wise. Non-current investments are stated at cost. Provision for diminution in the value of Non-current investments is made only if such a decline is other than temporary.') },
    { header: 'Revenue Recognition', body: p(`The sale of goods is recognized at the point of dispatch of goods to the customers, which is when substantial risks and rewards of ownership are passed to the customers, and are stated net of trade discounts, rebates, rate difference and goods and service tax.`) + p('Interest income is recognized on accrual basis.') + p('Dividend income is recognized if right to receive dividend is established by the reporting date.') },
    { header: 'Purchase', body: p('The purchases are shown at cost, when the transaction of purchase takes place in accordance with the terms of purchase, net of purchase return, rebates, rate difference and goods and service tax to the extent input credit on same is available.') },
    { header: 'Income and Expenditure', body: p('All expenses and incomes to the extent considered payable and receivable respectively are accounted for on accrual basis. Major items of the expense are accounted for on time/prorata basis and necessary provisions for the same are made.') },
  ]
  points.push({ header: 'Related Party Transaction', body: relatedPartyTransactionBody() })
  points.push({ header: 'Contingent Liability', body: p(`${ownerNoun} ${ownerVerb} of the opinion that ${entityNoun} does not have any contingent liability.`) })
  return points.map(pt => ({ id: newPointId(), header: pt.header, contentHtml: pt.body }))
}

function defaultPoints(entity, ratios) {
  return entityNouns(entity).isCompany ? defaultPointsCompany(entity, ratios) : defaultPointsNonCorp(entity)
}

export const defaultTitleFor = () => GN_TITLE_COMPANY

// Give existing non-company notes two sections without rebuilding any saved point.
// An explicit uploaded/edited boundary wins; unclassified custom notes stay in Policies.
export function withNonCompanySections(note, entity) {
  if (!note || !Array.isArray(note.points) || entityNouns(entity).isCompany) return note
  const stored = note.regulatoryStart
  const firstDisclosure = note.points.findIndex(p => /^(related party transactions?|contingent liabilit(?:y|ies))$/i.test(String(p.header || '').trim()))
  const start = Number.isInteger(stored) && stored >= 0 && stored <= note.points.length
    ? stored : stored === -1 ? note.points.length : firstDisclosure >= 0 ? firstDisclosure : note.points.length
  const title = note.title === GN_TITLE_OLD ? GN_TITLE_COMPANY : note.title
  return start === stored && title === note.title ? note : { ...note, title, regulatoryStart: start }
}

// Shared by first open, explicit reset and Related Parties posting before Policy opens.
export function defaultGeneralNote(entity, ratios = computeRatios(null)) {
  const note = { title: defaultTitleFor(entity), position: 'first', points: defaultPoints(entity, ratios), ratioAutoSnapshot: buildRatioSnapshot(ratios) }
  if (entityNouns(entity).isCompany) {
    note.policyTemplateVersion = COMPANY_POLICY_VERSION
    note.regulatoryStart = companyPolicyRows.slice(1).filter(row => row[0] === 'Significant Accounting Policy' && row[1]).length
  }
  return withNonCompanySections(note, entity)
}

// A reset changes ordinary wording only. Dedicated ratio/RPT tools own their disclosures.
export function resetGeneralNote(entity, ratios, saved) {
  const fresh = defaultGeneralNote(entity, ratios)
  if (!entityNouns(entity).isCompany) return fresh
  const parsed = parsePolicyWorkbook(buildPolicyFilledWorkbook(fresh), saved)
  if (parsed.errors.length) throw new Error(parsed.errors.join(' '))
  return { ...saved, ...fresh, points: parsed.points.map(pt => ({ ...pt, contentHtml: markBlanks(pt.contentHtml) })),
    position: saved?.position ?? fresh.position,
    regulatoryStart: parsed.regulatoryStart,
    ratioAutoSnapshot: saved?.ratioAutoSnapshot ?? fresh.ratioAutoSnapshot }
}
