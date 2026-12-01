// The left pane of A/c Policy, in the manner of the Tax Audit clause list:
// a title row with the count, a search box (by letter "(c)", number "3" or any
// text in the heading or wording), then one entry per point. Labels wrap,
// never cut. One Tab stop: the arrow keys, Home and End move among the entries;
// Enter or Space opens one (the editor on the right scrolls to it).
// Beside each entry, ▲ / ▼ move that point up or down in A/c Policy (the same
// move as the arrows on the point itself; Alt+Up / Alt+Down on a focused
// entry); the numbering follows the new order.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { policyIndexEntries, searchPolicyIndex } from '../../utils/policyIndex'

export default function PolicyIndex({ points, activeId, onSelect, onMove, query, onQuery, searchRef }) {
  const entries = useMemo(() => policyIndexEntries(points), [points])
  const shown = useMemo(() => searchPolicyIndex(entries, query), [entries, query])
  const navRef = useRef(null)
  const [focusId, setFocusId] = useState(null)

  const shownIds = shown.map((e) => e.id)
  const tabStop = shownIds.includes(focusId) ? focusId : shownIds.includes(activeId) ? activeId : shownIds[0]

  // The active entry is kept in view as the editor scrolls.
  useEffect(() => {
    const nav = navRef.current
    const el = nav?.querySelector(`[data-policy-entry="${activeId}"]`)
    if (!nav || !el) return
    const top = el.offsetTop   // the nav is `relative`, so offsetTop is measured from it
    if (top < nav.scrollTop || top + el.offsetHeight > nav.scrollTop + nav.clientHeight) {
      nav.scrollTop = Math.max(0, top - nav.clientHeight / 2 + el.offsetHeight / 2)
    }
  }, [activeId])

  const onKeyDown = (event) => {
    const from = event.target.closest?.('[data-policy-entry]')?.dataset.policyEntry
    // Alt+Up / Alt+Down move the focused point (as its ▲ / ▼ buttons do).
    if (from && onMove && event.altKey && !event.ctrlKey && !event.metaKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      const entry = entries.find((e) => e.id === from)
      const dir = event.key === 'ArrowUp' ? -1 : 1
      event.preventDefault()
      if (entry && entry.index + dir >= 0 && entry.index + dir < entries.length) onMove(entry.index, dir, entry.id)
      return
    }
    if (!from || event.altKey || event.ctrlKey || event.metaKey) return
    const i = shownIds.indexOf(from)
    let target = null
    if (event.key === 'ArrowDown') target = shownIds[Math.min(i + 1, shownIds.length - 1)]
    else if (event.key === 'ArrowUp') target = shownIds[Math.max(i - 1, 0)]
    else if (event.key === 'Home') target = shownIds[0]
    else if (event.key === 'End') target = shownIds[shownIds.length - 1]
    if (!target) return
    event.preventDefault()
    setFocusId(target)
    navRef.current?.querySelector(`[data-policy-entry="${target}"]`)?.focus()
  }

  return (
    <div className="fsg-policy-index flex h-full min-h-0 w-64 shrink-0 flex-col border-r border-gray-300 bg-white">
      <div className="shrink-0 space-y-2 border-b border-gray-200 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-800">Accounting Policies</p>
            <p className="text-xs text-gray-500">{query.trim() ? `${shown.length} of ${entries.length} shown` : `${entries.length} points`}</p>
          </div>
          <span className="rounded border border-gray-300 px-1.5 text-[11px] font-medium tabular-nums text-gray-600">{entries.length}</span>
        </div>
        <div className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute left-2 top-1.5 text-xs text-gray-400">⌕</span>
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query !== '') { e.preventDefault(); e.stopPropagation(); onQuery('') }
              if (e.key === 'ArrowDown' && shownIds.length) {
                e.preventDefault()
                setFocusId(shownIds[0])
                navRef.current?.querySelector(`[data-policy-entry="${shownIds[0]}"]`)?.focus()
              }
              if (e.key === 'Enter' && shown.length) { e.preventDefault(); onSelect(shown[0].id) }
            }}
            placeholder="Search policy: (c), 3 or text"
            aria-label="Search accounting policies"
            aria-keyshortcuts="/"
            className="fsg-policy-search h-7 w-full rounded border border-gray-300 pl-6 pr-7 text-xs focus:outline-none focus:ring-1 focus:ring-blue-400"
          />
          {query !== '' && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onQuery('')}
              className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded text-xs text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >✕</button>
          )}
        </div>
      </div>
      <nav ref={navRef} aria-label="Accounting policies" className="relative min-h-0 flex-1 overflow-y-auto py-0.5" onKeyDown={onKeyDown}>
        <ul>
          {shown.map((entry) => {
            const selected = entry.id === activeId
            return (
              <li key={entry.id} className={`group flex items-stretch ${selected ? 'bg-blue-50' : ''}`}>
                <button
                  type="button"
                  data-policy-entry={entry.id}
                  tabIndex={entry.id === tabStop ? 0 : -1}
                  aria-current={selected ? 'true' : undefined}
                  onFocus={() => setFocusId(entry.id)}
                  onClick={() => onSelect(entry.id)}
                  className={`flex min-w-0 flex-1 items-start gap-2 border-l-2 py-1 pl-2.5 pr-1 text-left hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 ${selected ? 'border-blue-600 bg-blue-50' : 'border-transparent'}`}
                >
                  <span className={`w-9 shrink-0 font-mono text-[11px] leading-4 ${selected ? 'font-semibold text-blue-700' : 'text-gray-500'}`}>{entry.no}</span>
                  <span className={`min-w-0 flex-1 break-words text-xs leading-4 ${selected ? 'font-medium text-gray-900' : 'text-gray-700'} ${entry.label ? '' : 'italic text-gray-400'}`}>
                    {entry.label || 'Untitled point'}
                  </span>
                </button>
                {onMove && (
                  <span className="fsg-policy-move flex shrink-0 flex-col justify-center pr-1">
                    <button
                      type="button"
                      tabIndex={-1}
                      data-policy-move="up"
                      disabled={entry.index === 0}
                      onClick={() => onMove(entry.index, -1, entry.id)}
                      title={`Move ${entry.no} up`}
                      aria-label={`Move ${entry.label || 'point'} up`}
                      className="h-4 w-5 rounded text-[9px] leading-4 text-gray-400 hover:bg-gray-200 hover:text-gray-800 disabled:opacity-20 disabled:hover:bg-transparent"
                    >▲</button>
                    <button
                      type="button"
                      tabIndex={-1}
                      data-policy-move="down"
                      disabled={entry.index === entries.length - 1}
                      onClick={() => onMove(entry.index, 1, entry.id)}
                      title={`Move ${entry.no} down`}
                      aria-label={`Move ${entry.label || 'point'} down`}
                      className="h-4 w-5 rounded text-[9px] leading-4 text-gray-400 hover:bg-gray-200 hover:text-gray-800 disabled:opacity-20 disabled:hover:bg-transparent"
                    >▼</button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        {entries.length > 0 && shown.length === 0 && (
          <div className="space-y-2 p-6 text-center">
            <p className="text-sm text-gray-500">No policy matches &quot;{query.trim()}&quot;.</p>
            <button type="button" onClick={() => onQuery('')} className="rounded border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50">Clear search</button>
          </div>
        )}
        {entries.length === 0 && <p className="p-6 text-center text-xs text-gray-400">No points yet.</p>}
      </nav>
    </div>
  )
}
