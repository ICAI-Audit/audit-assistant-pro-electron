import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { fsgApi } from '../../api.js'
import { formatDisplayDate, formatDisplayDateRange } from '../../../../utils/displayDate.js'
import { useModalKeys } from '../../hooks/useModalKeys'
import { getLedgerAnalysisDataset } from '../../../ledger-analysis/sharedDataset'
import {
  RELATIONSHIPS, normName, tbLedgers, fmtDrCr, fmtAmt, summariseByVoucherType, totalsByVoucherType,
  buildWorksheet, finalAmount, inNote, buildRelatedPartyNoteHtml, newRpId,
} from '../../utils/relatedParties'

// General Notes > Related Parties.
//   1. Ledgers    every Trial Balance ledger; move ledgers to Related Parties.
//   2. Summary    count and value by voucher type for the RP ledgers, from the
//                 day book loaded in VERA Tools > Ledger Analysis (read-only).
//   3. Worksheet  editable: name and relationship of each party, nature of
//                 each transaction, increase / decrease with its basis. "Send
//                 to Notes" writes the final table into the Related Party point.
// Everything is saved per financial year (relatedParties:get / save).

const EMPTY = { rpLedgers: [], summary: null, worksheet: null, sentAt: null }
const STEPS = [
  { key: 'ledgers', label: '1. Ledgers' },
  { key: 'summary', label: '2. Summary by voucher type' },
  { key: 'worksheet', label: '3. Worksheet' },
]

const btn = 'px-2.5 py-1 border border-gray-300 text-gray-700 rounded bg-white hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 transition text-xs font-medium disabled:opacity-40 disabled:hover:bg-white'
const btnPrimary = 'fsr-primary px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 transition text-xs font-medium disabled:opacity-40'
const thCls = 'px-2 py-1.5 text-left text-xs font-semibold text-gray-600 bg-gray-50 border-b border-gray-200 sticky top-0 z-10'
const tdCls = 'px-2 py-1 text-xs border-b border-gray-100 align-middle'
const num = 'text-right tabular-nums whitespace-nowrap'
const fmtDate = formatDisplayDate
const fmtStamp = (iso) => formatDisplayDate(iso, { time: true })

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

