import React, { useEffect, useMemo, useRef, useState } from 'react'

/**
 * T-096: a column filter box that suggests the column's values as you type.
 *
 * Empty box: every value is listed. Typing narrows the list to values that CONTAIN the text ("bank" lists both
 * "Bank Charges" and "HDFC Bank"); values that START with it come first. The table itself keeps filtering live on
 * the typed text, exactly as the plain box did; picking a suggestion just fills the box with that value.
 *
 * getOptions() is called only while the list is open, so a screen with thousands of ledgers pays for the distinct
 * values of one column at a time. The list is drawn position:fixed so the table's scrolling container cannot clip it;
 * it closes when anything around it scrolls.
 */
const MAX_SHOWN = 300

export function rankOptions(options, typed) {
  const q = String(typed || '').trim().toLowerCase()
  if (!q) return options
  const starts = [], contains = []
  for (const o of options) {
    const t = String(o).toLowerCase()
    if (t.startsWith(q)) starts.push(o)
    else if (t.includes(q)) contains.push(o)
  }
  return starts.concat(contains)
}

export default function FilterCombo({ value, onChange, getOptions, placeholder = 'Filter', className = '', title }) {
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [box, setBox] = useState(null)
  const [options, setOptions] = useState([])

  // Read the column's values when the list opens (they depend on the other filters, which cannot change while
  // this box has the focus).
  useEffect(() => {
    if (!open) return
    setOptions(getOptions ? getOptions() : [])
    const r = inputRef.current?.getBoundingClientRect()
    if (r) setBox({ left: r.left, top: r.bottom + 2, width: Math.max(r.width, 220) })
    const close = (e) => { if (!listRef.current?.contains(e.target)) setOpen(false) }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) }
  }, [open])

  const ranked = useMemo(() => rankOptions(options, value), [options, value])
  const shown = ranked.length > MAX_SHOWN ? ranked.slice(0, MAX_SHOWN) : ranked
  useEffect(() => { setActive(-1) }, [value, open])

  // Keep the highlighted suggestion in view while moving with the arrow keys.
  useEffect(() => {
    if (active < 0) return
    listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const pick = (o) => { onChange(o); setOpen(false) }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      setActive(a => Math.min(a + 1, shown.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(a => Math.max(a - 1, -1))
    } else if (e.key === 'Enter') {
      if (open && active >= 0 && shown[active] !== undefined) { e.preventDefault(); pick(shown[active]) }
      else setOpen(false)
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false) }
      else if (value) onChange('')
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div className="relative w-full">
      <input
        ref={inputRef}
        value={value || ''}
        onChange={e => { onChange(e.target.value); if (!open) setOpen(true) }}
        onFocus={() => setOpen(true)}
        onClick={() => { if (!open) setOpen(true) }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        title={title}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        className={`${className} ${value ? 'pr-5' : ''}`}
      />
      {value ? (
        <button type="button" tabIndex={-1} title="Clear this filter"
          onMouseDown={e => { e.preventDefault(); onChange('') }}
          className="absolute right-1 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-[11px] leading-none">✕</button>
      ) : null}
      {open && box && (
        <div
          ref={listRef}
          role="listbox"
          // mousedown, not click: picking must happen before the input's blur closes the list.
          onMouseDown={e => e.preventDefault()}
          style={{ position: 'fixed', left: box.left, top: box.top, width: box.width, maxHeight: 280, zIndex: 1000 }}
          className="overflow-y-auto bg-white border border-gray-300 rounded shadow-lg text-[11px] text-left font-normal"
        >
          {shown.length === 0 ? (
            <div className="px-2 py-1.5 text-gray-400">{options.length ? 'No value matches' : 'No values in this column'}</div>
          ) : shown.map((o, i) => (
            <div key={o} data-i={i} role="option" aria-selected={i === active}
              onMouseDown={e => { e.preventDefault(); pick(o) }}
              onMouseEnter={() => setActive(i)}
              title={o}
              className={`px-2 py-1 cursor-pointer whitespace-nowrap overflow-hidden text-ellipsis ${i === active ? 'bg-blue-100 text-blue-900' : o === value ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
              {o}
            </div>
          ))}
          {ranked.length > MAX_SHOWN && (
            <div className="px-2 py-1 text-gray-400 border-t border-gray-100">
              Showing {MAX_SHOWN} of {ranked.length.toLocaleString('en-IN')} - type more to narrow
            </div>
          )}
        </div>
      )}
    </div>
  )
}
