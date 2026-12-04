// Year-End Adjustment Entries (AJE): the rules of the Pass AJE dialog, the register and the Adjustments view.
// Screen logic only (T-088 Phase 3 UI): nothing here reads or writes the database. Where entries are stored, and how posting
// feeds the adjustment path, is decided separately (see the storage proposal) - this file only says what an entry is.
//
// An entry: { id, no: 'AJE-001', date: 'YYYY-MM-DD', narration, reason, status: 'draft' | 'posted' | 'reversed',
//   lines: [{ side: 'dr' | 'cr', ledger_key, ledger_name, tb_row_id, amount }], attachment: { name } | null,
//   passed_by, passed_at, reversed_by, reversed_at, reverses_id, reversal_id }
// Money is compared in whole paise so 0.10 + 0.20 equals 0.30.

export const AJE_REASONS = ['Accrual', 'Prepayment', 'Provision', 'Depreciation', 'Reclass', 'Error correction', 'Reversal']
export const AJE_STATUS = { draft: 'Draft', posted: 'Posted', reversed: 'Reversed' }

/** Whole paise for an amount (or 0 for anything that is not a number). */
export const toPaise = (n) => { const v = Number(n); return Number.isFinite(v) ? Math.round(v * 100) : 0 }
export const fromPaise = (p) => p / 100

/** "1,23,456.78" or 1234.5 -> a number, or null when it is not an amount. */
export function parseAmount(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const t = String(value).replace(/[,\s₹]/g, '').trim()
  if (t === '') return null
  if (!/^[+-]?\d*\.?\d+$/.test(t) && !/^[+-]?\d+\.$/.test(t)) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export const inr2 = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// ── Number ─────────────────────────────────────────────────────────────────────
/** The next entry number, in order: AJE-001, AJE-002 ... Drafts, posted and reversal entries all take a number, none is reused. */
export function nextAjeNo(entries) {
  let max = 0
  for (const e of entries || []) {
    const m = /^AJE-(\d+)$/.exec(String(e?.no || ''))
    if (m) max = Math.max(max, Number(m[1]))
  }
  return 'AJE-' + String(max + 1).padStart(3, '0')
}

// ── Date ───────────────────────────────────────────────────────────────────────
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/
/** Dates are compared as text in ISO form, which sorts correctly; a malformed date is not inside any period. */
export const isIsoDate = (d) => {
  const m = ISO.exec(String(d || ''))
  if (!m) return false
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3]
}
/** The period of the selected year: { start, end } in ISO form, from an entity_periods row. */
export function periodBounds(period) {
  const start = String(period?.date_from || '').slice(0, 10)
  const end = String(period?.date_till || '').slice(0, 10)
  return isIsoDate(start) && isIsoDate(end) ? { start, end } : null
}
/** A new entry is dated at the period end until the user changes it. */
export const defaultAjeDate = (period) => periodBounds(period)?.end || ''
export function dateInPeriod(date, period) {
  const b = periodBounds(period)
  if (!b || !isIsoDate(date)) return false
  return date >= b.start && date <= b.end
}
/** 2027-03-31 -> 31-03-2027, as the boards show it. */
export const showDate = (d) => (isIsoDate(d) ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : (d || '—'))

// ── Lines ──────────────────────────────────────────────────────────────────────
export const newLine = (side) => ({ id: Math.random().toString(36).slice(2, 9), side, ledger_key: '', ledger_name: '', tb_row_id: null, amount: '' })

/** Total Dr, Total Cr and the difference, in paise and in rupees. Blank and unreadable amounts count as nothing. */
export function totalsOf(lines) {
  let dr = 0, cr = 0
  for (const l of lines || []) {
    const p = toPaise(parseAmount(l.amount) ?? 0)
    if (l.side === 'dr') dr += p; else cr += p
  }
  return { drPaise: dr, crPaise: cr, diffPaise: dr - cr, dr: fromPaise(dr), cr: fromPaise(cr), diff: fromPaise(dr - cr) }
}

/** The amount that would balance the entry if it were entered on line `index` (what the "=" key fills), or null. */
export function balancingAmount(lines, index) {
  const line = lines?.[index]
  if (!line) return null
  let same = 0, other = 0
  lines.forEach((l, i) => {
    const p = toPaise(parseAmount(l.amount) ?? 0)
    if (l.side === line.side) { if (i !== index) same += p } else other += p
  })
  const need = other - same
  return need > 0 ? fromPaise(need) : null
}

