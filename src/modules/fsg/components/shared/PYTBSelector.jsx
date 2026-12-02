import React, { useState, useEffect } from 'react'
import { fsgApi } from '../../api.js'
import { tbDisplayName } from '../../utils/tbVersions'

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
        className={`h-8 rounded-lg border bg-white px-2.5 ${compact ? "text-sm" : "text-xs"} font-semibold text-slate-900 shadow-sm transition-colors hover:border-slate-400 focus:ring-2 focus:ring-blue-400 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${compact ? 'max-w-[16rem] truncate' : ''} ${compact && prevTB ? 'border-green-400' : 'border-slate-300'}`}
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
