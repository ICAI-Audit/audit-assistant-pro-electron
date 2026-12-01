import React, { useEffect, useState } from 'react'
import { fsgApi, openEngagementContext } from '../../api.js'
import { defaultGeneralNote } from '../GeneralNotes'
import { pointLabel } from '../../utils/pointLabel'
import { findRelatedPartyPoint, friendlyError, isCompanyEntity } from '../../utils/relatedParties'
import RelatedPartiesWorking from './RelatedPartiesWorking'

// VERA Tools > Related Parties. Finds the engagement's Auditee, financial year
// and Trial Balance (as Financial Statement Review does, fsg:context:open),
// shows the working, and posts its final table into the Related Party point of
// that year's A/c Policy (General Notes), which is created from the standard
// template when it has never been opened.

const tbLabel = (tb) => [tb.branch_name || 'Main', tb.tb_version ? `v${tb.tb_version}` : '', tb.filename || ''].filter(Boolean).join(' · ')

export default function RelatedPartiesTool({ engagementId, onOpenNotes }) {
  const [state, setState] = useState({ status: 'loading' })
  const [tbId, setTbId] = useState(null)

  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    ;(async () => {
      try {
        const context = await openEngagementContext(engagementId)
        const tbs = (await fsgApi.getTBsForEntityPeriod(context.entityPeriodId)) || []
        if (!live) return
        setState({ status: 'ready', context, tbs })
        setTbId(tbs[0]?.id ?? null)
      } catch (err) {
        if (live) setState({ status: 'error', message: friendlyError(err) })
      }
    })()
    return () => { live = false }
  }, [engagementId])

  if (state.status === 'loading') return <div className="p-6 text-sm text-gray-500">Opening Related Parties...</div>
  if (state.status === 'error') {
    return <div className="m-4 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{state.message}</div>
  }

  const { context, tbs } = state
  const entity = context.entity
  const entityPeriodId = context.entityPeriodId
  const activeTB = tbs.find((t) => t.id === tbId) || null

  if (!tbs.length) {
    return (
      <div className="m-4 rounded border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
        There is no Trial Balance for this financial year yet. Upload it in <strong>Financial Statement Review &gt; Trial Balance</strong>, then come back to this tab.
      </div>
    )
  }

  const loadNote = async () => {
    const saved = await fsgApi.getGeneralNotes(entity.id, entityPeriodId)
    return saved?.points?.length ? saved : defaultGeneralNote(entity)
  }
  const targetIn = (note) => {
    const idx = findRelatedPartyPoint(note.points)
    if (idx >= 0) return { exists: true, label: pointLabel(idx), header: note.points[idx].header }
    return { exists: false, label: pointLabel(note.points.length), header: isCompanyEntity(entity) ? 'Related Party Disclosure' : 'Related Party Transaction' }
  }
  const getNoteTarget = async () => targetIn(await loadNote())
  // Replaces the body of the Related Party point (its heading and position
  // stay), or adds the point at the end; saved at once so the screen can say
  // whether it worked. A locked or final year is refused by the main process.
  const onSendToNote = async (html) => {
    try {
      const note = await loadNote()
      const target = targetIn(note)
      const idx = findRelatedPartyPoint(note.points)
      const id = `pt_${Date.now()}_rp`
      const next = idx === -1
        ? { ...note, points: [...note.points, { id, header: target.header, contentHtml: html }] }
        : { ...note, points: note.points.map((pt, i) => (i === idx ? { ...pt, contentHtml: html } : pt)) }
      await fsgApi.saveGeneralNotes(entity.id, entityPeriodId, next)
      return { ok: true, ...target }
    } catch (err) {
      console.error('Failed to post Related Parties to A/c Policy:', err)
      return { ok: false, error: friendlyError(err) }
    }
  }

  return (
    <div className="flex h-full flex-col">
      {tbs.length > 1 && (
        <div className="flex items-center gap-2 border-b border-gray-200 bg-gray-50 px-5 py-2 text-xs text-gray-600">
          <label htmlFor="rp-tb">Trial Balance</label>
          <select id="rp-tb" value={tbId ?? ''} onChange={(e) => setTbId(Number(e.target.value))}
            className="rounded border border-gray-300 bg-white px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-400">
            {tbs.map((tb) => <option key={tb.id} value={tb.id}>{tbLabel(tb)}</option>)}
          </select>
          <span className="text-gray-400">The ledgers and year-end balances come from this Trial Balance.</span>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <RelatedPartiesWorking
          key={`${entityPeriodId}|${tbId}`}
          entity={entity}
          activeTB={activeTB}
          financialPeriod={context.financialPeriod}
          isCompany={isCompanyEntity(entity)}
          getNoteTarget={getNoteTarget}
          onSendToNote={onSendToNote}
          onOpenNotes={onOpenNotes}
        />
      </div>
    </div>
  )
}
