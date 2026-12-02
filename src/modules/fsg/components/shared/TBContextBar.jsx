import React, { useEffect, useMemo, useState } from 'react'
import { fsgApi } from '../../api.js'
import { tbDisplayName, tbVersionSuffix } from '../../utils/tbVersions'
import { tbsOfPeriod, previousYearOptions, yearMismatch, yearLabelOfTB } from '../../utils/tbYear'
import FsrMenu, { Chevron } from './FsrMenu'

/**
 * The Year, Trial Balance and Previous Year of the screen, and the Year check (T-088, screen only).
 *
 * Used by Trial Balance and Mapped Trial Balance so both say which year they show.
 *  - Year: the same handler as the top bar's period switch (`onPeriodChange`); a locked year shows a lock.
 *  - Trial Balance: the versions of the selected year only. A Trial Balance of another year that is open is listed too,
 *    marked, so the box never shows a name that is not the one on screen.
 *  - Previous Year: Trial Balances of other years, newest year first, each with its year; a tick when one is chosen.
 *  - Year check: when the Trial Balance on screen belongs to another year than the one selected. It only warns.
 * `children` go to the right of the row (search, Display menu, upload buttons...). `chips` adds the period, source and
 * ledger count under the Trial Balance box (the Trial Balance screen).
 */
