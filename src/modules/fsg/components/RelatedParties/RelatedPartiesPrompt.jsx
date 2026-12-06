import React, { useEffect, useState } from 'react'
import { fsgApi } from '../../api.js'
import { formatDisplayDate } from '../../../../utils/displayDate.js'
import { useModalKeys } from '../../hooks/useModalKeys'
import {
  preparedTable, shouldPromptCopy, withRelatedPartyTable, isCompanyEntity, friendlyError, fmtAmt,
} from '../../utils/relatedParties'

// Shown when Financial Statement Review opens and VERA Tools > Related Parties
// holds a prepared table that A/c Policy does not have yet (changed since it
// was last posted or copied). The CA chooses:
//   Yes          copy it into the Related Party point of A/c Policy now
//   No           not this version: asked again only after the table changes
//   Maybe later  not now: asked again the next time VERA is started
// Nothing is copied without Yes.

// "Maybe later" answers for this VERA session (entityPeriodId|editedAt).
const SNOOZED = new Set()

const fmtWhen = (iso) => formatDisplayDate(iso, { time: true })
const btn = 'px-3 py-1.5 border border-gray-300 text-gray-700 rounded bg-white hover:bg-gray-50 text-xs font-medium disabled:opacity-40'
const primary = 'fsr-primary px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 text-xs font-medium disabled:opacity-40'

function PromptDialog({ state, busy, onYes, onNo, onLater, onClose, onOpenPolicy }) {
  // Escape is "Maybe later" while asking, and closes the result.
  const ref = useModalKeys({ onClose: state.stage === 'ask' ? onLater : onClose })
  const { stage, table, target, error } = state
  return (
    <div className="modal-backdrop">
      <div ref={ref} className="modal-box max-w-lg fsg-rp-prompt" role="alertdialog" aria-modal="true" aria-labelledby="rp-prompt-title">
        {stage === 'ask' && (
          <>
            <h3 id="rp-prompt-title" className="text-sm font-bold text-gray-900">Copy the Related Party clause from VERA Tools?</h3>
            <p className="mt-2 text-xs text-gray-600">
              A Related Parties table was prepared in <strong>VERA Tools &gt; Related Parties</strong> on {fmtWhen(table.editedAt)} and is not yet in A/c Policy.
              Yes copies it into the Related Party point of A/c Policy.
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <dt className="text-gray-500">Related parties</dt><dd className="text-right font-semibold tabular-nums">{table.parties}</dd>
              <dt className="text-gray-500">Rows</dt><dd className="text-right font-semibold tabular-nums">{table.rows}</dd>
              <dt className="text-gray-500">Total of final amounts</dt><dd className="text-right font-semibold tabular-nums">&#8377; {fmtAmt(table.total)}</dd>
            </dl>
            <p className="mt-3 text-xs text-gray-500">No: not asked again until the table changes. Maybe later: asked again the next time VERA is started. It can also be copied any time with A/c Policy &gt; Copy from VERA Tools.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button className={btn} disabled={busy} onClick={onLater}>Maybe later</button>
              <button className={btn} disabled={busy} onClick={onNo}>No</button>
              <button className={primary} disabled={busy} onClick={onYes}>{busy ? 'Copying...' : 'Yes, copy'}</button>
            </div>
          </>
        )}
        {stage === 'done' && (
          <>
            <h3 id="rp-prompt-title" className="text-sm font-bold text-emerald-700">&#10003; Copied into A/c Policy</h3>
            <p className="mt-2 text-xs text-gray-700">Point <strong>{target.label} &ldquo;{target.header}&rdquo;</strong> now shows {table.parties} related part{table.parties === 1 ? 'y' : 'ies'} and {table.rows} row{table.rows === 1 ? '' : 's'}, total &#8377; {fmtAmt(table.total)}.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button className={btn} onClick={onClose}>Close</button>
              <button className={primary} onClick={onOpenPolicy}>Open A/c Policy</button>
            </div>
          </>
        )}
        {stage === 'failed' && (
          <>
            <h3 id="rp-prompt-title" className="text-sm font-bold text-red-700">Not copied</h3>
            <p className="mt-2 text-xs text-gray-700">{error}</p>
            <div className="mt-4 flex justify-end"><button className={btn} onClick={onClose}>Close</button></div>
          </>
        )}
      </div>
    </div>
  )
}

export default function RelatedPartiesPrompt({ entity, entityPeriodId, onCopied, onOpenPolicy }) {
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState(false)
  const isCompany = isCompanyEntity(entity)

  useEffect(() => {
    if (!entity?.id || !entityPeriodId) return undefined
    let live = true
    setState(null)
    fsgApi.getRelatedParties(entity.id, entityPeriodId).then((rp) => {
      if (!live || !shouldPromptCopy(rp, { entityPeriodId, snoozed: SNOOZED })) return
      setState({ stage: 'ask', rp, table: preparedTable(rp, { isCompany }) })
    }).catch(() => { /* no working: nothing to offer */ })
    return () => { live = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity?.id, entityPeriodId])

  if (!state) return null

  const yes = async () => {
    setBusy(true)
    try {
      const saved = await fsgApi.getGeneralNotes(entity.id, entityPeriodId)
      // A/c Policy never opened for this year: start from its standard template
      // (loaded only now, so General Notes stays a lazily loaded screen).
      const base = Array.isArray(saved?.points) ? saved : (await import('../GeneralNotes')).defaultGeneralNote(entity)
      const { note, target } = withRelatedPartyTable(base, state.table.html, { isCompany })
      await fsgApi.saveGeneralNotes(entity.id, entityPeriodId, note)
      try { await fsgApi.saveRelatedParties(entity.id, entityPeriodId, { ...state.rp, sentAt: new Date().toISOString() }) } catch { /* copied; only the reminder may repeat */ }
      onCopied?.()
      setState({ ...state, stage: 'done', target })
    } catch (err) {
      SNOOZED.add(`${entityPeriodId}|${state.table.editedAt}`)
      setState({ stage: 'failed', error: friendlyError(err) })
    } finally {
      setBusy(false)
    }
  }
  const no = async () => {
    setBusy(true)
    try { await fsgApi.saveRelatedParties(entity.id, entityPeriodId, { ...state.rp, promptDeclinedAt: state.table.editedAt }) } catch { SNOOZED.add(`${entityPeriodId}|${state.table.editedAt}`) }
    setBusy(false)
    setState(null)
  }
  const later = () => {
    SNOOZED.add(`${entityPeriodId}|${state.table.editedAt}`)
    setState(null)
  }

  return (
    <PromptDialog
      state={state}
      busy={busy}
      onYes={yes}
      onNo={no}
      onLater={later}
      onClose={() => setState(null)}
      onOpenPolicy={() => { setState(null); onOpenPolicy?.() }}
    />
  )
}
