import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { fsgApi } from '../../api.js'
import { formatDisplayDate } from '../../../../utils/displayDate.js'
import { fetchFromTally } from '../../../ledger-analysis/tallyClient'
import {
  RELATIONSHIPS, normName, tbLedgers, fmtDrCr, fmtAmt, totalsByVoucherType,
  buildWorksheet, finalAmount, inNote, buildRelatedPartyNoteHtml, newRpId,
  captureSummary, summaryNeedsPull, storedVouchers, ledgersToFetch, mergeVouchers, pruneVouchers, vouchersDataset, worksheetNeedsBuild, periodDates, friendlyError,
} from '../../utils/relatedParties'

// VERA Tools > Related Parties (the working screen; RelatedPartiesTool.jsx
// finds the engagement's client, year and Trial Balance and posts the note).
//   1. Ledgers    every Trial Balance ledger; move ledgers to Related Parties.
//   2. Summary    count and value by voucher type for the RP ledgers, from the
//                 vouchers of those ledgers only, fetched from Tally for the
//                 financial year with Ledger Analysis' Tally fetch (read-only).
//   3. Worksheet  editable: name and relationship of each party, nature of
//                 each transaction, increase / decrease with its basis. "Post
//                 to Notes" writes the final table into the Related Party point
//                 of Financial Statement Review > A/c Policy.
// Moving to step 2 fetches from Tally by itself the vouchers of RP ledgers not
// fetched before for this year and summarises the marked ledgers;
// moving to step 3 builds or refreshes the worksheet (edits kept). Posting
// asks on screen first and then shows what was posted.
// Everything is saved per financial year (relatedParties:get / save).

// The related-party vouchers fetched from Tally are saved with the year's
// working (data.vouchers), so they are not fetched again: a newly marked
// ledger is fetched on its own and merged in, and Get from Tally fetches all
// marked ledgers again.
const TALLY_PREF = 'vera-rp-tally'
function readTallyPref() {
  try { const v = JSON.parse(localStorage.getItem(TALLY_PREF) || 'null'); if (v && typeof v === 'object') return { host: String(v.host || 'localhost'), port: String(v.port || '9000'), company: String(v.company || '') } } catch { /* not remembered */ }
  return { host: 'localhost', port: '9000', company: '' }
}
function writeTallyPref(v) { try { localStorage.setItem(TALLY_PREF, JSON.stringify(v)) } catch { /* not remembered */ } }

const EMPTY = { rpLedgers: [], summary: null, worksheet: null, sentAt: null }
const STEPS = [
  { key: 'ledgers', label: '1. Ledgers' },
  { key: 'summary', label: '2. Summary by voucher type' },
  { key: 'worksheet', label: '3. Worksheet' },
  { key: 'reports', label: '4. Reports' },
]

// Reports shows the Related Party point exactly as Post to Notes writes it into
// A/c Policy (same HTML, same table look as A/c Policy's editor, read-only).
const REPORT_CSS = `
.fsg-rp-report .ProseMirror { font-size: 0.8125rem; line-height: 1.6; color: #1f2937; }
.fsg-rp-report .ProseMirror p { margin: 0 0 0.5rem; }
.fsg-rp-report .ProseMirror ul { list-style: disc; padding-left: 1.375rem; margin: 0 0 0.5rem; }
.fsg-rp-report .ProseMirror ol { list-style: decimal; padding-left: 1.375rem; margin: 0 0 0.5rem; }
.fsg-rp-report .ProseMirror table { border-collapse: collapse; width: 100%; margin: 0.5rem 0; }
.fsg-rp-report .ProseMirror table td, .fsg-rp-report .ProseMirror table th { border: 1px solid #d1d5db; padding: 0.25rem 0.5rem; vertical-align: top; }
.fsg-rp-report .ProseMirror table th { background: #f3f4f6; font-weight: 600; text-align: left; }
@media screen {
  .dark .fsg-rp-report .ProseMirror { color: #e2e8f0; }
  .dark .fsg-rp-report .ProseMirror table td, .dark .fsg-rp-report .ProseMirror table th { border-color: #475569; }
  .dark .fsg-rp-report .ProseMirror table th { background: #1e293b; }
  .dark .fsg-rp-report .ProseMirror td[style*="background"] { color: #111827; }
}
`

const btn = 'px-2.5 py-1 border border-gray-300 text-gray-700 rounded bg-white hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 transition text-xs font-medium disabled:opacity-40 disabled:hover:bg-white'
const btnPrimary = 'fsr-primary px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 transition text-xs font-medium disabled:opacity-40'
const thCls = 'px-2 py-1.5 text-left text-xs font-semibold text-gray-600 bg-gray-50 border-b border-gray-200 sticky top-0 z-10'
const tdCls = 'px-2 py-1 text-xs border-b border-gray-100 align-middle'
const num = 'text-right tabular-nums whitespace-nowrap'
const fmtDate = formatDisplayDate
const fmtStamp = (iso) => formatDisplayDate(iso, { time: true })
const inputCls = 'px-2 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400'

// Keeps the typed text while editing so "-" or "1,00" are not lost mid-entry; commits on blur / Enter.
function AmountInput({ value, onCommit, ariaLabel }) {
  const [text, setText] = useState(value ? String(value) : '')
  useEffect(() => { setText(value ? String(value) : '') }, [value])
  const commit = () => {
    const x = parseFloat(String(text).replace(/,/g, ''))
    const v = Number.isFinite(x) ? Math.round(x * 100) / 100 : 0
    if (v !== (value || 0)) onCommit(v)
    setText(v ? String(v) : '')
  }
  return (
    <input
      type="text" inputMode="decimal" aria-label={ariaLabel} value={text} placeholder="0"
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      className="w-28 px-1.5 py-0.5 text-xs text-right border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400 tabular-nums"
    />
  )
}