// A picker drawn as a button (label, current value, chevron) that opens a list with the current choice ticked - the same look as
// every other menu on the screen, instead of the browser's own drop-down.
const DOT = { blue: 'bg-blue-600', indigo: 'bg-indigo-600', green: 'bg-green-600', slate: 'bg-slate-400', amber: 'bg-amber-500' }
function Pick({ label, value, items, tone = '', title, ariaLabel, disabled, width = 288, tick, dot = 'blue', fill = false }) {
  return (
    <FsrMenu
      ariaLabel={ariaLabel || label} items={items} width={width} disabled={disabled}
      renderButton={({ ref, props, open }) => (
        <button ref={ref} {...props} title={title}
          className={`fsr-keep fsr-lift inline-flex h-8 items-center gap-2 rounded-lg border bg-white px-2.5 text-xs hover:bg-slate-50 ${fill ? 'w-full min-w-0' : 'shrink-0'} aria-expanded:border-blue-600 aria-expanded:bg-blue-50 disabled:opacity-50 ${tone || 'border-slate-300'}`}>
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${DOT[dot] || DOT.blue}`} />
          <span className="shrink-0 font-medium text-slate-500">{label}</span>
          <span className={`min-w-0 truncate text-left font-semibold text-slate-900 ${fill ? 'flex-1' : 'max-w-[11rem]'}`}>{value}</span>
          {tick}
          <Chevron open={open} />
        </button>
      )}
    />
  )
}

export default function TBContextBar({
  entity, entityPeriods = [], currentEntityPeriodId, onPeriodChange,
  activeTB, prevTB, onPrevTBChange, onOpenTB, onUseAsPrevious,
  chips = false, children, refreshKey, toolbarLabel, leading,
}) {
  const [tbList, setTbList] = useState([])
  useEffect(() => {
    let live = true
    if (!entity?.id) { setTbList([]); return undefined }
    Promise.resolve(fsgApi?.getTBList(entity.id)).then(l => { if (live) setTbList(l || []) }).catch(() => {})
    return () => { live = false }
  }, [entity?.id, activeTB?.id, activeTB?.row_count, refreshKey])

  const periods = entityPeriods
  const selected = periods.find(p => p.id === currentEntityPeriodId) || null
  const ofYear = useMemo(() => tbsOfPeriod(tbList, currentEntityPeriodId), [tbList, currentEntityPeriodId])
  const activeIsOfYear = !!activeTB && ofYear.some(t => t.id === activeTB.id)
  const mismatch = yearMismatch(activeTB, periods, currentEntityPeriodId)
  const pyOptions = useMemo(
    () => previousYearOptions(tbList, periods, currentEntityPeriodId, activeTB?.id),
    [tbList, periods, currentEntityPeriodId, activeTB?.id])
  const pyInList = !prevTB || pyOptions.some(t => t.id === prevTB.id)
  const yearOf = (tb) => yearLabelOfTB(tb, periods)
  const pyLabel = (tb) => {
    const v = tbVersionSuffix(tb).replace('_', '')
    return `${yearOf(tb) || 'No year'}${v ? ` · ${v}` : ''}${tb.branch_name ? ` [${tb.branch_name}]` : ''}`
  }
  const tbLabel = (tb) => tbDisplayName(tb)
  // On the button only the version and branch: the year is in the Year picker beside it, the full name is in the list and the tooltip.
  const tbShort = (tb) => `${tbVersionSuffix(tb).replace('_', '') || 'v1'}${tb.branch_name ? ` · ${tb.branch_name}` : ''}`


  return (
    <div className="flex shrink-0 flex-col gap-2" data-testid="tb-context-bar">
      {/* With toolbarLabel the row is a toolbar that stays on one line (the pickers shrink and truncate instead of wrapping). */}
      <div className={toolbarLabel ? 'grid items-center gap-2 grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.5fr)]' : 'flex flex-wrap items-center gap-2'}
        role={toolbarLabel ? 'toolbar' : 'group'} aria-label={toolbarLabel || 'Year, Trial Balance and Previous Year'}>
        {leading}
        <Pick label="Year" dot="blue" fill={!!toolbarLabel} value={selected?.year_label || '—'} disabled={!periods.length} width={200}
          items={periods.map(p => ({ key: 'y' + p.id, label: p.year_label, hint: p.locked ? 'Locked' : '', checked: p.id === currentEntityPeriodId, onClick: () => onPeriodChange?.(p.id) }))} />
        <Pick label="Trial Balance" fill={!!toolbarLabel} dot={mismatch ? 'amber' : 'indigo'} tone={mismatch ? 'border-amber-500 bg-amber-50' : 'border-slate-300'}
          value={activeTB ? tbShort(activeTB) : (ofYear.length ? 'Select…' : 'None for this year')}
          title={activeTB ? `${tbDisplayName(activeTB)}${activeTB.filename ? ` — ${activeTB.filename}` : ''} (${activeTB.row_count ?? 0} rows)` : 'Select Trial Balance'}
          items={[
            ...(activeTB && !activeIsOfYear ? [{ key: 'tb-other', label: `${tbLabel(activeTB)}${yearOf(activeTB) ? ` · ${yearOf(activeTB)}` : ''}`, hint: 'Other year', checked: true }] : []),
            ...ofYear.map(t => ({ key: 'tb' + t.id, label: tbLabel(t), hint: t.row_count != null ? `${t.row_count} ledgers` : '', checked: t.id === activeTB?.id, onClick: () => onOpenTB?.(t) })),
            ...(ofYear.length || activeTB ? [] : [{ key: 'tb-none', label: 'No Trial Balance for this year', disabled: true }]),
          ]} width={380} />
        <Pick label="Previous Year" fill={!!toolbarLabel} dot={prevTB ? 'green' : 'slate'} tone={prevTB ? 'border-green-400 bg-green-50' : 'border-slate-300'}
          value={prevTB ? pyLabel(prevTB) : 'None'}
          tick={prevTB ? <span className="shrink-0 font-bold text-green-700" aria-label="Previous Year chosen">✓</span> : null}
          items={[
            { key: 'py-none', label: 'None (Manual PY only)', checked: !prevTB, onClick: () => onPrevTBChange?.(null) },
            ...(!pyInList && prevTB ? [{ key: 'py-cur', label: pyLabel(prevTB), checked: true }] : []),
            ...pyOptions.map(t => ({ key: 'py' + t.id, label: pyLabel(t), checked: t.id === prevTB?.id, onClick: () => onPrevTBChange?.(t) })),
          ]} width={300} />
        {/* The right side: search first (the grid's search box arrives here by a portal from ActualTBTable), then the actions */}
        {toolbarLabel ? (
          <>
            <div id="tb-search-slot" className="flex min-w-0 items-center gap-1" />
            <div className="flex min-w-0 items-center justify-end gap-2">{children}</div>
          </>
        ) : (
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">{children}</div>
        )}
      </div>

      {mismatch && (
        <section role="alert" aria-label="Year check" data-testid="year-check"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          <strong>Year check</strong>
          <span>This Trial Balance is for {mismatch.tbYear}, but you are working on {mismatch.selectedYear}. The Balance Sheet and Profit &amp; Loss would read it as the current year.</span>
          <span className="ml-auto flex gap-2">
            <button type="button" onClick={() => onPeriodChange?.(mismatch.selectedPeriodId)}
              className="fsr-primary inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-semibold">Open the {mismatch.selectedYear} Trial Balance</button>
            <button type="button" onClick={() => onUseAsPrevious?.(activeTB)}
              className="inline-flex h-7 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50">Use this as the Previous Year</button>
          </span>
        </section>
      )}
    </div>
  )
}