// Bank, cash and GST ledgers carry a warning: a posting there should agree to the bank statement, the cash book or the returns.
const BANK = /\b(bank|b\/?a\/?c|cash\s*credit|overdraft|od\s*a\/?c|cc\s*a\/?c|current account)\b/i
const CASH = /\b(cash\s*(in|on)\s*hand|cash\s*a\/?c|petty\s*cash|cash\s*balance|cash)\b/i
const GST = /\b(gst|igst|cgst|sgst|utgst|input\s*tax|output\s*tax|itc|tax\s*credit)\b/i
/** 'bank' | 'cash' | 'gst' | null, from the ledger's name and, when known, its mapping. */
export function riskKindOf(ledger) {
  const text = [ledger?.ledger_name || ledger?.name, ledger?.mapping2_resultant, ledger?.mapping3_resultant].filter(Boolean).join(' ')
  if (!text) return null
  if (GST.test(text)) return 'gst'
  if (BANK.test(text)) return 'bank'
  if (CASH.test(text)) return 'cash'
  return null
}
const RISK_TEXT = {
  bank: 'Bank ledger. Its balance should agree to the bank statement. Add a reason or choose another ledger. Posting is still allowed.',
  cash: 'Cash ledger. Its balance should agree to the cash book. Posting is still allowed.',
  gst: 'GST ledger. Its balance should agree to the GST returns. Posting is still allowed.',
}

/**
 * The guards of the dialog. Returns { byLine: { [lineId]: { errors: [], warnings: [] } }, errors: n, warnings: n }.
 * ERRORS block Post: no ledger, or an amount that is blank, zero or negative.
 * WARNINGS do not: the same ledger on both sides, the same ledger twice on one side, a bank, cash or GST ledger.
 */
export function checkLines(lines, ledgerInfo = () => null) {
  const byLine = {}
  let errors = 0, warnings = 0
  const add = (id, kind, text) => { (byLine[id] ||= { errors: [], warnings: [] })[kind].push(text); kind === 'errors' ? errors++ : warnings++ }
  const used = new Map()   // ledger_key -> { dr: [ids], cr: [ids] }
  for (const l of lines || []) {
    byLine[l.id] ||= { errors: [], warnings: [] }
    if (!l.ledger_key) add(l.id, 'errors', 'Choose a ledger. Post is blocked until this is fixed.')
    const amt = parseAmount(l.amount)
    if (l.amount === '' || l.amount === null || l.amount === undefined || amt === null) add(l.id, 'errors', 'Enter an amount. Post is blocked until this is fixed.')
    else if (toPaise(amt) <= 0) add(l.id, 'errors', 'Amount must be more than 0.00. Post is blocked until this is fixed.')
    if (l.ledger_key) {
      const u = used.get(l.ledger_key) || { dr: [], cr: [] }
      u[l.side].push(l.id)
      used.set(l.ledger_key, u)
      if (ledgerInfo(l.ledger_key)?.unmapped) add(l.id, 'warnings', 'No mapping yet (a zero-balance ledger). It is mapped by the Auto-Mapping rules when you post; if no rule matches, posting is refused and you map it manually first.')
      const kind = riskKindOf({ ledger_name: l.ledger_name, ...(ledgerInfo(l.ledger_key) || {}) })
      if (kind) add(l.id, 'warnings', RISK_TEXT[kind])
    }
  }
  for (const [, u] of used) {
    if (u.dr.length && u.cr.length) for (const id of [...u.dr, ...u.cr]) add(id, 'warnings', 'Same ledger on both Dr and Cr. The entry has no effect on it. Remove both lines or choose another ledger.')
    for (const side of ['dr', 'cr']) if (u[side].length > 1) for (const id of u[side]) add(id, 'warnings', `This ledger is already a ${side === 'dr' ? 'debit' : 'credit'} line in this entry. Merge the two lines unless they differ.`)
  }
  return { byLine, errors, warnings }
}

/**
 * Why Post is disabled, as a list of reasons (empty when the entry can be posted).
 * Needs: a date inside the period, a reason, at least one Dr and one Cr line, no errors, and Dr = Cr to the paisa.
 */
