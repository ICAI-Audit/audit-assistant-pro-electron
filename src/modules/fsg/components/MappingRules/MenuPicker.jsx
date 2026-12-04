import React from 'react'
import FsrMenu, { Chevron } from '../shared/FsrMenu'

/**
 * A labelled picker drawn as a button (label, current value, chevron) that opens a ticked list - the same look as the pickers of
 * Trial Balance and Mapped Trial Balance - used for Constitution and Rule Set on the Mapping Rules screens.
 */
export default function MenuPicker({ label, value, items, width = 280, disabled }) {
  return (
    <FsrMenu
      ariaLabel={label} items={items} width={width} disabled={disabled}
      renderButton={({ ref, props, open }) => (
        <button ref={ref} {...props}
          className="fsr-keep fsr-lift inline-flex h-8 shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 text-xs shadow-sm transition-colors hover:border-slate-400 hover:bg-slate-50 aria-expanded:border-blue-600 aria-expanded:bg-blue-50 disabled:opacity-50">
          <span className="shrink-0 font-medium text-slate-500">{label}</span>
          <span className="max-w-[14rem] truncate font-semibold text-slate-900">{value}</span>
          <Chevron open={open} />
        </button>
      )}
    />
  )
}

export const CONSTITUTION_ITEMS = [
  [1, '1 — Individual / Prop. / Partnership'],
  [2, '2 — LLP'],
  [3, '3 — Company'],
]
