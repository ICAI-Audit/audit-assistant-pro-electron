import React, { useState } from 'react'
import { useModalKeys } from '../../hooks/useModalKeys'
import { ajeApi as defaultApi, AJE_NOT_CONNECTED } from '../../ajeApi.js'
import { AJE_STATUS, canReverse, canEditDraft, entryAmount, inr2, showDate, showStamp, dateInPeriod, periodBounds } from '../../utils/aje.js'

/**
 * AJE register (opens from the Pass AJE menu): every entry of the Trial Balance with its audit trail.
 * A posted entry is never edited or deleted: Reverse posts a new, linked entry on the opposite sides, and both stay here.
 * A Draft can be edited or deleted. Draft entries have no effect on any figure.
 */
const STATUS_CLS = { draft: 'bg-amber-100 text-amber-900', posted: 'bg-green-100 text-green-900', reversed: 'bg-red-100 text-red-900' }

export default function AJERegister({ entries = [], period, api = defaultApi, onView, onEdit, onChanged, onClose }) {
  const connected = api.available()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reversing, setReversing] = useState(null)   // { entry, date }
  const [deleting, setDeleting] = useState(null)
  const containerRef = useModalKeys({ onClose: () => { if (reversing) setReversing(null); else if (deleting) setDeleting(null); else onClose?.() } })
  const bounds = periodBounds(period)
  const sorted = [...entries].sort((a, b) => String(a.no).localeCompare(String(b.no)))

  const run = async (fn) => {
    setBusy(true); setError('')
    try { await fn(); await onChanged?.() }
    catch (e) { setError(String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')) }
    finally { setBusy(false) }
  }
  const doReverse = () => run(async () => { await api.reverse(reversing.entry.id, { date: reversing.date }); setReversing(null) })
  const doDelete = () => run(async () => { await api.remove(deleting.id); setDeleting(null) })
  const linkBtn = 'fsr-keep text-blue-700 underline hover:text-blue-900 disabled:opacity-40 disabled:no-underline'

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={containerRef} className="modal-box !max-w-5xl !p-0 mx-4 flex max-h-[calc(100%-2rem)] flex-col overflow-hidden" role="dialog" aria-modal="true" aria-labelledby="aje-register-title"
        data-testid="aje-register" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 id="aje-register-title" className="text-sm font-bold text-slate-900">AJE register · audit trail</h2>
            <p className="text-xs text-slate-600">Rows are never edited or deleted once posted. A reversal is its own entry, linked to the one it cancels; both stay here.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="fsr-keep text-lg leading-none text-slate-500 hover:text-slate-800">×</button>
        </div>
        {!connected && <div role="status" className="mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">{AJE_NOT_CONNECTED}</div>}
        {error && <div role="alert" className="mx-4 mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs text-red-800">{error}</div>}

        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          <table className="w-full min-w-[56rem] border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 text-left text-slate-700">
                {['AJE No.', 'Date', 'Narration', 'Reason', 'Amount', 'Status', 'Passed by', 'Reversed by', 'Action'].map((h, i) => (
                  <th key={h} scope="col" className={`px-2 py-1.5 font-semibold ${h === 'Amount' ? 'text-right' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 && <tr><td colSpan={9} className="px-2 py-6 text-center text-slate-500">No adjustment entries yet. Use Pass AJE to add one.</td></tr>}
              {sorted.map(e => (
                <tr key={e.id} className="border-b border-slate-100" data-aje-no={e.no}>
                  <td className="px-2 py-1.5 font-medium text-slate-900">{e.no}</td>
                  <td className="px-2 py-1.5 tabular-nums">{e.status === 'draft' && !e.date ? '—' : showDate(e.date)}</td>
                  <td className="max-w-[16rem] truncate px-2 py-1.5" title={e.narration}>{e.narration || '—'}</td>
                  <td className="px-2 py-1.5">{e.reason || '—'}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{inr2(entryAmount(e))}</td>
                  <td className="px-2 py-1.5"><span className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${STATUS_CLS[e.status] || ''}`}>{AJE_STATUS[e.status] || e.status}</span></td>
                  <td className="px-2 py-1.5">{e.passed_by ? `${e.passed_by}${e.passed_at ? ' · ' + showStamp(e.passed_at) : ''}` : '—'}</td>
                  <td className="px-2 py-1.5">{e.reversed_by ? `${e.reversed_by}${e.reversed_at ? ' · ' + showStamp(e.reversed_at) : ''}` : '—'}</td>
                  <td className="whitespace-nowrap px-2 py-1.5">
                    <button type="button" className={linkBtn} onClick={() => onView?.(e)}>View</button>
                    {canReverse(e) && <> · <button type="button" className={linkBtn} disabled={busy || !connected} onClick={() => setReversing({ entry: e, date: e.date })}>Reverse</button></>}
                    {canEditDraft(e) && <> · <button type="button" className={linkBtn} disabled={busy} onClick={() => onEdit?.(e)}>Edit</button> · <button type="button" className={linkBtn} disabled={busy || !connected} onClick={() => setDeleting(e)}>Delete</button></>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {reversing && (
          <div role="alertdialog" aria-label={`Reverse ${reversing.entry.no}`} className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <span>Reverse <strong>{reversing.entry.no}</strong>? A new Posted entry on the opposite sides cancels it. Nothing is deleted.</span>
            <label className="flex items-center gap-1">Date
              <input type="date" value={reversing.date} min={bounds?.start} max={bounds?.end} onChange={e => setReversing(r => ({ ...r, date: e.target.value }))}
                className="h-7 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900" />
            </label>
            <span className="ml-auto flex gap-2">
              <button type="button" onClick={() => setReversing(null)} className="inline-flex h-7 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800">Cancel</button>
              <button type="button" onClick={doReverse} disabled={busy || !dateInPeriod(reversing.date, period)}
                className="fsr-keep inline-flex h-7 items-center rounded-lg border border-blue-700 bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-40">Reverse entry</button>
            </span>
          </div>
        )}
        {deleting && (
          <div role="alertdialog" aria-label={`Delete ${deleting.no}`} className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-red-50 px-4 py-2.5 text-xs text-red-900">
            <span>Delete the draft <strong>{deleting.no}</strong>? A draft has no effect on any figure; only drafts can be deleted.</span>
            <span className="ml-auto flex gap-2">
              <button type="button" onClick={() => setDeleting(null)} className="inline-flex h-7 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800">Cancel</button>
              <button type="button" onClick={doDelete} disabled={busy} className="fsr-keep inline-flex h-7 items-center rounded-lg border border-red-700 bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-40">Delete draft</button>
            </span>
          </div>
        )}
        <div className="flex justify-end border-t border-slate-200 px-4 py-2.5">
          <button type="button" onClick={onClose} className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50">Close</button>
        </div>
      </div>
    </div>
  )
}