export default function RelatedPartiesModal({ entity, activeTB, isCompany, onClose, onSendToNote }) {
  const entityPeriodId = activeTB?.entity_period_id
  const [data, setData] = useState(null)
  const [ledgers, setLedgers] = useState([])
  const [step, setStep] = useState('ledgers')
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [selLeft, setSelLeft] = useState(() => new Set())
  const [selRight, setSelRight] = useState(() => new Set())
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
      .catch((err) => { console.error('Failed to save Related Parties:', err); setStatus(`Not saved: ${err?.message || 'error'}`); return false })
  }, [entity?.id, entityPeriodId])

  // State changes are computed from the latest data held in a ref (not inside
  // a setState updater), so the value to save is known at once.
  const update = useCallback((fn, { now = false, doneStatus } = {}) => {
    const next = fn(dataRef.current || EMPTY)
    dataRef.current = next
    setData(next)
    pending.current = next
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (now) return flush(doneStatus)
    saveTimer.current = setTimeout(() => flush(), 500)
    return Promise.resolve(true)
  }, [flush])

  const close = useCallback(() => { flush(); onClose() }, [flush, onClose])
  const boxRef = useModalKeys({ onClose: close })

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

  useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current) }, [])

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
    update((d) => ({ ...d, rpLedgers: d.rpLedgers.filter((l) => !drop.has(normName(l.name))) }))
    setSelRight(new Set())
  }
  const toggle = (setter) => (name) => setter((s) => { const n = new Set(s); n.has(name) ? n.delete(name) : n.add(name); return n })
  const toggleAll = (setter, rows) => (on) => setter(on ? new Set(rows.map((r) => r.name)) : new Set())

  // ── Stage 2 ──
  const la = getLedgerAnalysisDataset()
  const laDs = la.dataset
  const pullSummary = () => {
    if (!laDs || !laDs.lines?.length) return
    const { rows } = summariseByVoucherType(laDs.lines, data.rpLedgers)
    update((d) => ({ ...d, summary: { capturedAt: new Date().toISOString(), source: { company: laDs.company || '', from: laDs.from || '', to: laDs.to || '' }, rows } }))
  }
  const summaryRows = data?.summary?.rows || []
  const summarised = new Set(summaryRows.map((r) => normName(r.ledger)))
  const notInSummary = (data?.rpLedgers || []).filter((l) => !summarised.has(normName(l.name)))
  const vtTotals = useMemo(() => totalsByVoucherType(summaryRows), [summaryRows])
  const summaryByLedger = useMemo(() => {
    const m = new Map()
    for (const r of summaryRows) { if (!m.has(r.ledger)) m.set(r.ledger, []); m.get(r.ledger).push(r) }
    return [...m.entries()]
  }, [summaryRows])
  const fyMismatch = laDs && activeTB?.period && laDs.to && !String(activeTB.period).includes(laDs.to.slice(0, 4))

  // ── Stage 3 ──
  const ws = data?.worksheet
  const build = () => {
    if (ws && !window.confirm('Refresh the worksheet from the current summary and Trial Balance?\n\nExtracted amounts are updated. Your party names, relationships, natures, increases / decreases, bases and added rows are kept.')) return
    update((d) => ({ ...d, worksheet: buildWorksheet({ rpLedgers: d.rpLedgers, summaryRows: d.summary?.rows || [], ledgers, previous: d.worksheet }) }))
  }
  const setParty = (id, patch) => update((d) => ({ ...d, worksheet: { ...d.worksheet, parties: d.worksheet.parties.map((p) => (p.id === id ? { ...p, ...patch } : p)) } }))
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

  const send = async () => {
    const warn = []
    if (noRelation.length) warn.push(`${noRelation.length} part${noRelation.length === 1 ? 'y has' : 'ies have'} no relationship.`)
    if (missingBasis.length) warn.push(`${missingBasis.length} changed or added row${missingBasis.length === 1 ? ' has' : 's have'} no basis recorded.`)
    if (warn.length && !window.confirm(`${warn.join('\n')}\n\nSend to Notes anyway?`)) return
    const html = buildRelatedPartyNoteHtml(ws, { isCompany })
    const sent = onSendToNote(html)
    if (!sent) return
    await update((d) => ({ ...d, sentAt: new Date().toISOString() }), { now: true, doneStatus: 'Sent to Notes' })
  }

  if (!data) {
    return (
      <div className="modal-backdrop">
        <div className="modal-box max-w-md" ref={boxRef}><p className="text-sm text-gray-500">Loading Related Parties...</p></div>
      </div>
    )
  }

  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        ref={boxRef} role="dialog" aria-modal="true" aria-labelledby="rp-title"
        className="modal-box fsg-rp-modal flex flex-col"
        style={{ maxWidth: 'calc(100% - 2rem)', width: 'calc(100% - 2rem)', height: 'calc(var(--fsr-viewport-h) - 4rem)', padding: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-gray-200">
          <div>
            <h2 id="rp-title" className="text-base font-bold text-gray-900">Related Parties</h2>
            <p className="text-xs text-gray-500">{entity?.name}{activeTB?.period ? ` · ${formatDisplayDateRange(activeTB.period)}` : ''} · {data.rpLedgers.length} ledger{data.rpLedgers.length === 1 ? '' : 's'} marked{data.sentAt ? ` · last sent to Notes ${fmtStamp(data.sentAt)}` : ''}</p>
          </div>
          <div className="flex items-center gap-3">
            {status && <span className={`text-xs ${status.startsWith('Not saved') ? 'text-red-600 font-medium' : 'text-gray-400'}`}>{status.startsWith('Not saved') ? status : `✓ ${status}`}</span>}
            <button onClick={close} aria-label="Close" className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
          </div>
        </div>

        <div className="flex items-center gap-1 px-5 pt-2 border-b border-gray-200" role="tablist">
          {STEPS.map((s) => (
            <button key={s.key} role="tab" aria-selected={step === s.key} onClick={() => setStep(s.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-t border-b-2 -mb-px ${step === s.key ? 'border-blue-600 text-blue-700 bg-blue-50' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 flex flex-col px-5 py-3 gap-3 overflow-hidden">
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
                    <button className={btn} disabled={!right.length} onClick={() => setStep('summary')}>Next: Summary &rarr;</button>
                  </div>
                  <LedgerTable full rows={right} selected={selRight} onToggle={toggle(setSelRight)} onToggleAll={toggleAll(setSelRight, right)} onOpen={(r) => removeFromRp([r.name])}
                    emptyText="No ledgers marked yet. Select ledgers on the left and choose Move to RP." />
                </div>
              </div>
            </>
          )}

          {step === 'summary' && (
            <>
              <div className="flex flex-wrap items-center gap-3 rounded border border-gray-200 bg-gray-50 px-3 py-2">
                <div className="text-xs text-gray-600 flex-1 min-w-[16rem]">
                  {laDs
                    ? <>Ledger Analysis has <strong>{laDs.company || 'a company'}</strong> loaded, {fmtDate(laDs.from)} to {fmtDate(laDs.to)}, {laDs.lines?.length || 0} day-book lines.{fyMismatch && <span className="text-amber-700"> Its period may not match this Trial Balance ({formatDisplayDateRange(activeTB.period)}).</span>}</>
                    : <>Nothing is loaded in Ledger Analysis. Open <strong>VERA Tools &gt; Ledger Analysis</strong>, load this year's day book (Tally or file), then come back and pull.</>}
                  {data.summary && <div className="mt-0.5 text-gray-500">Figures below were captured {fmtStamp(data.summary.capturedAt)} from {data.summary.source?.company || 'Ledger Analysis'} ({fmtDate(data.summary.source?.from)} to {fmtDate(data.summary.source?.to)}).</div>}
                </div>
                <button className={btnPrimary} disabled={!laDs?.lines?.length || !data.rpLedgers.length} onClick={pullSummary}
                  title="Count vouchers and add their value by voucher type for the RP ledgers, from the day book in Ledger Analysis">
                  {data.summary ? '↻ Pull again from Ledger Analysis' : 'Pull from Ledger Analysis'}
                </button>
              </div>

              {data.summary && notInSummary.length > 0 && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
                  No vouchers found for {notInSummary.length} RP ledger{notInSummary.length === 1 ? '' : 's'}: {notInSummary.slice(0, 6).map((l) => l.name).join(', ')}{notInSummary.length > 6 ? ` and ${notInSummary.length - 6} more` : ''}. Either no transactions in the period, the ledger was marked after the last pull, or its name differs in Ledger Analysis.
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
                      {!summaryRows.length && <tr><td colSpan={5} className="px-3 py-8 text-center text-xs text-gray-400">{data.summary ? 'No vouchers found for the RP ledgers.' : 'Not pulled yet.'}</td></tr>}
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
                <button className={btn} onClick={() => setStep('worksheet')}>Next: Worksheet &rarr;</button>
              </div>
            </>
          )}

          {step === 'worksheet' && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-gray-500 flex-1 min-w-[16rem]">
                  Working copy of the summary, with each party's year-end balance from the Trial Balance. Set each party's relationship, describe the nature, and enter any increase or decrease with its basis. Extracted amounts stay as captured.
                </span>
                <button className={btn} disabled={!data.rpLedgers.length} onClick={build}>{ws ? '↻ Refresh from summary (keeps your edits)' : 'Build worksheet from summary'}</button>
                <button className={btnPrimary} disabled={!ws?.rows?.length} onClick={send} title="Write the final table into the Related Party point of General Notes">Send to Notes &rarr;</button>
              </div>
              {!data.summary && !ws && <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">No voucher summary yet: the worksheet will hold only year-end balances. Pull the summary in step 2 first to include transactions.</div>}
              {unmarkedParties.length > 0 && <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">{unmarkedParties.length} part{unmarkedParties.length === 1 ? 'y is' : 'ies are'} no longer marked as RP: {unmarkedParties.map((p) => p.ledger).join(', ')}. Refresh to drop {unmarkedParties.length === 1 ? 'it' : 'them'}.</div>}

              {ws && (
                <div className="flex-1 min-h-0 overflow-auto flex flex-col gap-4">
                  <section>
                    <h3 className="text-xs font-bold text-gray-700 mb-1">A. Related parties and relationship</h3>
                    <table className="w-full border-collapse border border-gray-200">
                      <thead><tr><th className={`${thCls} w-14`} title="Untick to leave the party and all its rows out of the note">Show</th><th className={thCls}>Ledger (Trial Balance)</th><th className={thCls}>Name to show in the note</th><th className={thCls}>Nature of relationship</th></tr></thead>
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
                            <td className={tdCls}><input value={p.name} onChange={(e) => setParty(p.id, { name: e.target.value })} aria-label={`Name for ${p.ledger}`} className="w-full px-1.5 py-0.5 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-400" /></td>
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
                        <th className={`${thCls} w-14`} title="Untick to leave the row out of the note">Show</th><th className={thCls}>Party</th><th className={thCls}>Source</th><th className={thCls}>Nature of transaction</th>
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
                                    <td className={`${tdCls} font-medium text-gray-800`}>{i === 0 ? (p.name || p.ledger) : ''}</td>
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
                              <tr><td className="px-2 pb-2" colSpan={9}><button className="text-xs text-blue-700 hover:underline" onClick={() => addRow(p.id)}>+ Add row for {p.name || p.ledger}</button></td></tr>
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
      </div>
    </div>
  )
}
