import React from 'react'
import { inr2 } from '../../utils/aje.js'

/**
 * Re-import notice: a Trial Balance that already has posted AJEs was imported again.
 *
 * The new import replaces the imported balances; the posted entries are not touched. The ledgers whose imported balance changed
 * are listed, because the new import may already include what an entry was passed for (check them, or reverse the entry).
 * "Cancel import" removes the version just imported; "Import and keep AJEs" keeps it and carries the posted entries to it.
 *
 * `entries`: the posted entries of the earlier version. `changes`: reimportChanges() of utils/aje.js, ledger_name added by the caller.
 */
export default function ReimportNotice({ entries = [], changes = [], busy = false, canKeep = true, onCancelImport, onKeepAjes }) {
  const nos = entries.map(e => e.no).sort()
  const range = nos.length > 1 ? `${nos[0]} to ${nos[nos.length - 1]}` : nos[0] || ''
  return (
    <section role="alertdialog" aria-label="Re-import notice" data-testid="reimport-notice"
      className="flex shrink-0 flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 leading-snug">
          <strong>This Trial Balance already has {entries.length} posted AJE{entries.length === 1 ? '' : 's'} ({range}).</strong>{' '}
          Importing again replaces the imported balances. Your AJEs are kept and not changed.{' '}
          {changes.length
            ? `The ${changes.length} ledger${changes.length === 1 ? '' : 's'} below now differ.`
            : 'No ledger with an AJE has a different imported balance.'}
        </div>
        <button type="button" onClick={onCancelImport} disabled={busy}
          className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40">Cancel import</button>
        <button type="button" onClick={onKeepAjes} disabled={busy || !canKeep}
          title={canKeep ? undefined : 'Carrying AJEs to the new version needs the AJE storage, which is not connected yet.'}
          className="fsr-primary inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold disabled:opacity-40">Import and keep AJEs</button>
      </div>
      {changes.length > 0 && (
        <>
          <table className="w-full border-collapse text-xs text-slate-900">
            <thead>
              <tr className="bg-slate-100 text-left text-slate-700">
                <th scope="col" className="px-2 py-1 font-semibold">Ledger with an AJE</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">Old import</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">New import</th>
                <th scope="col" className="px-2 py-1 text-right font-semibold">Change</th>
                <th scope="col" className="px-2 py-1 font-semibold">AJE</th>
              </tr>
            </thead>
            <tbody>
              {changes.map(c => (
                <tr key={c.ledger_key} className="border-b border-slate-100 bg-white">
                  <td className="px-2 py-1">{c.ledger_name || c.ledger_key}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{inr2(c.old)}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{inr2(c.now)}</td>
                  <td className="px-2 py-1 text-right font-semibold tabular-nums text-amber-800">{c.change > 0 ? '+' : ''}{inr2(c.change)}</td>
                  <td className="px-2 py-1"><span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-900">{c.entries[0]?.no}{c.entries.length > 1 ? ` +${c.entries.length - 1}` : ''}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-slate-700">Why this matters: the new import may already include what the AJE was passed for. Check these ledgers before posting again, or reverse the AJE.</div>
        </>
      )}
    </section>
  )
}
