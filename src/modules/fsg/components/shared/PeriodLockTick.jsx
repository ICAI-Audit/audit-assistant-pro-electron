import React from 'react'

// T-129: a Financial Year's lock as a tick box - ticked = locked. Ticking locks; unticking asks for the typed UNLOCK.
// The tick follows the saved lock, so a cancelled unlock leaves it ticked.
export default function PeriodLockTick({ ep, onLock, onUnlock, title }) {
  const locked = !!ep.locked
  return (
    <label className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-sm ${locked ? 'font-semibold text-red-700' : 'text-slate-600'}`}
      title={title || (locked ? 'Locked. Untick to unlock (you will be asked to type UNLOCK).' : 'Tick to lock this Financial Year')}>
      <input type="checkbox" checked={locked} onChange={() => (locked ? onUnlock(ep) : onLock(ep))}
        aria-label={`${locked ? 'Unlock' : 'Lock'} ${ep.year_label}`} />
      Locked
    </label>
  )
}