function LedgerTable({ rows, selected, onToggle, onToggleAll, onOpen, full, emptyText }) {
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.name))
  return (
    <div className="flex-1 overflow-auto border border-gray-200 rounded">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={`${thCls} w-8`}><input type="checkbox" aria-label="Select all" checked={allOn} onChange={() => onToggleAll(!allOn)} /></th>
            <th className={thCls}>Ledger</th>
            <th className={thCls}>Group</th>
            {full && <th className={`${thCls} ${num}`}>Opening</th>}
            {full && <th className={`${thCls} ${num}`}>Debit</th>}
            {full && <th className={`${thCls} ${num}`}>Credit</th>}
            <th className={`${thCls} ${num}`}>Closing</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} onDoubleClick={() => onOpen(r)} className={`cursor-default ${selected.has(r.name) ? 'bg-blue-50' : 'hover:bg-gray-50'}`} title="Double-click to move">
              <td className={tdCls}><input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(r.name)} onChange={() => onToggle(r.name)} /></td>
              <td className={`${tdCls} font-medium text-gray-800`}>{r.name}{r.missing && <span className="ml-1 text-amber-600" title="Not in the current Trial Balance">(not in TB)</span>}</td>
              <td className={`${tdCls} text-gray-500`}>{r.group || r.parent}</td>
              {full && <td className={`${tdCls} ${num}`}>{fmtDrCr(r.opening)}</td>}
              {full && <td className={`${tdCls} ${num}`}>{r.debit ? fmtAmt(r.debit) : '-'}</td>}
              {full && <td className={`${tdCls} ${num}`}>{r.credit ? fmtAmt(r.credit) : '-'}</td>}
              <td className={`${tdCls} ${num}`}>{fmtDrCr(r.closing)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={full ? 7 : 4} className="px-3 py-8 text-center text-xs text-gray-400">{emptyText}</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

export default function RelatedPartiesWorking({ entity, activeTB, financialPeriod, isCompany, getNoteTarget, onSendToNote, onOpenNotes }) {
  const entityPeriodId = activeTB?.entity_period_id
  const [data, setData] = useState(null)
  const [ledgers, setLedgers] = useState([])
  const [step, setStep] = useState('ledgers')
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [selLeft, setSelLeft] = useState(() => new Set())
  const [selRight, setSelRight] = useState(() => new Set())
  const [notice, setNotice] = useState('')          // what happened by itself on entering a step
  const [dialog, setDialog] = useState(null)        // { kind: 'confirm' | 'done' | 'failed', ... }
  const [posting, setPosting] = useState(false)
  const [reportTarget, setReportTarget] = useState(null) // the A/c Policy point the report goes to
  const dialogRef = useRef(null)
  dialogRef.current = dialog
  const saveTimer = useRef(null)
  const pending = useRef(null)

  const dataRef = useRef(null)

  // Saves whatever is waiting; resolves true when saved. A locked or final
  // year is refused by the main process and the message is shown.
  const flush = useCallback((doneStatus = 'Saved') => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
    const next = pending.current
    pending.current = null
    if (!next || !entity?.id || !entityPeriodId) return Promise.resolve(true)
    setStatus('Saving...')
    return fsgApi.saveRelatedParties(entity.id, entityPeriodId, next)
      .then(() => { setStatus(doneStatus); return true })
      .catch((err) => { console.error('Failed to save Related Parties:', err); setStatus(`Not saved: ${friendlyError(err)}`); return false })
  }, [entity?.id, entityPeriodId])

  // State changes are computed from the latest data held in a ref (not inside
  // a setState updater), so the value to save is known at once.
  const update = useCallback((fn, { now = false, doneStatus } = {}) => {
    const prev = dataRef.current || EMPTY
    let next = fn(prev)
    // Any change to the worksheet is stamped, so Financial Statement Review
    // knows the prepared table is newer than what A/c Policy holds.
    if (next.worksheet && next.worksheet !== prev.worksheet) next = { ...next, worksheet: { ...next.worksheet, editedAt: new Date().toISOString() } }
    dataRef.current = next
    setData(next)
    pending.current = next
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (now) return flush(doneStatus)
    saveTimer.current = setTimeout(() => flush(), 500)
    return Promise.resolve(true)
  }, [flush])

  // Leaving the tab (or another engagement) saves anything still waiting.
  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => () => { flushRef.current() }, [])

  useEffect(() => {
    if (!entity?.id || !entityPeriodId || !activeTB?.id) return
    let live = true
    Promise.all([
      fsgApi.getRelatedParties(entity.id, entityPeriodId).catch(() => null),
      fsgApi.getTBRows(activeTB.id).catch(() => []),
    ]).then(([saved, rows]) => {
      if (!live) return
      dataRef.current = { ...EMPTY, ...(saved || {}) }
      setData(dataRef.current)
      setLedgers(tbLedgers(rows))
    })
    return () => { live = false }
  }, [entity?.id, entityPeriodId, activeTB?.id])


  // ── Stage 1 ──
  const rpSet = useMemo(() => new Set((data?.rpLedgers || []).map((l) => normName(l.name))), [data?.rpLedgers])
  const byName = useMemo(() => new Map(ledgers.map((l) => [normName(l.name), l])), [ledgers])
  const left = useMemo(() => {
    const q = normName(search)
    return ledgers.filter((l) => !rpSet.has(normName(l.name)) && (!q || normName(`${l.name} ${l.group} ${l.parent}`).includes(q)))
  }, [ledgers, rpSet, search])
  const right = useMemo(() => (data?.rpLedgers || []).map((l) => byName.get(normName(l.name)) || { name: l.name, parent: l.parent, group: l.parent, opening: 0, debit: 0, credit: 0, closing: 0, missing: true }), [data?.rpLedgers, byName])

  const moveToRp = (names) => {
    if (!names.length) return
    update((d) => {
      const have = new Set(d.rpLedgers.map((l) => normName(l.name)))
      const add = names.filter((n) => !have.has(normName(n))).map((n) => ({ name: n, parent: byName.get(normName(n))?.group || byName.get(normName(n))?.parent || '' }))
      return { ...d, rpLedgers: [...d.rpLedgers, ...add].sort((a, b) => a.name.localeCompare(b.name)) }
    })
    setSelLeft(new Set())
  }
  const removeFromRp = (names) => {
    if (!names.length) return
    const drop = new Set(names.map(normName))
    update((d) => {
      const rpLedgers = d.rpLedgers.filter((l) => !drop.has(normName(l.name)))
      return { ...d, rpLedgers, vouchers: d.vouchers ? pruneVouchers(d.vouchers, rpLedgers) : d.vouchers }
    })
    setSelRight(new Set())
  }
  const toggle = (setter) => (name) => setter((s) => { const n = new Set(s); n.has(name) ? n.delete(name) : n.add(name); return n })
  const toggleAll = (setter, rows) => (on) => setter(on ? new Set(rows.map((r) => r.name)) : new Set())

  // ── Stage 2 ──
  // The vouchers come from Tally for exactly this financial year, so it can
  // never belong to another year.
  const period = periodDates(financialPeriod, activeTB?.period)
  const [tally, setTally] = useState(readTallyPref)
  const [fetching, setFetching] = useState('')       // progress text while Tally is read
  const [tallyError, setTallyError] = useState('')
  const fetchingRef = useRef(false)
  const setTallyField = (k, v) => setTally((t) => { const n = { ...t, [k]: v }; writeTallyPref(n); return n })

  // Fetches from Tally (Ledger Analysis' fetch) the year's vouchers of the
  // given ledgers only. Returns the dataset or null; a failure is shown in
  // plain words.
  const getFromTally = async (onlyLedgers) => {
    if (fetchingRef.current) return null
    if (!period.from || !period.to) { setTallyError('The financial year of this Trial Balance is not known, so the vouchers cannot be fetched.'); return null }
    if (!onlyLedgers?.length) return null
    fetchingRef.current = true
    setTallyError('')
    setFetching('Connecting to Tally...')
    try {
      return await fetchFromTally(
        { host: tally.host.trim() || 'localhost', port: tally.port.trim() || '9000', company: tally.company.trim(), from: period.from, to: period.to, includeDayBook: true, method: 'auto', onlyLedgers },
        (p) => setFetching(p?.label ? `${p.label}${p.total ? ` (${p.done}/${p.total})` : ''}` : 'Reading the related-party vouchers from Tally...'),
      )
    } catch (err) {
      setTallyError(friendlyError(err, { tally: true }))
      return null
    } finally {
      fetchingRef.current = false
      setFetching('')
    }
  }
  // The vouchers already fetched for this year (saved with the working), less
  // the ledgers no longer marked.
  const keptVouchers = (d) => pruneVouchers(storedVouchers(d, period), d.rpLedgers)
  const withSummary = (d, vouchers) => ({ ...d, vouchers, summary: captureSummary(vouchersDataset(vouchers), vouchers?.fetchedAt, d.rpLedgers) })
  // Fetches `names` and keeps them with the working: merged into what was
  // fetched before, or (replace) in place of it. Then summarises.
  const fetchAndKeep = async (names, { replace = false } = {}) => {
    const ds = await getFromTally(names)
    if (!ds) return null
    await update((d) => withSummary(d, mergeVouchers(replace ? null : keptVouchers(d), ds, names, { replace })))
    return { vouchers: new Set(ds.lines.map((l) => l.voucherId)).size, ledgers: names.length }
  }
  const fetchedNotice = (got, { added } = {}) =>
    `${got.vouchers.toLocaleString('en-IN')} voucher${got.vouchers === 1 ? '' : 's'} of ${added ? 'the newly marked' : 'the'} ${got.ledgers} related-party ledger${got.ledgers === 1 ? '' : 's'} fetched from Tally and summarised${added ? '; the vouchers fetched earlier were kept, not fetched again' : ''}.`
  // "Get from Tally" always fetches every marked ledger again.
  const getAgain = async () => {
    const names = (dataRef.current?.rpLedgers || []).map((l) => l.name)
    const got = await fetchAndKeep(names, { replace: true })
    if (got) setNotice(fetchedNotice(got))
  }
  const kept = storedVouchers(data, period)
  const summaryRows = data?.summary?.rows || []
  const summarised = new Set(summaryRows.map((r) => normName(r.ledger)))
  // RP ledgers with no voucher in the period: shown as information (they keep their year-end balance).
  const notInSummary = data?.summary?.unmatched
    ? data.rpLedgers.filter((l) => data.summary.unmatched.some((u) => normName(u) === normName(l.name)))
    : (data?.rpLedgers || []).filter((l) => !summarised.has(normName(l.name)))
  const vtTotals = useMemo(() => totalsByVoucherType(summaryRows), [summaryRows])
  const summaryByLedger = useMemo(() => {
    const m = new Map()
    for (const r of summaryRows) { if (!m.has(r.ledger)) m.set(r.ledger, []); m.get(r.ledger).push(r) }
    return [...m.entries()]
  }, [summaryRows])

  // ── Stage 3 ──
  const ws = data?.worksheet
  const rebuild = (d) => ({ ...d, worksheet: buildWorksheet({ rpLedgers: d.rpLedgers, summaryRows: d.summary?.rows || [], ledgers, previous: d.worksheet }) })
  const build = () => {
    update(rebuild)
    setNotice('Worksheet refreshed from the summary and Trial Balance; your edits were kept.')
  }

  // Moving to a step does the work that step needs, so no extra click is
  // required: step 2 summarises the marked ledgers when that is missing or the
  // marks changed, fetching from Tally first only the ledgers never fetched for this year; step 3 builds or refreshes the worksheet, keeping every edit.
  const goTo = async (target) => {
    setStep(target)
    setNotice('')
    if (target === 'ledgers') return
    if (target === 'reports') {
      getNoteTarget?.().then((t) => setReportTarget(t || null)).catch(() => setReportTarget(null))
    }
    const msgs = []
    // Only ledgers never fetched for this year are asked of Tally; the rest
    // come from the vouchers kept with the working.
    if (dataRef.current && summaryNeedsPull(dataRef.current)) {
      const missing = ledgersToFetch(dataRef.current.rpLedgers, keptVouchers(dataRef.current))
      if (missing.length) {
        const added = !!keptVouchers(dataRef.current)?.ledgers.length
        const got = await fetchAndKeep(missing)
        if (got) msgs.push(fetchedNotice(got, { added }))
      } else {
        update((d) => withSummary(d, keptVouchers(d)))
        msgs.push('Summary updated for the ledgers now marked, from the vouchers already fetched (Tally not asked again).')
      }
    }
    if ((target === 'worksheet' || target === 'reports') && dataRef.current && worksheetNeedsBuild(dataRef.current)) {
      const had = !!dataRef.current.worksheet
      update(rebuild)
      msgs.push(had ? 'Worksheet updated from the latest summary; your edits were kept.' : 'Worksheet built from the summary and Trial Balance.')
    }
    setNotice(msgs.join(' '))
  }
  const setParty = (id, patch) => update((d) => ({ ...d, worksheet: { ...d.worksheet, parties: d.worksheet.parties.map((p) => (p.id === id ? { ...p, ...patch } : p)) } }))
  // The note name copies the Related Party name until it is changed by hand.
  const setRpName = (p, rpName) => setParty(p.id, p.nameLinked !== false ? { rpName, name: rpName } : { rpName })
  const setRow = (id, patch) => update((d) => ({ ...d, worksheet: { ...d.worksheet, rows: d.worksheet.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) } }))
  const addRow = (partyId) => update((d) => ({ ...d, worksheet: { ...d.worksheet, rows: [...d.worksheet.rows, { id: newRpId('r'), partyId, kind: 'txn', voucherType: '', side: '', nature: '', extracted: 0, adjustment: 0, basis: '', manual: true }] } }))
  const delRow = (r) => {
    if (!window.confirm(r.manual ? 'Delete this row?' : 'Delete this extracted row?\n\n"Refresh from summary" brings it back. To leave it out of the note only, enter a decrease equal to the amount instead.')) return
    update((d) => ({ ...d, worksheet: { ...d.worksheet, rows: d.worksheet.rows.filter((x) => x.id !== r.id) } }))
  }
  const missingBasis = (ws?.rows || []).filter((r) => (r.adjustment || r.manual) && inNote(r) && !String(r.basis || '').trim())
  const noRelation = (ws?.parties || []).filter((p) => !String(p.relation || '').trim() && (ws.rows || []).some((r) => r.partyId === p.id && inNote(r)))
  // Totals of the rows that go into the note (unticked rows are left out).
  const totals = useMemo(() => (ws?.rows || []).filter((r) => !r.hidden).reduce((t, r) => ({ extracted: t.extracted + (r.extracted || 0), adjustment: t.adjustment + (r.adjustment || 0), final: t.final + finalAmount(r) }), { extracted: 0, adjustment: 0, final: 0 }), [ws?.rows])
  const hiddenCount = (ws?.rows || []).filter((r) => r.hidden).length
  // Show / hide every row of one party (the party then drops out of table A too).
  const setPartyShown = (partyId, shown) => update((d) => ({ ...d, worksheet: { ...d.worksheet, rows: d.worksheet.rows.map((r) => (r.partyId === partyId ? { ...r, hidden: !shown } : r)) } }))
  const unmarkedParties = (ws?.parties || []).filter((p) => !rpSet.has(normName(p.ledger)))

  // What goes into the note, for the confirmation and the result.
  const noteRows = (ws?.rows || []).filter(inNote)
  const noteParties = (ws?.parties || []).filter((p) => noteRows.some((r) => r.partyId === p.id))
  const noteTotal = noteRows.reduce((t, r) => t + finalAmount(r), 0)
  const leftOut = (ws?.rows || []).length - noteRows.length
  const warnings = []
  if (noRelation.length) warnings.push(`${noRelation.length} part${noRelation.length === 1 ? 'y has' : 'ies have'} no relationship.`)
  if (missingBasis.length) warnings.push(`${missingBasis.length} changed or added row${missingBasis.length === 1 ? ' has' : 's have'} no basis recorded.`)

  const send = async () => {
    let target = null
    try { target = await getNoteTarget?.() } catch { /* shown as "added" below */ }
    setDialog({ kind: 'confirm', target })
  }
  const post = async () => {
    setPosting(true)
    try {
      const res = await onSendToNote(buildRelatedPartyNoteHtml(ws, { isCompany }))
      if (!res?.ok) { setDialog({ kind: 'failed', error: friendlyError(res?.error || 'General Notes could not be saved.') }); return }
      const at = new Date().toISOString()
      await update((d) => ({ ...d, sentAt: at }), { now: true, doneStatus: 'Sent to Notes' })
      setReportTarget(res)
      setDialog({ kind: 'done', target: res, at, parties: noteParties.length, rows: noteRows.length, total: noteTotal })
    } finally { setPosting(false) }
  }

  if (!data) return <div className="p-6 text-sm text-gray-500">Loading Related Parties...</div>

  return (
    <div
      className="fsg-rp-working relative flex flex-col h-full bg-white"
      onKeyDown={(e) => { if (e.key === 'Escape' && dialog && !posting) { e.stopPropagation(); setDialog(null) } }}
    >
        <h2 id="rp-title" className="sr-only">Related Parties</h2>
        <div className="flex items-end justify-between gap-3 px-5 pt-2 border-b border-gray-200">
        <div className="flex items-center gap-1" role="tablist">
          {STEPS.map((s) => (
            <button key={s.key} role="tab" aria-selected={step === s.key} onClick={() => goTo(s.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-t border-b-2 -mb-px ${step === s.key ? 'border-blue-600 text-blue-700 bg-blue-50' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
              {s.label}
            </button>
          ))}
        </div>
          <div className="flex items-center gap-3 pb-1.5">
            <p className="text-xs text-gray-500">{period.from ? `${fmtDate(period.from)} to ${fmtDate(period.to)} · ` : ''}{data.rpLedgers.length} ledger{data.rpLedgers.length === 1 ? '' : 's'} marked{data.sentAt ? ` · last posted to Notes ${fmtStamp(data.sentAt)}` : ''}</p>
            {status && <span className={`text-xs ${status.startsWith('Not saved') ? 'text-red-600 font-medium' : 'text-gray-400'}`}>{status.startsWith('Not saved') ? status : `✓ ${status}`}</span>}
          </div>
        </div>

        <div className="flex-1 min-h-0 flex flex-col px-5 py-3 gap-3 overflow-hidden">
          {notice && (
            <div className="fsg-rp-notice flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-3 py-1.5" role="status">
              <span aria-hidden="true">&#10003;</span><span className="flex-1">{notice}</span>
              <button onClick={() => setNotice('')} aria-label="Dismiss" className="text-emerald-700 hover:text-emerald-900">&times;</button>
            </div>
          )}
          {step === 'ledgers' && (
            <>
              <p className="text-xs text-gray-500">All ledgers of the current Trial Balance. Select ledgers and move them to Related Parties (or double-click a row). Figures are as extracted from the Trial Balance.</p>
              <div className="flex-1 min-h-0 flex gap-3">
                <div className="flex-1 min-w-0 flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-gray-700">All ledgers ({left.length})</span>
                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search ledger or group" aria-label="Search ledgers"
                      className="flex-1 px-2 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400" />
                    <button className={btnPrimary} disabled={!selLeft.size} onClick={() => moveToRp([...selLeft])}>Move to RP &rarr;</button>
                  </div>
                  <LedgerTable rows={left} selected={selLeft} onToggle={toggle(setSelLeft)} onToggleAll={toggleAll(setSelLeft, left)} onOpen={(r) => moveToRp([r.name])}
                    emptyText={ledgers.length ? 'No ledgers match.' : 'No ledgers in this Trial Balance.'} />
                </div>
                <div className="flex-[1.4] min-w-0 flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-gray-700">Related Parties ({right.length})</span>
                    <span className="flex-1" />
                    <button className={btn} disabled={!selRight.size} onClick={() => removeFromRp([...selRight])}>&larr; Remove from RP</button>
                    <button className={btn} disabled={!right.length} onClick={() => goTo('summary')}>Next: Summary &rarr;</button>
                  </div>
                  <LedgerTable full rows={right} selected={selRight} onToggle={toggle(setSelRight)} onToggleAll={toggleAll(setSelRight, right)} onOpen={(r) => removeFromRp([r.name])}
                    emptyText="No ledgers marked yet. Select ledgers on the left and choose Move to RP." />
                </div>
              </div>
            </>
          )}

          {step === 'summary' && (
            <>
              <div className="fsg-rp-tally flex flex-wrap items-end gap-3 rounded border border-gray-200 bg-gray-50 px-3 py-2">
                <label className="flex flex-col gap-0.5 text-xs text-gray-500">Tally host
                  <input value={tally.host} onChange={(e) => setTallyField('host', e.target.value)} aria-label="Tally host" className={`${inputCls} w-32`} />
                </label>
                <label className="flex flex-col gap-0.5 text-xs text-gray-500">Port
                  <input value={tally.port} onChange={(e) => setTallyField('port', e.target.value)} aria-label="Tally port" className={`${inputCls} w-20`} />
                </label>
                <label className="flex flex-col gap-0.5 text-xs text-gray-500">Company (optional)
                  <input value={tally.company} onChange={(e) => setTallyField('company', e.target.value)} aria-label="Tally company" placeholder="Active company" className={`${inputCls} w-48`} />
                </label>
                <div className="text-xs text-gray-600 flex-1 min-w-[16rem] self-center">
                  Vouchers of the {data.rpLedgers.length} related-party ledger{data.rpLedgers.length === 1 ? '' : 's'} only, for {period.from ? <strong>{fmtDate(period.from)} to {fmtDate(period.to)}</strong> : 'this financial year'} (the Trial Balance year).
                  {data.summary && <div className="mt-0.5 text-gray-500">Figures below were taken {fmtStamp(data.summary.capturedAt)} from {data.summary.source?.company || 'Tally'}{data.summary.source?.from ? ` (${fmtDate(data.summary.source.from)} to ${fmtDate(data.summary.source.to)})` : ''}.</div>}
                  {kept?.ledgers?.length > 0 && <div className="fsg-rp-kept mt-0.5 text-gray-500">Vouchers kept from Tally (last fetched {fmtStamp(kept.fetchedAt)}): {((n) => `${n.toLocaleString('en-IN')} voucher${n === 1 ? '' : 's'}`)(new Set(kept.lines.map((l) => l.voucherId)).size)} of {kept.ledgers.length} ledger{kept.ledgers.length === 1 ? '' : 's'}. They are not fetched again; a newly marked ledger is fetched by itself. Use Get from Tally again to refresh all.</div>}
                </div>
                <button className={btnPrimary} disabled={!!fetching || !data.rpLedgers.length} onClick={getAgain}
                  title="Fetch from Tally only the vouchers of the RP ledgers for this financial year and count vouchers and their value by voucher type for the RP ledgers">
                  {fetching ? 'Getting from Tally...' : data.summary ? '\u21bb Get from Tally again' : 'Get from Tally'}
                </button>
              </div>

              {fetching && (
                <div className="fsg-rp-fetching text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded px-3 py-1.5" role="status">{fetching}</div>
              )}
              {tallyError && !fetching && (
                <div className="fsg-rp-tally-error flex items-center gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded px-3 py-1.5" role="alert">
                  <span className="flex-1">{tallyError}</span>
                  <button className={btn} onClick={getAgain}>Try again</button>
                </div>
              )}
              {data.summary && notInSummary.length > 0 && (
                <div className="fsg-rp-unmatched text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded px-3 py-1.5">
                  No vouchers in this period for {notInSummary.length === 1 ? 'this ledger' : `these ${notInSummary.length} ledgers`}: {notInSummary.slice(0, 8).map((l) => l.name).join(', ')}{notInSummary.length > 8 ? ` and ${notInSummary.length - 8} more` : ''}. The worksheet shows their year-end balance from the Trial Balance.
                </div>
              )}

              <div className="flex-1 min-h-0 flex gap-3">
                <div className="flex-[2] min-w-0 overflow-auto border border-gray-200 rounded">
                  <table className="w-full border-collapse">
                    <thead><tr>
                      <th className={thCls}>Related party ledger</th><th className={thCls}>Voucher type</th>
                      <th className={`${thCls} ${num}`}>Count</th><th className={`${thCls} ${num}`}>Debit</th><th className={`${thCls} ${num}`}>Credit</th>
                    </tr></thead>
                    <tbody>
                      {summaryByLedger.map(([ledger, rs]) => (
                        <React.Fragment key={ledger}>
                          {rs.map((r, i) => (
                            <tr key={r.voucherType} className="hover:bg-gray-50">
                              <td className={`${tdCls} font-medium text-gray-800`}>{i === 0 ? ledger : ''}</td>
                              <td className={tdCls}>{r.voucherType}</td>
                              <td className={`${tdCls} ${num}`}>{r.count}</td>
                              <td className={`${tdCls} ${num}`}>{r.debit ? fmtAmt(r.debit) : '-'}</td>
                              <td className={`${tdCls} ${num}`}>{r.credit ? fmtAmt(r.credit) : '-'}</td>
                            </tr>
                          ))}
                          <tr className="bg-gray-50">
                            <td className={tdCls} /><td className={`${tdCls} font-semibold text-gray-600`}>Total</td>
                            <td className={`${tdCls} ${num} font-semibold`}>{rs.reduce((s, r) => s + r.count, 0)}</td>
                            <td className={`${tdCls} ${num} font-semibold`}>{fmtAmt(rs.reduce((s, r) => s + r.debit, 0))}</td>
                            <td className={`${tdCls} ${num} font-semibold`}>{fmtAmt(rs.reduce((s, r) => s + r.credit, 0))}</td>
                          </tr>
                        </React.Fragment>
                      ))}
                      {!summaryRows.length && <tr><td colSpan={5} className="px-3 py-8 text-center text-xs text-gray-400">{fetching ? 'Getting the related-party vouchers from Tally...' : data.summary ? 'No vouchers in this period for the related-party ledgers.' : 'Not fetched from Tally yet.'}</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="flex-1 min-w-0 overflow-auto border border-gray-200 rounded">
                  <table className="w-full border-collapse">
                    <thead><tr>
                      <th className={thCls}>All RP: voucher type</th><th className={`${thCls} ${num}`}>Count</th><th className={`${thCls} ${num}`}>Debit</th><th className={`${thCls} ${num}`}>Credit</th>
                    </tr></thead>
                    <tbody>
                      {vtTotals.map((t) => (
                        <tr key={t.voucherType}>
                          <td className={tdCls}>{t.voucherType}</td><td className={`${tdCls} ${num}`}>{t.count}</td>
                          <td className={`${tdCls} ${num}`}>{t.debit ? fmtAmt(t.debit) : '-'}</td><td className={`${tdCls} ${num}`}>{t.credit ? fmtAmt(t.credit) : '-'}</td>
                        </tr>
                      ))}
                      {!vtTotals.length && <tr><td colSpan={4} className="px-3 py-8 text-center text-xs text-gray-400">-</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="flex justify-end">
                <button className={btn} onClick={() => goTo('worksheet')}>Next: Worksheet &rarr;</button>
              </div>
            </>
          )}

          {step === 'reports' && (
            <>
              <style>{REPORT_CSS}</style>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-gray-500 flex-1 min-w-[16rem]">
                  The Related Party report as it is posted to <strong>Financial Statement Review &gt; A/c Policy</strong>, built from the worksheet (rows left out there are not shown).
                  {data.sentAt ? ` Last posted ${fmtStamp(data.sentAt)}.` : ' Not posted yet.'}
                  {data.sentAt && ws?.editedAt && ws.editedAt > data.sentAt ? ' The worksheet changed after that, so A/c Policy holds an older version.' : ''}
                </span>
                <button className={btn} onClick={() => goTo('worksheet')}>&larr; Edit in Worksheet</button>
                <button className={btnPrimary} disabled={!ws?.rows?.length} onClick={send} title="Write this report into the Related Party point of A/c Policy">Post to Notes &rarr;</button>
                {onOpenNotes && <button className={btn} onClick={onOpenNotes}>Open A/c Policy</button>}
              </div>
              {!ws ? (
                <div className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded px-3 py-1.5">Nothing to report yet. Mark ledgers in step 1 and build the worksheet in step 3.</div>
              ) : (
                <div className="flex-1 min-h-0 overflow-auto">
                  <div className="fsg-rp-report border border-gray-300 rounded-lg bg-white shadow-sm max-w-5xl">
                    <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-200 bg-gray-50 rounded-t-lg">
                      <span className="w-9 h-7 flex items-center justify-center text-xs font-bold border border-gray-300 rounded bg-gray-100 text-gray-700 shrink-0" title="Position of the point in A/c Policy">{reportTarget?.label || '-'}</span>
                      <span className="flex-1 px-2 py-1 text-xs font-semibold text-gray-800">{reportTarget?.header || 'Related Party Disclosure'}</span>
                      {reportTarget && !reportTarget.exists && <span className="text-[11px] text-gray-500">added at the end of A/c Policy when posted</span>}
                    </div>
                    <div className="px-4 py-3 overflow-x-auto">
                      <div className="prose prose-sm max-w-none">
                        <div className="ProseMirror" dangerouslySetInnerHTML={{ __html: buildRelatedPartyNoteHtml(ws, { isCompany }) }} />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {step === 'worksheet' && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-gray-500 flex-1 min-w-[16rem]">
                  Working copy of the summary, with each party's year-end balance from the Trial Balance. Set each party's relationship, describe the nature, and enter any increase or decrease with its basis. Extracted amounts stay as captured.
                </span>
                <button className={btn} disabled={!data.rpLedgers.length} onClick={build} title="Rebuild from the summary and Trial Balance; your names, relationships, natures, changes, bases, ticks and added rows are kept">↻ Refresh from summary</button>
                <button className={btnPrimary} disabled={!ws?.rows?.length} onClick={send} title="Write the final table into the Related Party point of General Notes">Post to Notes &rarr;</button>
                <button className={btn} disabled={!ws?.rows?.length} onClick={() => goTo('reports')} title="See the report as it is posted to A/c Policy">Next: Reports &rarr;</button>
              </div>
              {!data.summary && !fetching && <div className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded px-3 py-1.5">No voucher summary yet, so the worksheet holds only year-end balances. Use Get from Tally in step 2 to add the transactions.</div>}
              {unmarkedParties.length > 0 && <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">{unmarkedParties.length} part{unmarkedParties.length === 1 ? 'y is' : 'ies are'} no longer marked as RP: {unmarkedParties.map((p) => p.ledger).join(', ')}. Refresh to drop {unmarkedParties.length === 1 ? 'it' : 'them'}.</div>}

              {ws && (
                <div className="flex-1 min-h-0 overflow-auto flex flex-col gap-4">
                  <section>
                    <h3 className="text-xs font-bold text-gray-700 mb-1">A. Related parties and relationship</h3>
                    <table className="w-full border-collapse border border-gray-200">
                      <thead><tr><th className={`${thCls} w-14`} title="Untick to leave the party and all its rows out of the note">Show</th><th className={thCls}>Ledger (Trial Balance)</th><th className={thCls}>Related Party name</th><th className={thCls} title="Copies the Related Party name until you change it">Name to show in the note</th><th className={thCls}>Nature of relationship</th></tr></thead>
                      <tbody>
                        {ws.parties.map((p) => {
                          const prs = ws.rows.filter((r) => r.partyId === p.id)
                          const shownN = prs.filter((r) => !r.hidden).length
                          return (
                          <tr key={p.id} className={prs.length && !shownN ? 'opacity-50' : ''}>
                            <td className={tdCls}>
                              <input type="checkbox" aria-label={`Show ${p.ledger} in the note`} checked={shownN > 0}
                                ref={(el) => { if (el) el.indeterminate = shownN > 0 && shownN < prs.length }}
                                disabled={!prs.length} onChange={(e) => setPartyShown(p.id, e.target.checked)} />
                            </td>
                            <td className={`${tdCls} text-gray-500`}>{p.ledger}</td>
                            <td className={tdCls}><input value={p.rpName ?? p.name} onChange={(e) => setRpName(p, e.target.value)} aria-label={`Related Party name for ${p.ledger}`} className="w-full px-1.5 py-0.5 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400" /></td>
                            <td className={tdCls}>
                              <div className="flex items-center gap-1">
                                <input value={p.name} onChange={(e) => setParty(p.id, { name: e.target.value, nameLinked: e.target.value === (p.rpName ?? p.name) })} aria-label={`Name for ${p.ledger}`}
                                  title={p.nameLinked !== false ? 'Same as the Related Party name (follows it until you change it here)' : 'Changed for the note'}
                                  className={`w-full px-1.5 py-0.5 text-xs border rounded focus:outline-none focus:ring-1 focus:ring-blue-400 ${p.nameLinked !== false ? 'border-gray-300' : 'border-violet-300 text-violet-800'}`} />
                                {p.nameLinked === false && (
                                  <button onClick={() => setParty(p.id, { name: p.rpName ?? p.name, nameLinked: true })} title="Use the Related Party name again" aria-label={`Use the Related Party name for ${p.ledger}`}
                                    className="shrink-0 text-xs text-gray-400 hover:text-blue-700">&#8634;</button>
                                )}
                              </div>
                            </td>
                            <td className={tdCls}>
                              <input list="rp-relationships" value={p.relation} onChange={(e) => setParty(p.id, { relation: e.target.value })} aria-label={`Relationship of ${p.ledger}`} placeholder="Choose or type"
                                className={`w-full px-1.5 py-0.5 text-xs border rounded focus:outline-none focus:ring-1 focus:ring-blue-400 ${p.relation ? 'border-gray-300' : 'border-amber-400 bg-amber-50'}`} />
                            </td>
                          </tr>
                          )
                        })}
                      </tbody>
                    </table>
                    <datalist id="rp-relationships">{RELATIONSHIPS.map((r) => <option key={r} value={r} />)}</datalist>
                  </section>

                  <section>
                    <h3 className="text-xs font-bold text-gray-700 mb-1">B. Transactions and year-end balances</h3>
                    <table className="w-full border-collapse border border-gray-200">
                      <thead><tr>
                        <th className={`${thCls} w-14`} title="Untick to leave the row out of the note">Show</th><th className={thCls}>Related Party (name in note) and relationship</th><th className={thCls}>Source</th><th className={thCls}>Nature of transaction</th>
                        <th className={`${thCls} ${num}`}>Extracted</th><th className={`${thCls} ${num}`}>Increase / (Decrease)</th><th className={`${thCls} ${num}`}>Final amount</th>
                        <th className={thCls}>Basis for change</th><th className={`${thCls} w-16`} />
                      </tr></thead>
                      <tbody>
                        {ws.parties.map((p) => {
                          const rs = ws.rows.filter((r) => r.partyId === p.id)
                          return (
                            <React.Fragment key={p.id}>
                              {rs.map((r, i) => {
                                const needBasis = (r.adjustment || r.manual) && finalAmount(r) !== 0 && !String(r.basis || '').trim()
                                return (
                                  <tr key={r.id} className={r.hidden ? 'opacity-50 bg-gray-50' : finalAmount(r) === 0 ? 'text-gray-400' : ''}>
                                    <td className={tdCls}><input type="checkbox" aria-label="Show in the note" checked={!r.hidden} onChange={(e) => setRow(r.id, { hidden: !e.target.checked })} /></td>
                                    <td className={`${tdCls} align-top`}>{i === 0 && (
                                      <div className="fsg-rp-party leading-tight">
                                        <div className="font-medium text-gray-800">{p.rpName || p.name || p.ledger}</div>
                                        {p.name && p.name !== (p.rpName || p.name) && <div className="text-[11px] text-violet-700">In note: {p.name}</div>}
                                        <div className={`text-[11px] ${p.relation ? 'text-gray-500' : 'text-amber-700'}`}>{p.relation || 'Relationship not set'}</div>
                                      </div>
                                    )}</td>
                                    <td className={`${tdCls} text-gray-500 whitespace-nowrap`}>{r.manual ? 'Added' : r.kind === 'balance' ? `TB closing (${r.side})` : `${r.voucherType} (${r.side})`}</td>
                                    <td className={tdCls}><input value={r.nature} onChange={(e) => setRow(r.id, { nature: e.target.value })} aria-label="Nature of transaction" className="w-full min-w-[12rem] px-1.5 py-0.5 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400" /></td>
                                    <td className={`${tdCls} ${num}`}>{r.manual ? '-' : fmtAmt(r.extracted)}</td>
                                    <td className={`${tdCls} ${num}`}><AmountInput value={r.adjustment} onCommit={(v) => setRow(r.id, { adjustment: v })} ariaLabel="Increase or decrease" /></td>
                                    <td className={`${tdCls} ${num} font-semibold ${r.adjustment ? 'text-violet-700' : ''}`}>{fmtAmt(finalAmount(r))}</td>
                                    <td className={tdCls}><input value={r.basis} onChange={(e) => setRow(r.id, { basis: e.target.value })} aria-label="Basis for change" placeholder={r.adjustment || r.manual ? 'Required: why changed' : ''}
                                      className={`w-full min-w-[10rem] px-1.5 py-0.5 text-xs border rounded focus:outline-none focus:ring-1 focus:ring-blue-400 ${needBasis ? 'border-amber-400 bg-amber-50' : 'border-gray-300'}`} /></td>
                                    <td className={`${tdCls} text-right`}><button onClick={() => delRow(r)} className="text-red-400 hover:text-red-600 text-xs" aria-label="Delete row">&#10005;</button></td>
                                  </tr>
                                )
                              })}
                              <tr><td className="px-2 pb-2" colSpan={9}><button className="text-xs text-blue-700 hover:underline" onClick={() => addRow(p.id)}>+ Add row for {p.rpName || p.name || p.ledger}</button></td></tr>
                            </React.Fragment>
                          )
                        })}
                        <tr className="bg-gray-50">
                          <td className={`${tdCls} font-semibold`} colSpan={4}>Total shown in the note{hiddenCount ? ` (${hiddenCount} row${hiddenCount === 1 ? '' : 's'} hidden)` : ''}</td>
                          <td className={`${tdCls} ${num} font-semibold`}>{fmtAmt(totals.extracted)}</td>
                          <td className={`${tdCls} ${num} font-semibold`}>{fmtAmt(totals.adjustment)}</td>
                          <td className={`${tdCls} ${num} font-semibold`}>{fmtAmt(totals.final)}</td>
                          <td className={tdCls} colSpan={2} />
                        </tr>
                      </tbody>
                    </table>
                    <p className="mt-1 text-xs text-gray-400">Unticked rows and rows with a nil final amount are left out of the note; unticked rows stay unticked when you refresh. Changed amounts show in violet.</p>
                  </section>
                </div>
              )}
            </>
          )}
        </div>

        {dialog && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/30 rounded-xl" onClick={() => { if (!posting) setDialog(null) }}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="rp-dlg-title" className="fsg-rp-dialog w-full max-w-lg mx-4 bg-white rounded-lg shadow-2xl border border-gray-200 p-5" onClick={(e) => e.stopPropagation()}>
              {dialog.kind === 'confirm' && (
                <>
                  <h3 id="rp-dlg-title" className="text-sm font-bold text-gray-900">Post to Notes?</h3>
                  <p className="mt-2 text-xs text-gray-600">
                    {dialog.target?.exists
                      ? <>This replaces the content of point <strong>{dialog.target.label} &ldquo;{dialog.target.header}&rdquo;</strong> in A/c Policy. Its heading and position stay; anything typed in that point is replaced.</>
                      : <>There is no Related Party point yet, so a new point <strong>&ldquo;{dialog.target?.header || 'Related Party Disclosure'}&rdquo;</strong> is added at the end of A/c Policy.</>}
                  </p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    <dt className="text-gray-500">Related parties</dt><dd className="text-right font-semibold tabular-nums">{noteParties.length}</dd>
                    <dt className="text-gray-500">Rows</dt><dd className="text-right font-semibold tabular-nums">{noteRows.length}{leftOut ? ` (${leftOut} left out)` : ''}</dd>
                    <dt className="text-gray-500">Total of final amounts</dt><dd className="text-right font-semibold tabular-nums">&#8377; {fmtAmt(noteTotal)}</dd>
                  </dl>
                  {warnings.length > 0 && (
                    <ul className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2 list-disc list-inside">
                      {warnings.map((w) => <li key={w}>{w}</li>)}
                    </ul>
                  )}
                  <div className="mt-4 flex justify-end gap-2">
                    <button className={btn} disabled={posting} onClick={() => setDialog(null)}>Cancel</button>
                    <button className={btnPrimary} disabled={posting} onClick={post}>{posting ? 'Posting...' : warnings.length ? 'Post anyway' : 'Post to Notes'}</button>
                  </div>
                </>
              )}
              {dialog.kind === 'done' && (
                <>
                  <h3 id="rp-dlg-title" className="text-sm font-bold text-emerald-700">&#10003; Posted to Notes</h3>
                  <p className="mt-2 text-xs text-gray-700">
                    Point <strong>{dialog.target.label} &ldquo;{dialog.target.header}&rdquo;</strong> in A/c Policy now shows {dialog.parties} related part{dialog.parties === 1 ? 'y' : 'ies'} and {dialog.rows} row{dialog.rows === 1 ? '' : 's'}, total &#8377; {fmtAmt(dialog.total)}.
                  </p>
                  <p className="mt-1 text-xs text-gray-500">Saved {fmtStamp(dialog.at)}. This working is saved too; post again after any change.</p>
                  <div className="mt-4 flex justify-end gap-2">
                    <button className={btn} onClick={() => setDialog(null)}>Back to worksheet</button>
                    <button className={btnPrimary} onClick={() => { setDialog(null); onOpenNotes?.() }}>Open A/c Policy</button>
                  </div>
                </>
              )}
              {dialog.kind === 'failed' && (
                <>
                  <h3 id="rp-dlg-title" className="text-sm font-bold text-red-700">Not posted</h3>
                  <p className="mt-2 text-xs text-gray-700">{dialog.error}</p>
                  <p className="mt-1 text-xs text-gray-500">The note was not changed.</p>
                  <div className="mt-4 flex justify-end"><button className={btn} onClick={() => setDialog(null)}>Close</button></div>
                </>
              )}
            </div>
          </div>
        )}
    </div>
  )
}
