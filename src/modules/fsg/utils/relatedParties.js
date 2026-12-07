// Related Parties (General Notes > Related Parties) - pure helpers.
//
// Three stages, each built from the one before:
//   1. Ledgers      every ledger of the Trial Balance; the CA marks some as
//                   related parties (RP).
//   2. Summary      for the RP ledgers, the count of vouchers and their value
//                   by voucher type, from the day book fetched from Tally
//                   (Ledger Analysis' Tally fetch). Extracted figures only.
//   3. Worksheet    editable working built from the summary: each party's
//                   name and relationship, the nature of each transaction,
//                   the extracted amount, an increase / decrease and its
//                   basis. Its final figures become the Related Party note.
//
// Sign conventions:
//   FSG tb_rows        Debit = negative, Credit = positive (Tally convention)
//   Tally day book     Debit = positive, Credit = negative (as Ledger
//                      Analysis' fetchFromTally returns it, types.ts)
// Summary and worksheet amounts are positive, with the side (Dr / Cr) kept
// separately.

import { noteLabel } from './pointSections'

export const RELATIONSHIPS = [
  'Key Management Personnel (KMP)',
  'Director',
  'Relative of KMP / Director',
  'Holding company',
  'Subsidiary company',
  'Fellow subsidiary',
  'Associate',
  'Joint venture',
  'Enterprise over which KMP / relatives have significant influence',
  'Partner',
  'Relative of partner',
  'Proprietor',
  'Relative of proprietor',
  'Other related party',
]

export const normName = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Looser key used only to match a Trial Balance ledger to the same ledger in
 * the Tally day book: case, spaces, punctuation and "&" / "and" are ignored
 * ("M/s. A & B Pvt. Ltd." matches "M/S A AND B PVT LTD").
 */
export const matchKey = (s) => normName(s).replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '')

const toNum = (v) => {
  if (v === null || v === undefined || v === '') return 0
  const x = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''))
  return Number.isFinite(x) ? x : 0
}
const round2 = (n) => Math.round(n * 100) / 100

let _id = 0
export const newRpId = (prefix = 'rp') => `${prefix}_${Date.now().toString(36)}_${(_id++).toString(36)}`

// ── Stage 1: ledgers from the Trial Balance ────────────────────────────────

