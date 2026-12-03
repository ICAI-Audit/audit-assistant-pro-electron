import React, { useState, useEffect } from 'react'
import { fsgApi } from '../../api.js'
import { tbDisplayName } from '../../utils/tbVersions'
import { CalendarDays } from 'lucide-react'
import FsrMenu, { MENU_BUTTON } from './FsrMenu'

// "01-Apr-25 to 31-Mar-26_v1 [Delhi]" -> { year: 'FY 2025-26', version: 'v1', branch: 'Delhi' }: the year in a few characters, so a
// button never has to cut it off. When the name is not a date range it is returned whole as the year.
export function tbNameParts(tb) {
  const full = tbDisplayName(tb)
  const m = full.match(/(d{2})-[A-Za-z]{3}-(d{2,4})D+?d{2}-[A-Za-z]{3}-(d{2,4})(.*)$/)
  if (!m) return { year: full, version: '', branch: '' }
  const start = m[2].length === 2 ? '20' + m[2] : m[2]
  const end = m[3].slice(-2)
  const version = (m[4].match(/_?(vd+)/i) || [])[1] || ''
  const branch = (m[4].match(/[(.+?)]/) || [])[1] || ''
  return { year: `FY ${start}-${end}`, version, branch }
}
export const shortTbName = (tb) => { const p = tbNameParts(tb); return [p.year, p.version, p.branch && `[${p.branch}]`].filter(Boolean).join(' ') }

/**
 * Dropdown to pick a Previous Year Trial Balance.
 * Fetches the entity's TB list, excludes the current TB.
 */
export default function PYTBSelector({ entity, currentTBId, prevTB, onChange, disabled = false, disabledTitle, label = 'Previous Year TB:', compact = false }) {
  const [tbList, setTbList] = useState([])

  useEffect(() => {
    if (!entity?.id) { setTbList([]); return }
    fsgApi?.getTBList(entity.id).then(setTbList).catch(() => {})
  }, [entity?.id])

  const options = tbList.filter(t => t.id !== currentTBId)
  if (options.length === 0) return null

  // Compact (toolbars): one button in the same style as its neighbours, with the year shown in full and the list drawn by the menu.
  if (compact) {
    const chosen = options.find(t => t.id === prevTB?.id) || null
    return (
      <FsrMenu
        ariaLabel="Previous Year Trial Balance"
        align="right"
        width={340}
        disabled={disabled}
        title={disabled ? disabledTitle : (chosen ? tbDisplayName(chosen) : undefined)}
        label={(() => {
          const p = chosen ? tbNameParts(chosen) : null
          return (
            <span className="flex items-center gap-2">
              <CalendarDays aria-hidden="true" className="h-4 w-4 text-indigo-600" />
              <span className="text-indigo-700">Previous Year</span>
              <span className="font-semibold text-indigo-950">{p ? p.year : 'None'}</span>
              {p?.version && <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-xs font-semibold text-indigo-700">{p.version}</span>}
              {p?.branch && <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-xs font-semibold text-indigo-700">{p.branch}</span>}
              {p && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-green-500" />}
            </span>
          )
        })()}
        buttonClassName={MENU_BUTTON.replace("text-xs", "text-sm").replace("px-2.5", "px-3").replace("border-slate-300 bg-white", "border-indigo-200 bg-indigo-50").replace("hover:border-slate-400 hover:bg-slate-50", "hover:border-indigo-300 hover:bg-indigo-100")}
        items={[
          { key: 'py-none', label: 'None (manual Previous Year only)', checked: !chosen, onClick: () => onChange(null) },
          { divider: true, key: 'py-d' },
          ...options.map(t => ({ key: 'py-' + t.id, label: tbDisplayName(t), hint: `${t.row_count} rows`, checked: chosen?.id === t.id, onClick: () => onChange(t) })),
        ]}
      />
    )
  }

  return (
    <div className="flex items-center gap-2 shrink-0" title={disabled ? disabledTitle : undefined}>
      <label className={`whitespace-nowrap font-medium text-slate-600 ${compact ? "text-sm" : "text-xs"}`}>{compact ? 'Previous Year' : label}</label>
      <select
        value={prevTB?.id || ''}
        disabled={disabled}
        onChange={e => {
          const id = parseInt(e.target.value)
          onChange(options.find(t => t.id === id) || null)
        }}
        className={`h-8 rounded-lg border bg-white px-2.5 ${compact ? "text-sm" : "text-xs"} font-semibold text-slate-900 shadow-sm transition-colors hover:border-slate-400 focus:ring-2 focus:ring-blue-400 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${compact ? 'max-w-[11rem] min-w-0 truncate' : ''} ${compact && prevTB ? 'border-green-400' : 'border-slate-300'}`}
      >
        <option value="">— None (Manual PY only) —</option>
        {options.map(t => (
          <option key={t.id} value={t.id}>
            {tbDisplayName(t)} ({t.row_count} rows)
          </option>
        ))}
      </select>
      {prevTB && !compact && (
        <span className="whitespace-nowrap rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800">✓ PY mapped</span>
      )}
    </div>
  )
}