export function postBlockers({ lines, date, period, reason, ledgerInfo }) {
  const out = []
  if (!dateInPeriod(date, period)) {
    const b = periodBounds(period)
    out.push(b ? `Date must fall in the period, ${showDate(b.start)} to ${showDate(b.end)}.` : 'The period of this year is not known.')
  }
  if (!AJE_REASONS.includes(reason)) out.push('Choose a reason.')
  const drLines = (lines || []).filter(l => l.side === 'dr').length
  const crLines = (lines || []).filter(l => l.side === 'cr').length
  if (!drLines || !crLines) out.push('Add at least one debit line and one credit line.')
  const t = totalsOf(lines)
  if (t.diffPaise !== 0) out.push(`Difference is ${inr2(Math.abs(t.diff))}; it must be exactly 0.00.`)
  const c = checkLines(lines, ledgerInfo)
  if (c.errors) out.push(`${c.errors} error${c.errors === 1 ? '' : 's'} to fix.`)
  return out
}

// ── Effect on the ledgers ──────────────────────────────────────────────────────
/**
 * What the entries do to each ledger: Map ledger_key -> { dr, cr, entries: [{ id, no }] }, summed over every entry that has been posted
 * (status Posted, and Reversed originals, which are cancelled by their own linked reversal entry). Drafts have no effect.
 */
export function ledgerEffects(entries) {
  const out = new Map()
  for (const e of entries || []) {
    if (e.status === 'draft') continue
    for (const l of e.lines || []) {
      const cur = out.get(l.ledger_key) || { drPaise: 0, crPaise: 0, entries: [] }
      const p = toPaise(parseAmount(l.amount) ?? 0)
      if (l.side === 'dr') cur.drPaise += p; else cur.crPaise += p
      if (!cur.entries.some(x => x.id === e.id)) cur.entries.push({ id: e.id, no: e.no })
      out.set(l.ledger_key, cur)
    }
  }
  for (const v of out.values()) { v.dr = fromPaise(v.drPaise); v.cr = fromPaise(v.crPaise); v.entries.sort((a, b) => String(a.no).localeCompare(String(b.no))) }
  return out
}

/** The tag beside a ledger's name: the first entry and a count of the others, "AJE-002 +1"; '' when none. */
export function ajeTagText(effect) {
  const list = effect?.entries || []
  if (!list.length) return ''
  return list.length > 1 ? `${list[0].no} +${list.length - 1}` : list[0].no
}

/** The revised closing balance of a ledger: closing balance (Cr positive) + AJE credits - AJE debits. */
export const revisedBalance = (closing, effect) => (Number(closing) || 0) + (effect ? effect.cr - effect.dr : 0)

// ── Reversal ───────────────────────────────────────────────────────────────────
/** The linked entry that cancels `entry`: same ledgers and amounts on the opposite sides. Posted as a new entry, nothing is edited. */
export function buildReversal(entry, { no, date, by, at }) {
  return {
    no, date, status: 'posted', reason: 'Reversal',
    narration: `Reversal of ${entry.no}`,
    reverses_id: entry.id,
    lines: (entry.lines || []).map(l => ({ ...l, id: undefined, side: l.side === 'dr' ? 'cr' : 'dr' })),
    attachment: null, passed_by: by, passed_at: at,
  }
}
export const canReverse = (e) => e?.status === 'posted' && !e.reversal_id && e.reason !== 'Reversal'
export const canEditDraft = (e) => e?.status === 'draft'

// ── Re-import ──────────────────────────────────────────────────────────────────
/**
 * Importing a Trial Balance that already has posted entries: the ledgers with an entry whose imported balance is different now.
 * `before` and `after` are { ledger_key: importedBalance } maps; returns [{ ledger_key, old, now, change, entries }] in a stable order.
 */
export function reimportChanges(before, after, effects) {
  const out = []
  for (const [key, eff] of effects || []) {
    if (!before || !after) continue
    const o = Number(before[key] ?? 0), n = Number(after[key] ?? 0)
    if (toPaise(o) !== toPaise(n)) out.push({ ledger_key: key, old: o, now: n, change: fromPaise(toPaise(n) - toPaise(o)), entries: eff.entries })
  }
  return out.sort((a, b) => a.ledger_key.localeCompare(b.ledger_key))
}

// ── Register ───────────────────────────────────────────────────────────────────
/** The amount of an entry: its total debit (equal to its total credit once posted). */
export const entryAmount = (e) => totalsOf(e?.lines).dr
/** "02-12 13:02" from a time stamp, for the Passed by / Reversed by columns; '' when there is none. */
export function showStamp(iso) {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getDate())}-${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`
}