/** One row per ledger name (a name repeated in the TB is added together). */
export function tbLedgers(tbRows) {
  const byName = new Map()
  for (const r of Array.isArray(tbRows) ? tbRows : []) {
    const name = String(r?.name || '').trim()
    if (!name) continue
    const key = normName(name)
    const closing = toNum(r.revised_closing_balance ?? r.closing_balance)
    const cur = byName.get(key) || {
      name,
      parent: r.parent || '',
      group: r.group_parent || r.parent || '',
      opening: 0, debit: 0, credit: 0, closing: 0,
    }
    cur.opening = round2(cur.opening + toNum(r.opening_balance))
    cur.debit = round2(cur.debit + toNum(r.debit))
    cur.credit = round2(cur.credit + toNum(r.credit))
    cur.closing = round2(cur.closing + closing)
    byName.set(key, cur)
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** "1,23,456.00 Dr" for a FSG-signed balance (Dr negative). */
export function fmtDrCr(n) {
  const v = toNum(n)
  if (Math.abs(v) < 0.005) return '-'
  return `${fmtAmt(Math.abs(v))} ${v < 0 ? 'Dr' : 'Cr'}`
}

export function fmtAmt(n) {
  const v = toNum(n)
  return v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// ── Stage 2: voucher-type summary from the Tally day book ──────────────────

/**
 * @param lines      day-book lines (Ledger Analysis DayBookLine[], amount Dr positive)
 * @param rpLedgers  [{ name }] marked in stage 1
 * @returns { rows: [{ ledger, voucherType, count, debit, credit }], unmatched: [name] }
 *          ledger is the TB spelling; count is the number of distinct vouchers.
 */
export function summariseByVoucherType(lines, rpLedgers) {
  const wanted = new Map()
  for (const l of rpLedgers || []) if (l?.name) wanted.set(matchKey(l.name), l.name)
  const groups = new Map()
  const seen = new Set()
  for (const ln of Array.isArray(lines) ? lines : []) {
    const key = matchKey(ln?.ledger)
    const tbName = wanted.get(key)
    if (!tbName) continue
    seen.add(key)
    const vt = String(ln.voucherType || '').trim() || '(No voucher type)'
    const gk = `${key}\u0000${vt}`
    let g = groups.get(gk)
    if (!g) { g = { ledger: tbName, voucherType: vt, vouchers: new Set(), debit: 0, credit: 0 }; groups.set(gk, g) }
    g.vouchers.add(ln.voucherId || `${ln.date}|${ln.voucherNo}|${vt}`)
    const amt = toNum(ln.amount)
    if (amt > 0) g.debit += amt
    else g.credit += -amt
  }
  const rows = [...groups.values()]
    .map((g) => ({ ledger: g.ledger, voucherType: g.voucherType, count: g.vouchers.size, debit: round2(g.debit), credit: round2(g.credit) }))
    .sort((a, b) => a.ledger.localeCompare(b.ledger) || a.voucherType.localeCompare(b.voucherType))
  const unmatched = [...wanted.entries()].filter(([k]) => !seen.has(k)).map(([, n]) => n)
  return { rows, unmatched }
}

/** Totals per voucher type across all RP ledgers. */
export function totalsByVoucherType(rows) {
  const m = new Map()
  for (const r of rows || []) {
    const t = m.get(r.voucherType) || { voucherType: r.voucherType, count: 0, debit: 0, credit: 0 }
    t.count += r.count; t.debit = round2(t.debit + r.debit); t.credit = round2(t.credit + r.credit)
    m.set(r.voucherType, t)
  }
  return [...m.values()].sort((a, b) => a.voucherType.localeCompare(b.voucherType))
}

// ── Moving between stages without extra clicks ─────────────────────────────

const ledgerKey = (names) => (names || []).map(normName).sort().join('\u0001')

/**
 * The summary as captured now from a day book fetched from Tally.
 * `fetchedAt` is when that day book was fetched; `unmatched` lists the RP
 * ledgers that have no voucher in it (balance only in the period).
 */
export function captureSummary(dataset, fetchedAt, rpLedgers) {
  const { rows, unmatched } = summariseByVoucherType(dataset?.lines || [], rpLedgers)
  return {
    capturedAt: new Date().toISOString(),
    source: { company: dataset?.company || '', from: dataset?.from || '', to: dataset?.to || '' },
    ledgers: (rpLedgers || []).map((l) => l.name),
    datasetLoadedAt: fetchedAt || null,
    unmatched,
    rows,
  }
}

/**
 * True when the summary must be (re)made on entering step 2: there are RP
 * ledgers and either nothing was summarised yet or the RP ledgers changed
 * since. A day book already fetched is reused; otherwise it is fetched from
 * Tally.
 */
export function summaryNeedsPull(data) {
  if (!data?.rpLedgers?.length) return false
  const s = data.summary
  if (!s) return true
  return ledgerKey(s.ledgers) !== ledgerKey(data.rpLedgers.map((l) => l.name))
}

// ── Vouchers fetched from Tally, kept with the year's working ──────────────
//
// data.vouchers = { source: { company, from, to }, fetchedAt,
//                   ledgers: [{ key, name, fetchedAt }]   ledgers already asked of Tally
//                   lines: [...] }                        every line of the vouchers of those ledgers
// Only the related-party vouchers are fetched (fetchAll onlyLedgers), so the
// store stays small. A newly marked ledger is fetched on its own and merged in;
// "Get from Tally" fetches all marked ledgers again and replaces the store.

const MAX_NARRATION = 200
const compactLine = (l) => ({
  voucherId: String(l.voucherId || ''), date: String(l.date || ''), voucherType: String(l.voucherType || ''),
  voucherNo: String(l.voucherNo || ''), party: String(l.party || ''), ledger: String(l.ledger || ''),
  amount: round2(toNum(l.amount)), narration: String(l.narration || '').slice(0, MAX_NARRATION),
})

/** The stored vouchers when they belong to this financial year, else null. */
export function storedVouchers(data, period) {
  const v = data?.vouchers
  if (!v || !Array.isArray(v.lines) || !Array.isArray(v.ledgers)) return null
  if (period?.from && (v.source?.from !== period.from || v.source?.to !== period.to)) return null
  return v
}

/** Marked ledgers that were never asked of Tally (for this year). */
export function ledgersToFetch(rpLedgers, vouchers) {
  const have = new Set((vouchers?.ledgers || []).map((l) => l.key))
  return (rpLedgers || []).filter((l) => l?.name && !have.has(matchKey(l.name))).map((l) => l.name)
}

/**
 * Merges a fetch into the store. `names` are the ledgers that were asked of
 * Tally (found or not, so a ledger Tally does not have is not asked again).
 * A voucher fetched again replaces its earlier lines. replace: start afresh.
 */
export function mergeVouchers(prev, fetched, names, { replace = false, fetchedAt = new Date().toISOString() } = {}) {
  const base = replace || !prev ? { ledgers: [], lines: [] } : prev
  const fresh = (fetched?.lines || []).map(compactLine)
  const ids = new Set(fresh.map((l) => l.voucherId))
  const keys = new Set((names || []).map(matchKey))
  return {
    source: { company: fetched?.company || prev?.source?.company || '', from: fetched?.from || '', to: fetched?.to || '' },
    fetchedAt,
    ledgers: [
      ...base.ledgers.filter((l) => !keys.has(l.key)),
      ...(names || []).map((name) => ({ key: matchKey(name), name, fetchedAt })),
    ],
    lines: [...base.lines.filter((l) => !ids.has(l.voucherId)), ...fresh],
  }
}

/** Drops ledgers no longer marked and the vouchers that touch none of the rest. */
export function pruneVouchers(vouchers, rpLedgers) {
  if (!vouchers) return vouchers
  const keep = new Set((rpLedgers || []).map((l) => matchKey(l.name)))
  const ledgers = vouchers.ledgers.filter((l) => keep.has(l.key))
  if (ledgers.length === vouchers.ledgers.length) return vouchers
  const hit = new Set(vouchers.lines.filter((l) => keep.has(matchKey(l.ledger))).map((l) => l.voucherId))
  return { ...vouchers, ledgers, lines: vouchers.lines.filter((l) => hit.has(l.voucherId)) }
}

/** The store as a dataset for captureSummary. */
export const vouchersDataset = (v) => ({ lines: v?.lines || [], company: v?.source?.company || '', from: v?.source?.from || '', to: v?.source?.to || '' })

/** From / To (yyyy-mm-dd) of the financial year: the FSG period, else the TB period text "2026-04-01 To 2027-03-31". */
export function periodDates(financialPeriod, tbPeriodText) {
  if (financialPeriod?.date_from && financialPeriod?.date_till) return { from: financialPeriod.date_from.slice(0, 10), to: financialPeriod.date_till.slice(0, 10) }
  const m = String(tbPeriodText || '').match(/(\d{4}-\d{2}-\d{2})\D+(\d{4}-\d{2}-\d{2})/)
  return m ? { from: m[1], to: m[2] } : { from: '', to: '' }
}

/** Company constitution (same test as General Notes' template choice). */
export function isCompanyEntity(entity) {
  const disp = String(entity?.constitution_display || '').toLowerCase()
  return !(disp.includes('partnership') || disp.includes('llp') || disp.includes('propriet'))
}

/**
 * A message a user can act on, from an IPC or Tally error. Electron wraps
 * main-process errors as "Error invoking remote method 'x': Error: ..."; that
 * prefix is dropped, and the known cases are explained in plain words.
 */
export function friendlyError(err, { tally } = {}) {
  const raw = String(err?.message || err || '').trim()
  if (/No handler registered/i.test(raw)) {
    return 'VERA was updated while it was open. Close VERA and open it again to finish the update.'
  }
  const msg = raw.replace(/^Error invoking remote method '[^']*':\s*/i, '').replace(/^(Error:\s*)+/i, '').trim()
  // Ledger Analysis' Tally fetch already explains the usual failures in plain
  // words; only a raw socket error code is reworded here.
  if (tally && /\b(ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENOTFOUND|ETIMEDOUT)\b|socket hang up/i.test(msg)) {
    return 'Could not reach Tally. Open Tally with this company loaded and its server enabled on the port shown (Help > Settings > Connectivity), then choose Get from Tally.'
  }
  return msg || 'Something went wrong.'
}

/**
 * True when the worksheet should be built or refreshed on entering step 3:
 * none yet, its parties differ from the RP ledgers, or the summary is newer.
 */
export function worksheetNeedsBuild(data) {
  if (!data?.rpLedgers?.length) return false
  const w = data.worksheet
  if (!w) return true
  if (ledgerKey((w.parties || []).map((p) => p.ledger)) !== ledgerKey(data.rpLedgers.map((l) => l.name))) return true
  const cap = data.summary?.capturedAt
  return !!cap && (!w.builtAt || cap > w.builtAt)
}

// ── Stage 3: worksheet ─────────────────────────────────────────────────────

/** A starting description for a voucher type and the side the RP ledger was posted. */
export function defaultNature(voucherType, side) {
  const v = normName(voucherType)
  if (v.includes('credit note')) return 'Sales return / credit note'
  if (v.includes('debit note')) return 'Purchase return / debit note'
  if (v.includes('sale')) return 'Sale of goods / services'
  if (v.includes('purchase')) return 'Purchase of goods / services'
  if (v.includes('receipt')) return 'Amount received'
  if (v.includes('payment')) return 'Amount paid'
  if (v.includes('payroll') || v.includes('salary')) return 'Remuneration'
  if (v.includes('journal')) return side === 'Dr' ? 'Journal entry (debited to party)' : 'Journal entry (credited to party)'
  return `${voucherType} (${side})`
}

const rowKey = (partyLedger, r) => `${normName(partyLedger)}|${r.kind}|${normName(r.voucherType)}|${r.side || ''}`

/**
 * Builds the worksheet from the summary and the TB closing balances. When a
 * previous worksheet is given, the CA's edits are kept: party names and
 * relationships (by ledger), and for matching rows the nature, adjustment and
 * basis. Rows added by hand stay. Extracted figures are always refreshed.
 */
export function buildWorksheet({ rpLedgers, summaryRows, ledgers, previous }) {
  const tbByName = new Map((ledgers || []).map((l) => [normName(l.name), l]))
  const prevParties = new Map((previous?.parties || []).map((p) => [normName(p.ledger), p]))
  const prevPartyById = new Map((previous?.parties || []).map((p) => [p.id, p]))
  const prevRows = new Map()
  for (const r of previous?.rows || []) {
    const p = prevPartyById.get(r.partyId)
    if (p && !r.manual) prevRows.set(rowKey(p.ledger, r), r)
  }

  const parties = []
  const rows = []
  for (const l of rpLedgers || []) {
    const old = prevParties.get(normName(l.name))
    // rpName: the Related Party's name (the ledger name to start with).
    // name: the name shown in the note; it copies rpName until the CA edits it
    // (nameLinked false). Workings saved before rpName existed had one name only.
    const rpName = old?.rpName || old?.name || l.name
    const nameLinked = old ? old.nameLinked !== false && (!old.name || old.name === rpName) : true
    const party = { id: old?.id || newRpId('p'), ledger: l.name, rpName, name: nameLinked ? rpName : old.name, nameLinked, relation: old?.relation || '' }
    parties.push(party)

    const fresh = []
    for (const s of (summaryRows || []).filter((s) => normName(s.ledger) === normName(l.name))) {
      if (s.debit > 0) fresh.push({ kind: 'txn', voucherType: s.voucherType, side: 'Dr', extracted: s.debit })
      if (s.credit > 0) fresh.push({ kind: 'txn', voucherType: s.voucherType, side: 'Cr', extracted: s.credit })
    }
    const tb = tbByName.get(normName(l.name))
    if (tb && Math.abs(tb.closing) >= 0.005) {
      fresh.push({ kind: 'balance', voucherType: '', side: tb.closing < 0 ? 'Dr' : 'Cr', extracted: Math.abs(tb.closing) })
    }
    for (const f of fresh) {
      const old2 = prevRows.get(rowKey(l.name, f))
      rows.push({
        id: old2?.id || newRpId('r'),
        partyId: party.id,
        kind: f.kind,
        voucherType: f.voucherType,
        side: f.side,
        nature: old2?.nature || (f.kind === 'balance'
          ? (f.side === 'Dr' ? 'Balance receivable at year end' : 'Balance payable at year end')
          : defaultNature(f.voucherType, f.side)),
        extracted: round2(f.extracted),
        adjustment: old2 ? toNum(old2.adjustment) : 0,
        basis: old2?.basis || '',
        manual: false,
        hidden: old2?.hidden === true,
      })
    }
    for (const m of (previous?.rows || []).filter((r) => r.manual && prevPartyById.get(r.partyId) && normName(prevPartyById.get(r.partyId).ledger) === normName(l.name))) {
      rows.push({ ...m, partyId: party.id })
    }
  }
  return { builtAt: new Date().toISOString(), parties, rows }
}

export const finalAmount = (r) => round2(toNum(r?.extracted) + toNum(r?.adjustment))

/** A row that goes into the note: not unticked by the CA and not nil. */
export const inNote = (r) => !r?.hidden && Math.abs(finalAmount(r)) >= 0.005

// ── Note HTML ──────────────────────────────────────────────────────────────

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const th = (t) => `<th><p><strong>${t}</strong></p></th>`
const td = (t) => `<td><p>${t}</p></td>`
const table = (headers, rows) =>
  `<table><tbody><tr>${headers.map(th).join('')}</tr>${rows.map((r) => `<tr>${r.map(td).join('')}</tr>`).join('')}</tbody></table>`

/**
 * The Related Party note body: A. parties and relationships, B. transactions
 * and year-end balances at their final (adjusted) figures. Rows whose final
 * amount is nil are left out. Same headings as the default templates.
 */
export function buildRelatedPartyNoteHtml(worksheet, { isCompany } = {}) {
  const parties = worksheet?.parties || []
  const byId = new Map(parties.map((p) => [p.id, p]))
  const listed = parties.filter((p) => (worksheet?.rows || []).some((r) => r.partyId === p.id && inNote(r)))
  const aRows = listed.map((p, i) => [String(i + 1), esc(p.name), esc(p.relation)])
  const txn = []
  for (const p of listed) {
    const rs = (worksheet.rows || []).filter((r) => r.partyId === p.id && inNote(r))
    rs.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'balance' ? 1 : -1))
    for (const r of rs) txn.push([String(txn.length + 1), esc(p.name), esc(p.relation), esc(r.nature), fmtAmt(finalAmount(r))])
  }
  if (!aRows.length) aRows.push(['', 'Nil', ''])
  if (!txn.length) txn.push(['', 'Nil', '', '', ''])

  if (isCompany) {
    return (
      `<p>Transactions with the Key Management Personnel and other related parties are as under:</p>` +
      `<p><strong>A. Name of related parties and nature of related party relationship:</strong></p>` +
      table(['Sr. No.', 'Name of Related Person', 'Relation'], aRows) +
      `<p><strong>B. Transactions with the Related Party are as under:</strong></p>` +
      table(['Sr. No.', 'Name of Related Person', 'Relation', 'Nature of Transaction', 'Amount (₹)'], txn)
    )
  }
  return (
    `<ul><li><p><strong>Name of Related Party</strong></p></li></ul>` +
    table(['Sl. No.', 'Name of Related Party', 'Relation'], aRows) +
    `<ul><li><p><strong>Transaction with Related Party</strong></p></li></ul>` +
    table(['Sl. No.', 'Name of Related Party', 'Relation', 'Nature of Transaction', 'Amount of Transaction (₹)'], txn)
  )
}

/** Index of the General Notes point that holds the Related Party disclosure, or -1. */
export function findRelatedPartyPoint(points) {
  return (points || []).findIndex((p) => /related\s+part(y|ies)/i.test(p?.header || ''))
}

// ── Bringing the prepared table into A/c Policy ────────────────────────────
// The table prepared in VERA Tools > Related Parties is the saved worksheet.
// It reaches A/c Policy in one of three ways, all writing the same table into
// the Related Party point: Post to Notes (VERA Tools), Copy from VERA Tools
// (A/c Policy toolbar), or Yes on the prompt shown when Financial Statement
// Review opens and the prepared table has not been copied since it changed.

/** When the worksheet was last changed (built, refreshed or edited). */
export const worksheetEditedAt = (ws) => ws?.editedAt || ws?.builtAt || null

/** What the prepared table holds, or null when there is nothing to copy. */
export function preparedTable(data, { isCompany } = {}) {
  const ws = data?.worksheet
  const rows = (ws?.rows || []).filter(inNote)
  if (!rows.length) return null
  const parties = (ws.parties || []).filter((p) => rows.some((r) => r.partyId === p.id))
  return {
    html: buildRelatedPartyNoteHtml(ws, { isCompany }),
    parties: parties.length,
    rows: rows.length,
    total: round2(rows.reduce((t, r) => t + finalAmount(r), 0)),
    editedAt: worksheetEditedAt(ws),
  }
}

/**
 * True when Financial Statement Review should ask to copy the prepared table:
 * there is one, it changed after it was last posted or copied, the CA has not
 * answered No for this version, and has not chosen Maybe later for it in this
 * VERA session (`snoozed`: a Set of "entityPeriodId|editedAt").
 */
export function shouldPromptCopy(data, { entityPeriodId, snoozed } = {}) {
  const ws = data?.worksheet
  if (!ws || !(ws.rows || []).some(inNote)) return false
  const edited = worksheetEditedAt(ws)
  if (!edited) return false
  if (data.sentAt && data.sentAt >= edited) return false
  if (data.promptDeclinedAt && data.promptDeclinedAt === edited) return false
  return !(snoozed && snoozed.has(`${entityPeriodId}|${edited}`))
}

const TABLE = /<table\b[\s\S]*?<\/table>/gi

/**
 * T-147: only the tables of the Related Party point are replaced; its wording is kept. The point's tables are swapped
 * in order for the prepared ones (A. parties, B. transactions). Prepared tables beyond the point's own are added after
 * its last table. A point with no table yet takes the whole prepared body.
 */
export function replaceTablesOnly(existingHtml, preparedHtml) {
  const fresh = String(preparedHtml || '').match(TABLE) || []
  const own = String(existingHtml || '').match(TABLE) || []
  if (!fresh.length || !own.length) return preparedHtml
  let i = 0
  let out = String(existingHtml).replace(TABLE, (t) => (i < fresh.length ? fresh[i++] : t))
  if (i < fresh.length) {
    const lastEnd = out.lastIndexOf('</table>') + '</table>'.length
    out = out.slice(0, lastEnd) + fresh.slice(i).join('') + out.slice(lastEnd)
  }
  return out
}

/**
 * The A/c Policy note with the table placed in its Related Party point (only the
 * tables replaced, wording, heading and position kept), or a new point at the end
 * when there is none. Returns { note, target: { exists, label, header } }.
 */
export function withRelatedPartyTable(note, html, { isCompany } = {}) {
  const points = note?.points || []
  const idx = findRelatedPartyPoint(points)
  if (idx >= 0) {
    return {
      note: { ...note, points: points.map((pt, i) => (i === idx ? { ...pt, contentHtml: replaceTablesOnly(pt.contentHtml, html) } : pt)) },
      target: { exists: true, label: noteLabel(note, idx), header: points[idx].header },
    }
  }
  const header = isCompany ? 'Related Party Disclosure' : 'Related Party Transaction'
  const appended = { ...note, points: [...points, { id: `pt_${Date.now()}_rp`, header, contentHtml: html }] }
  return {
    note: appended,
    target: { exists: false, label: noteLabel(appended, points.length), header },
  }
}

/** Where the table would go, without changing the note. */
export function relatedPartyTarget(note, { isCompany } = {}) {
  return withRelatedPartyTable(note, '', { isCompany }).target
}
