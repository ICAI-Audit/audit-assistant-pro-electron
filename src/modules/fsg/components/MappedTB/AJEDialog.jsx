import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useModalKeys } from '../../hooks/useModalKeys'
import { ajeApi as defaultApi, AJE_NOT_CONNECTED } from '../../ajeApi.js'
import { EvidenceLinksField } from '@/components/evidence/EvidenceLinksField'
import { earlierReferenceText, fsAdjustmentPlace } from '@/lib/reportEvidence'
import {
  AJE_REASONS, AJE_STATUS, newLine, totalsOf, balancingAmount, checkLines, postBlockers, defaultAjeDate, periodBounds, nextAjeNo,
  parseAmount, inr2, showDate, showStamp,
} from '../../utils/aje.js'

/**
 * Pass AJE: a Year-End Adjustment Entry (T-088 Phase 3, screen part).
 *
 *  - AJE No. is automatic and locked (AJE-001, AJE-002 ...); the number shown is the next one, the storage assigns the final one.
 *  - Date is editable, starts at the period end of the selected year and must fall inside the period.
 *  - Reason is required; narration is optional. Supporting files are Evidence Vault files linked to the saved entry (T-141).
 *  - Any number of debit and credit lines, each a searchable ledger and an amount. Post stays disabled until Total Dr = Total Cr
 *    to the paisa, there is at least one of each, and no line has an error. Warnings do not block.
 *  - Keys: Tab moves, Enter adds a line, "=" fills the amount that balances, Ctrl+Enter posts, Escape closes (after a confirmation
 *    when lines have been entered).
 * `mode` is 'new', 'edit' (a Draft) or 'view' (a Posted or Reversed entry: read only).
 */
