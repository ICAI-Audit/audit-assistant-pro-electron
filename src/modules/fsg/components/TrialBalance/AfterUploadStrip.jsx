import React from 'react'

/**
 * "After upload": one strip in place of the three popups that used to follow an upload (the earlier version's workings, the Stock
 * question and the balance notice). It lists what happened and what is still open, and none of it blocks the screen.
 *
 * `strip`: { ledgers, mapped, skipped, balance: { opening, closing } | null, stock: 'todo' | 'skipped',
 *            carry: null | { state: 'todo' | 'skipped' | 'done', from?, note? } }
 */
const fmt = (n) => Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const link = 'fsr-keep font-medium text-blue-700 underline hover:text-blue-900'

export default function AfterUploadStrip({ strip, onOpenStock, onSkipStock, onCarry, onSkipCarry, onReview, onDismiss }) {
  if (!strip) return null
  const { ledgers, mapped, skipped, balance, stock, carry } = strip
  return (
    <section role="region" aria-label="After upload" data-testid="after-upload"
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
      <strong>After upload</strong>
      <span>✓ Uploaded{ledgers != null ? ` · ${Number(ledgers).toLocaleString('en-IN')} ledgers` : ''}</span>
      {mapped != null
        ? <span>✓ Auto-mapped · {Number(mapped).toLocaleString('en-IN')} ledgers{skipped > 0 && <span className="text-slate-600"> ({Number(skipped).toLocaleString('en-IN')} zero-balance skipped)</span>}</span>
        : <span className="text-amber-900">⚠ Auto-mapping did not run. Run it from Mapped Trial Balance.</span>}
      {balance && (
        <span className="font-medium text-amber-900" role="status">
          ⚠ Not balanced: net opening {fmt(balance.opening)} {balance.opening < 0 ? 'Dr' : 'Cr'}, net closing {fmt(balance.closing)} {balance.closing < 0 ? 'Dr' : 'Cr'}. Check the file.
        </span>
      )}
      {carry && carry.state === 'todo' && (
        <span>○ Workings of {carry.from || 'the earlier version'}: <button type="button" className={link} onClick={onCarry}>Carry over…</button> · <button type="button" className={link} onClick={onSkipCarry}>Skip</button></span>
      )}
      {carry && carry.state === 'done' && <span title={carry.note || undefined}>✓ Workings carried over{carry.note ? ` · ${carry.note}` : ''}</span>}
      {carry && carry.state === 'skipped' && <span className="text-slate-600">– Workings not carried over</span>}
      {stock === 'todo' && <span>○ Stock: <button type="button" className={link} onClick={onOpenStock}>Open Stock</button> · <button type="button" className={link} onClick={onSkipStock}>Skip</button></span>}
      {stock === 'skipped' && <span className="text-slate-600">– Stock skipped</span>}
      {stock === 'done' && <span>✓ Stock carried over</span>}
      <button type="button" className={link + ' ml-auto'} onClick={onReview}>Review Mapped Trial Balance →</button>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="fsr-keep text-slate-600 hover:text-slate-900">✕</button>
    </section>
  )
}