function LedgerCombo({ id, value, options, onPick, disabled, invalid, onEnter, inputRef, guardRef, label }) {
  const [text, setText] = useState(value?.name || '')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  useEffect(() => { setText(value?.name || '') }, [value?.key, value?.name])
  const q = text.trim().toLowerCase()
  const filtered = useMemo(
    () => (q && q !== (value?.name || '').toLowerCase() ? options.filter(o => o.name.toLowerCase().includes(q) || (o.code || '').toLowerCase().includes(q)) : options).slice(0, 60),
    [q, options, value?.name])
  const close = () => { setOpen(false); if (guardRef) guardRef.current = null }
  const openList = () => { setOpen(true); setHi(0); if (guardRef) guardRef.current = close }
  const pick = (o) => { onPick(o); setText(o.name); close() }
  const listId = id + '-list'
  return (
    <div className="relative min-w-0">
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-activedescendant={open && filtered[hi] ? `${id}-o${hi}` : undefined}
        autoComplete="off"
        disabled={disabled}
        value={text}
        placeholder="Search a ledger…"
        onFocus={openList}
        onChange={e => { setText(e.target.value); if (!open) openList(); setHi(0) }}
        onBlur={() => { setTimeout(() => { close(); setText(value?.name || '') }, 120) }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(); else setHi(h => Math.min(h + 1, filtered.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)) }
          else if (e.key === 'Enter') {
            e.preventDefault()
            if (open && filtered[hi]) pick(filtered[hi]); else onEnter?.()
          } else if (e.key === 'Tab' && open && filtered[hi] && q && q !== (value?.name || '').toLowerCase()) pick(filtered[hi])
        }}
        className={`h-8 w-full rounded-lg border bg-white px-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-slate-50 ${invalid ? 'border-red-500' : 'border-slate-300'}`}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label="Ledgers"
          className="absolute left-0 right-0 top-full z-20 mt-0.5 max-h-48 overflow-y-auto rounded-lg border border-slate-300 bg-white py-1 shadow-lg">
          {filtered.length === 0 && <li className="px-2.5 py-1.5 text-xs text-slate-500">No ledger matches “{text}”.</li>}
          {filtered.map((o, i) => (
            <li key={o.key} id={`${id}-o${i}`} role="option" aria-selected={i === hi}
              onMouseDown={e => { e.preventDefault(); pick(o) }}
              onMouseEnter={() => setHi(i)}
              className={`cursor-pointer truncate px-2.5 py-1 text-xs ${i === hi ? 'bg-blue-50 text-blue-900' : 'text-slate-900'}`}>
              {o.name}{o.code ? <span className="ml-2 text-slate-500">{o.code}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const SIDE_TAG = { dr: 'bg-amber-100 text-amber-900', cr: 'bg-blue-100 text-blue-900' }

export default function AJEDialog({ tb, tbLabel = '', period, entries = [], ledgers = [], entry = null, mode = 'new', api = defaultApi, user = '', engagementId = null, onClose, onSaved }) {
  const readOnly = mode === 'view'
  // T-141: supporting files are Evidence Vault files linked to the saved entry, in the open assignment's Vault. A posted
  // entry still takes files (its figures do not change); a locked or final year does not. An entry saved before T-141
  // may name a file on someone's disk: shown as "Earlier reference", never opened.
  const evidencePlace = fsAdjustmentPlace(engagementId, entry?.id)
  const yearLocked = Boolean(period?.locked || period?.is_final)
  const earlierReference = earlierReferenceText(entry?.attachment)
  const connected = api.available()
  const startLines = () => (entry?.lines?.length
    ? entry.lines.map(l => ({ ...newLine(l.side), ledger_key: l.ledger_key, ledger_name: l.ledger_name, tb_row_id: l.tb_row_id ?? null, amount: l.amount != null ? String(l.amount) : '' }))
    : [newLine('dr'), newLine('cr')])
  const [date, setDate] = useState(entry?.date || defaultAjeDate(period))
  const [reason, setReason] = useState(entry?.reason || '')
  const [narration, setNarration] = useState(entry?.narration || '')
  const [lines, setLines] = useState(startLines)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const guardRef = useRef(null)
  const inputRefs = useRef({})
  const [focusId, setFocusId] = useState(null)

  // Supporting files are saved as soon as they are attached, so they never make the entry "changed".
  const snapshot = (d, r, n, ls) => JSON.stringify([d, r, n, ls.map(l => [l.side, l.ledger_key, l.amount])])
  const initial = useRef(snapshot(date, reason, narration, lines))
  const dirty = snapshot(date, reason, narration, lines) !== initial.current

  const byKey = useMemo(() => new Map(ledgers.map(o => [o.key, o])), [ledgers])
  const ledgerInfo = (key) => byKey.get(key) || null
  const check = useMemo(() => checkLines(lines, ledgerInfo), [lines, byKey])
  const totals = totalsOf(lines)
  const blockers = postBlockers({ lines, date, period, reason, ledgerInfo })
  const bounds = periodBounds(period)
  const number = entry?.no || nextAjeNo(entries)

  useEffect(() => {
    if (!focusId) return
    inputRefs.current[focusId]?.focus()
    setFocusId(null)
  }, [focusId, lines.length])

  const requestClose = () => {
    if (guardRef.current) { guardRef.current(); return }      // an open ledger list takes Escape first
    if (confirmDiscard) { setConfirmDiscard(false); return }
    if (!readOnly && dirty) { setConfirmDiscard(true); return }
    onClose?.()
  }
  const payload = () => ({
    id: entry?.id ?? null, tb_id: tb?.id, date, reason, narration: narration.trim(),
    lines: lines.map(l => ({ side: l.side, ledger_key: l.ledger_key, ledger_name: l.ledger_name, tb_row_id: l.tb_row_id, amount: parseAmount(l.amount) ?? 0 })),
  })
  const run = async (fn) => {
    setBusy(true); setError('')
    try { const saved = await fn(payload()); onSaved?.(saved); onClose?.() }
    catch (e) { setError(String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')) }
    finally { setBusy(false) }
  }
  const post = () => { if (readOnly || busy || !connected || blockers.length) return; run(api.post) }
  const saveDraft = () => { if (readOnly || busy || !connected || !dirty) return; run(api.saveDraft) }
  const containerRef = useModalKeys({ onClose: requestClose, onConfirm: post })
  // The dialog opens on the first thing still to fill in: the reason of a new entry, else its first ledger.
  useEffect(() => {
    if (readOnly) return undefined
    const t = setTimeout(() => { (document.getElementById(reason ? 'aje-l0' : 'aje-reason'))?.focus() }, 90)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const addLine = (side, afterIndex = null) => {
    const l = newLine(side)
    setLines(prev => {
      if (afterIndex === null) return [...prev, l]
      const copy = [...prev]; copy.splice(afterIndex + 1, 0, l); return copy
    })
    setFocusId(l.id)
  }
  const update = (id, patch) => setLines(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)))
  const remove = (id) => setLines(prev => prev.filter(l => l.id !== id))

  const balanced = totals.diffPaise === 0 && lines.length > 0
  const disabledPost = readOnly || busy || !connected || blockers.length > 0
  const title = readOnly ? `${number} · ${AJE_STATUS[entry?.status] || ''}` : mode === 'edit' ? `Edit draft ${number}` : 'Pass AJE · Year-End Adjustment Entry'

  return (
    <div className="modal-backdrop" onClick={requestClose}>
      <div ref={containerRef} className="modal-box relative !max-w-2xl !p-0 mx-4 flex max-h-[calc(100%-2rem)] flex-col overflow-visible"
        role="dialog" aria-modal="true" aria-labelledby="aje-title" data-testid="aje-dialog" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 id="aje-title" className="text-sm font-bold text-slate-900">{title}</h2>
            <div className="mt-0.5 text-xs text-slate-600">{tbLabel ? `Trial Balance ${tbLabel}` : ''}</div>
          </div>
          <button type="button" onClick={requestClose} aria-label="Close" className="fsr-keep text-lg leading-none text-slate-500 hover:text-slate-800">×</button>
        </div>

        {!connected && !readOnly && (
          <div role="status" className="mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900" data-testid="aje-not-connected">{AJE_NOT_CONNECTED}</div>
        )}

        <div className="grid grid-cols-[7.5rem_10.5rem_minmax(0,1fr)] gap-3 px-4 pt-3">
          <div>
            <label htmlFor="aje-no" className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">AJE No. · auto</label>
            <div className="relative mt-0.5">
              <input id="aje-no" value={number} readOnly aria-readonly="true" tabIndex={-1}
                className="h-8 w-full cursor-not-allowed rounded-lg border border-slate-300 bg-slate-100 pl-2 pr-6 text-xs text-slate-700" />
              <span aria-hidden="true" className="absolute right-2 top-1.5 text-xs">🔒</span>
            </div>
          </div>
          <div>
            <label htmlFor="aje-date" className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">Date · editable</label>
            <input id="aje-date" type="date" value={date} min={bounds?.start} max={bounds?.end} disabled={readOnly} onChange={e => setDate(e.target.value)}
              aria-describedby="aje-date-hint" aria-invalid={blockers.some(b => /Date must/.test(b)) || undefined}
              className="mt-0.5 h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-slate-50" />
            <div id="aje-date-hint" className="mt-0.5 text-[10px] leading-tight text-slate-600">
              {bounds ? `Starts at period end. Allowed ${showDate(bounds.start)} to ${showDate(bounds.end)}.` : 'The period of this year is not known.'}
            </div>
          </div>
          <div>
            <label htmlFor="aje-reason" className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">Reason · required</label>
            <select id="aje-reason" value={reason} disabled={readOnly} onChange={e => setReason(e.target.value)} aria-required="true"
              className="mt-0.5 h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-slate-50">
              <option value="">Choose…</option>
              {AJE_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        </div>
        <div className="px-4 pt-2">
          <label htmlFor="aje-narration" className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">Narration</label>
          <input id="aje-narration" type="text" value={narration} disabled={readOnly} onChange={e => setNarration(e.target.value)} placeholder="What this entry is for"
            className="mt-0.5 h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-slate-50" />
        </div>

        <div className="min-h-0 overflow-visible px-4 pt-2" role="group" aria-label="Entry lines">
          <div className="grid grid-cols-[2.75rem_minmax(0,1fr)_8.5rem_1.5rem] gap-2 border-b border-slate-200 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
            <span>Dr / Cr</span><span>Ledger</span><span className="text-right">Amount</span><span />
          </div>
          <div className="max-h-64 overflow-y-auto overflow-x-visible pb-1">
            {lines.map((l, i) => {
              const c = check.byLine[l.id] || { errors: [], warnings: [] }
              const option = l.ledger_key ? (byKey.get(l.ledger_key) || { key: l.ledger_key, name: l.ledger_name }) : null
              return (
                <div key={l.id} className="grid grid-cols-[2.75rem_minmax(0,1fr)_8.5rem_1.5rem] items-center gap-x-2 gap-y-0.5 py-1" data-line-side={l.side}>
                  <span className={`inline-flex justify-center rounded-md py-1 text-xs font-bold ${SIDE_TAG[l.side]}`}>{l.side === 'dr' ? 'Dr' : 'Cr'}</span>
                  <LedgerCombo
                    id={`aje-l${i}`} label={`${l.side === 'dr' ? 'Debit' : 'Credit'} ledger ${i + 1}`}
                    value={option} options={ledgers} disabled={readOnly} invalid={c.errors.some(t => /ledger/i.test(t))}
                    inputRef={el => { inputRefs.current[l.id] = el }} guardRef={guardRef}
                    onPick={o => update(l.id, { ledger_key: o.key, ledger_name: o.name, tb_row_id: o.tb_row_id ?? null })}
                    onEnter={() => addLine(l.side, i)}
                  />
                  <input
                    type="text" inputMode="decimal" aria-label={`${l.side === 'dr' ? 'Debit' : 'Credit'} amount ${i + 1}`}
                    value={l.amount} disabled={readOnly} placeholder="0.00"
                    aria-invalid={c.errors.some(t => /amount/i.test(t)) || undefined}
                    onChange={e => update(l.id, { amount: e.target.value })}
                    onBlur={() => { const n = parseAmount(l.amount); if (n !== null) update(l.id, { amount: n.toFixed(2) }) }}
                    onKeyDown={e => {
                      if (e.key === '=') { e.preventDefault(); const b = balancingAmount(lines, i); if (b !== null) update(l.id, { amount: b.toFixed(2) }) }
                      else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); addLine(l.side, i) }
                    }}
                    className={`h-8 w-full rounded-lg border bg-white px-2 text-right text-xs tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-slate-50 ${c.errors.some(t => /amount/i.test(t)) ? 'border-red-500' : 'border-slate-300'}`}
                  />
                  {!readOnly
                    ? <button type="button" onClick={() => remove(l.id)} aria-label={`Remove line ${i + 1}`} className="fsr-keep text-sm text-slate-500 hover:text-red-700">✕</button>
                    : <span />}
                  {(c.errors.length > 0 || c.warnings.length > 0) && (
                    <div className="col-span-2 col-start-2 flex flex-col gap-0.5" aria-live="polite">
                      {c.errors.map(t => <div key={t} className="rounded-md border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] leading-snug text-red-800">✕ {t}</div>)}
                      {c.warnings.map(t => <div key={t} className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] leading-snug text-amber-900">⚠ {t}</div>)}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {!readOnly && (
          <div className="flex items-center gap-2 px-4 py-2">
            <button type="button" onClick={() => addLine('dr')} className="fsr-keep inline-flex h-8 items-center rounded-lg border border-amber-300 bg-white px-3 text-xs font-medium text-amber-900 hover:bg-amber-50">+ Debit line</button>
            <button type="button" onClick={() => addLine('cr')} className="fsr-keep inline-flex h-8 items-center rounded-lg border border-blue-300 bg-white px-3 text-xs font-medium text-blue-900 hover:bg-blue-50">+ Credit line</button>
          </div>
        )}

        <div className="space-y-1.5 px-4 py-2" data-testid="aje-evidence">
          {evidencePlace ? (
            <EvidenceLinksField
              place={evidencePlace}
              engagementId={engagementId}
              readOnly={yearLocked}
              label="Supporting files"
              dialogTitle={`Attach supporting files to ${number}`}
              workpaperRef={number}
            />
          ) : (
            <div>
              <p className="text-sm font-medium text-foreground">Supporting files</p>
              <p className="text-xs text-muted-foreground">
                {engagementId ? 'Save the entry, then open it again to attach files.' : "Open this client's assignment to attach files."}
              </p>
            </div>
          )}
          {earlierReference && <p className="text-xs text-muted-foreground">{earlierReference}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold tabular-nums text-slate-900" aria-live="polite">
          <span>Total Dr {inr2(totals.dr)}</span>
          <span>Total Cr {inr2(totals.cr)}</span>
          <span className={`ml-auto rounded-full px-2.5 py-0.5 ${balanced ? 'bg-green-100 text-green-900' : 'bg-amber-100 text-amber-900'}`} data-testid="aje-difference">
            Difference {inr2(Math.abs(totals.diff))}{balanced ? ' · Balanced ✓' : ''}
          </span>
          {(check.errors > 0 || check.warnings > 0) && (
            <span className={`rounded-full px-2.5 py-0.5 ${check.errors ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-900'}`}>
              {check.errors} error{check.errors === 1 ? '' : 's'} · {check.warnings} warning{check.warnings === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {readOnly && entry && (
          <div className="border-t border-slate-200 px-4 py-2 text-xs text-slate-700">
            {entry.passed_by ? <>Passed by {entry.passed_by}{entry.passed_at ? ` · ${showStamp(entry.passed_at)}` : ''}. </> : null}
            {entry.reversed_by ? <>Reversed by {entry.reversed_by}{entry.reversed_at ? ` · ${showStamp(entry.reversed_at)}` : ''}. </> : null}
            {entry.reverses_id ? 'This entry reverses an earlier one. ' : ''}A posted entry is never edited or deleted; a reversal is a new entry.
          </div>
        )}

        {error && <div role="alert" className="mx-4 mb-1 mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs text-red-800">{error}</div>}

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-4 py-2.5">
          {!readOnly ? (
            <span className="text-[11px] leading-tight text-slate-600" data-testid="aje-keys">
              <kbd className="rounded border border-slate-300 px-1">Tab</kbd> next field · <kbd className="rounded border border-slate-300 px-1">Enter</kbd> add line · <kbd className="rounded border border-slate-300 px-1">=</kbd> fill balancing amount · <kbd className="rounded border border-slate-300 px-1">Ctrl</kbd>+<kbd className="rounded border border-slate-300 px-1">Enter</kbd> post
            </span>
          ) : <span />}
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={requestClose} className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50">{readOnly ? 'Close' : 'Cancel'}</button>
            {!readOnly && (
              <>
                <button type="button" onClick={saveDraft} disabled={busy || !connected || !dirty}
                  className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40">Save draft</button>
                <button type="button" onClick={post} disabled={disabledPost} aria-disabled={disabledPost}
                  title={blockers.length ? blockers.join('\n') : undefined} data-testid="aje-post"
                  className={`fsr-keep inline-flex h-8 items-center rounded-lg border px-3 text-xs font-semibold ${disabledPost ? 'cursor-not-allowed border-slate-200 bg-slate-200 text-slate-500' : 'border-blue-700 bg-blue-700 text-white hover:bg-blue-800'}`}>
                  {busy ? 'Posting…' : 'Post AJE'}
                </button>
              </>
            )}
          </div>
          {!readOnly && blockers.length > 0 && (
            <div className="basis-full text-[11px] text-slate-600" data-testid="aje-blockers">Post stays disabled: {blockers[0]}{blockers.length > 1 ? ` (+${blockers.length - 1} more)` : ''}</div>
          )}
        </div>

        {confirmDiscard && (
          <div role="alertdialog" aria-modal="true" aria-labelledby="aje-discard-title" data-testid="aje-discard"
            className="absolute inset-0 z-30 flex items-center justify-center rounded-xl bg-black/30">
            <div className="w-80 rounded-xl bg-white p-4 shadow-2xl">
              <h3 id="aje-discard-title" className="text-sm font-bold text-slate-900">Discard this entry?</h3>
              <p className="mt-1 text-xs text-slate-700">The lines you entered are not saved. {connected ? 'You can keep editing, or save them as a draft first.' : 'You can keep editing.'}</p>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" autoFocus onClick={() => setConfirmDiscard(false)} className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50">Keep editing</button>
                <button type="button" onClick={() => onClose?.()} className="fsr-keep inline-flex h-8 items-center rounded-lg border border-red-700 bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800">Discard</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
