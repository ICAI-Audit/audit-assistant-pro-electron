import { tellDialog } from '../shared/FsgDialog'
import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AgGridReact } from 'ag-grid-react'
import 'ag-grid-community/styles/ag-grid.css'
import 'ag-grid-community/styles/ag-theme-alpine.css'
import RemarkCell, { useRemarks } from '../shared/RemarkCell'
import { fsgApi } from '../../api.js'
import { Plus, Trash2 } from 'lucide-react'
import { tbPeriodLabel } from '../../utils/tbPeriod.js'
import { cleanGroupName, groupPathText, groupPathOf } from '../../utils/tbYear.js'

const TB_COLUMNS = [
  { field: 'period',            headerName: 'Period',          pinned: 'left', width: 90 },
  { field: 'branch',            headerName: 'Branch',          width: 110 },
  { field: 'ledger_code',       headerName: 'Ledger Code',     width: 120 },
  { field: 'name',              headerName: 'Ledger Name',     pinned: 'left', width: 240, tooltipField: 'name' },
  { field: 'opening_balance',   headerName: 'Opening Balance', headerTooltip: 'Opening Balance', width: 140, type: 'numericColumn', valueFormatter: numFmt },
  { field: 'debit',             headerName: 'Debit', headerTooltip: 'Debit', width: 140, type: 'numericColumn', valueFormatter: numFmt },
  { field: 'credit',            headerName: 'Credit', headerTooltip: 'Credit', width: 140, type: 'numericColumn', valueFormatter: numFmt },
  { field: 'closing_balance',   headerName: 'Closing Balance', headerTooltip: 'Closing Balance', width: 140, type: 'numericColumn', valueFormatter: numFmt },
  { field: 'is_revenue',        headerName: 'Is Revenue',      width: 100 },
  { field: 'is_deemed_positive',headerName: 'Deemed +ve',      width: 100 },
  { field: 'trail_balance',     headerName: 'Trial Balance Amount', width: 150, type: 'numericColumn', valueFormatter: numFmt },
  // One readable group path (nearest group first) in place of the nine raw Tally columns Parent and Group.$Parent.1 to .8;
  // Tally's hidden marker on the top group is removed (utils/tbYear.js).
  { field: 'parent',            headerName: 'Parent group',    width: 200 },
  { field: 'group_path',        headerName: 'Group',           width: 320, valueGetter: p => (p.data ? groupPathText(p.data, { withPrimary: true }) : ''), tooltipValueGetter: p => (p.data ? groupPathText(p.data, { withPrimary: true }) : '') },
  { field: 'upload_nature',     headerName: 'Nature of Upload', width: 140 },
]

function numFmt(p) {
  if (p.value === null || p.value === undefined) return ''
  return Number(p.value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const NUM_FIELDS = ['opening_balance','debit','credit','closing_balance','trail_balance']
const KEY_FIELDS = ['name', 'opening_balance', 'debit', 'credit', 'closing_balance']
const SHORT_HEADERS = { opening_balance: 'OB', debit: 'Dr', credit: 'Cr', closing_balance: 'CB' }

const yes = (v) => /^(1|true|yes|y)$/i.test(String(v ?? '').trim())

// Ledger details (T-088 phase 2, replaces "Show all"): a click on a ledger opens everything imported for it - the group path
// (nearest group first), the imported fields with readable names, and its remark - beside the grid, instead of widening the
// grid with columns that are the same on every row.
function LedgerDrawer({ row, activeTB, remark, onRemarkSaved, onClose, onDelete }) {
  const [text, setText] = useState(remark || '')
  const [saving, setSaving] = useState(false)
  useEffect(() => { setText(remark || '') }, [row?.id, remark])
  const code = row.ledger_code || row.name
  const path = groupPathOf(row)
  const save = async () => {
    setSaving(true)
    try {
      await fsgApi?.saveRemark({ tbId: activeTB.id, scope: 'tb', scope_key: code, remark: text })
      onRemarkSaved('tb', code, text)
    } catch (e) { tellDialog('The remark could not be saved', String(e?.message || e)) }
    finally { setSaving(false) }
  }
  const debit = yes(row.is_deemed_positive)
  const fields = [
    ['Nature', <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${debit ? 'bg-amber-100 text-amber-900' : 'bg-sky-100 text-sky-900'}`}>{debit ? 'Debit (deemed positive)' : 'Credit'}</span>],
    ['Is revenue', yes(row.is_revenue) ? 'Yes' : 'No'],
    ['Trial balance amount', numFmt({ value: row.trail_balance ?? 0 })],
    ['Nature of upload', row.upload_nature || ''],
    ['Period', tbPeriodLabel(String(row.period || '').trim() || activeTB?.period) || 'Not recorded'],
    ['Branch · Code', [row.branch || activeTB?.branch_name, row.ledger_code].filter(Boolean).join(' · ') || ''],
  ].filter(([, v]) => v !== '')   // a field with nothing in it takes no row
  const figures = [
    ['Opening', row.opening_balance, 'text-slate-900'],
    ['Debit', row.debit, 'text-amber-800'],
    ['Credit', row.credit, 'text-sky-800'],
    ['Closing', row.closing_balance, 'text-violet-800'],
  ]
  const head = 'mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500'
  return (
    <aside aria-label="Ledger details" data-testid="ledger-details" className="flex w-72 shrink-0 flex-col gap-3 self-stretch overflow-y-auto rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ledger details</div>
          <div className="break-words text-sm font-semibold leading-snug text-slate-900">{row.name}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close details" className="fsr-keep -mr-1 -mt-0.5 rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800">✕</button>
      </div>

      <div className="grid grid-cols-2 gap-1.5" aria-label="Ledger figures">
        {figures.map(([k, v, c]) => (
          <div key={k} className="rounded-lg bg-slate-50 px-2.5 py-1.5">
            <div className="text-xs font-medium text-slate-600">{k}</div>
            <div className={`text-sm font-semibold tabular-nums ${c}`}>{numFmt({ value: v ?? 0 })}</div>
          </div>
        ))}
      </div>

      <section>
        <div className={head}>Group path</div>
        <ol data-testid="ledger-group-path" className="m-0 flex list-none flex-wrap items-center gap-x-1 gap-y-0.5 p-0 text-sm">
          {path.length ? path.map((g, i) => (
            <li key={g + i} className="flex items-center gap-1">
              {i > 0 && <span aria-hidden="true" className="text-slate-400">›</span>}
              <span className={i === 0 ? 'font-semibold text-slate-900' : 'text-slate-700'}>{g}</span>
            </li>
          )) : <li className="text-slate-500">No group recorded</li>}
        </ol>
      </section>

      <section>
        <div className={head}>Imported fields</div>
        <dl className="m-0 divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
          {fields.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 px-2.5 py-1">
              <dt className="shrink-0 whitespace-nowrap text-slate-600">{k}</dt>
              <dd className="m-0 min-w-0 truncate text-right tabular-nums text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="flex flex-col gap-1">
        <label htmlFor="ledger-remark" className={head + ' mb-0'}>Remark</label>
        <textarea id="ledger-remark" value={text} onChange={e => setText(e.target.value)} placeholder="Add a remark for this ledger…" rows={4}
          className="resize-none rounded-lg border border-slate-300 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
        <div className="flex gap-2">
          <button type="button" onClick={save} disabled={saving || text === (remark || '')} className="fsr-primary inline-flex h-9 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold disabled:opacity-40">{saving ? 'Saving…' : 'Save remark'}</button>
          <button type="button" onClick={onDelete} className="fsr-keep inline-flex h-9 flex-1 items-center justify-center rounded-lg border border-red-300 bg-white px-3 text-sm font-semibold text-red-700 hover:bg-red-50">Delete row</button>
        </div>
      </section>
    </aside>
  )
}

// `embedded` (T-088): drawn inside Upload Trial Balance, which supplies the padding.
export default function ActualTBTable({ entity, activeTB, embedded = false }) {
  const [rows, setRows]             = useState([])
  const [loading, setLoading]       = useState(false)
  const [quickFilter, setQuickFilter] = useState('')
  // The search box sits in the screen's toolbar (next to Template, Workings and Upload) when there is one, else on a row of its own.
  const [searchSlot, setSearchSlot] = useState(null)
  useEffect(() => { setSearchSlot(document.getElementById('tb-search-slot')) }, [activeTB?.id, embedded])
  const [detailRow, setDetailRow] = useState(null)   // the ledger shown in the Ledger details drawer
  const [error, setError]           = useState('')
  const [showAddRow, setShowAddRow] = useState(false)
  const [addRowData, setAddRowData] = useState({ name: '', ledger_code: '', opening_balance: '', debit: '', credit: '', closing_balance: '' })
  const [rowToDelete, setRowToDelete] = useState(null)
  const [deletingRow, setDeletingRow] = useState(false)
  const { get: getRemark, set: setRemark } = useRemarks(activeTB?.id)
  const onRemarkSaved = (scope, key, value) => setRemark(scope, key, value)
  const gridRef = useRef()
  const gridContainerRef = useRef(null)
  const headerMeasureRef = useRef(null)
  const headerFrameRef = useRef(null)
  const headerNamesRef = useRef({})

  useEffect(() => () => cancelAnimationFrame(headerFrameRef.current), [])

  const refreshAmountHeaders = ({ api, finished }) => {
    if (finished === false) return
    cancelAnimationFrame(headerFrameRef.current)
    headerFrameRef.current = requestAnimationFrame(() => {
      if (api.isDestroyed()) return
      let changed = false
      for (const { field, headerName } of TB_COLUMNS.filter(c => SHORT_HEADERS[c.field])) {
        const label = gridContainerRef.current?.querySelector(`.ag-header-cell[col-id="${field}"] .ag-header-cell-label`)
        const text = label?.querySelector('.ag-header-cell-text')
        if (!text) continue
        if (!headerMeasureRef.current) headerMeasureRef.current = document.createElement('canvas').getContext('2d')
        const measure = headerMeasureRef.current
        const style = getComputedStyle(text)
        measure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        // Measure before refreshHeader replaces the native header DOM.
        const indicators = [...label.children].filter(child => child !== text).reduce((sum, child) => {
          const css = getComputedStyle(child)
          if (css.display === 'none') return sum
          return sum + child.getBoundingClientRect().width + (parseFloat(css.marginLeft) || 0) + (parseFloat(css.marginRight) || 0)
        }, 0)
        const width = measure.measureText(headerName).width + (parseFloat(style.letterSpacing) || 0) * headerName.length
        const name = Math.ceil(width) <= label.clientWidth - indicators ? headerName : SHORT_HEADERS[field]
        headerNamesRef.current[field] = name
        if (text.textContent !== name) changed = true
      }
      if (changed) api.refreshHeader()
    })
  }

  const amountHeader = ({ colDef, location }) => (
    (location === 'header' && headerNamesRef.current[colDef.field]) || colDef.headerName
  )

  const totals = React.useMemo(() => {
    const sum = (field) => rows.reduce((acc, r) => acc + (parseFloat(r[field]) || 0), 0)
    // T-103: the closing balance after the Adjustments - typed on the Mapped TB and posted by the Stock tab - is what
    // the statements use. The typed Previous Year stock rows and the legacy reconciling row are not part of it.
    const inRevised = rows.filter(r => r.upload_nature !== 'Stock Entry PY' && r.upload_nature !== 'Opening Stock (Manual)')
    return {
      opening_balance: sum('opening_balance'),
      debit:           sum('debit'),
      credit:          sum('credit'),
      closing_balance: sum('closing_balance'),
      revised_closing: inRevised.reduce((acc, r) => acc + (parseFloat(r.revised_closing_balance ?? r.closing_balance) || 0), 0),
    }
  }, [rows])

  const loadRows = async (tbId) => {
    setLoading(true)
    try {
      const data = await fsgApi?.getTBRows(tbId)
      setRows(data || [])
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setDetailRow(null)
    if (!activeTB) { setRows([]); return }
    loadRows(activeTB.id)
  }, [activeTB])

  const handleInsertRow = async () => {
    if (!activeTB || !addRowData.name) return
    setError('')
    try {
      await fsgApi?.insertManualRow({ tbId: activeTB.id, rowData: addRowData })
      await loadRows(activeTB.id)
      setShowAddRow(false)
      setAddRowData({ name: '', ledger_code: '', opening_balance: '', debit: '', credit: '', closing_balance: '' })
    } catch (err) { setError(err.message || 'Failed to add row.') }
  }

  const handleDeleteRow = async () => {
    if (!activeTB || !rowToDelete) return
    setDeletingRow(true)
    setError('')
    try {
      await fsgApi?.deleteTBRow({ tbId: activeTB.id, rowId: rowToDelete.id })
      await loadRows(activeTB.id)
      setRowToDelete(null)
    } catch (err) {
      setError(err.message || 'Failed to delete row.')
    } finally {
      setDeletingRow(false)
    }
  }

  const colDefs = [
    ...TB_COLUMNS.map(c => ({
      ...c,
      // The key fields are on screen; every other imported field is in the Ledger details drawer (a click on the ledger) and
      // stays searchable here.
      hide: !KEY_FIELDS.includes(c.field),
      pinned: null,
      flex: c.field === 'name' ? 2 : 1,
      minWidth: c.field === 'name' ? 180 : (detailRow ? 150 : 120),   // wide enough for the full heading while the details panel narrows the grid
      ...(SHORT_HEADERS[c.field] ? { headerValueGetter: amountHeader } : {}),
      ...(c.field === 'period' ? {
        valueGetter: p => tbPeriodLabel(String(p.data?.period || '').trim() || activeTB?.period) || 'Not recorded',
        getQuickFilterText: p => `${p.value || ''} ${p.data?.period || ''} ${activeTB?.period || ''}`,
      } : {}),
      ...(c.field === 'branch' ? { valueGetter: p => p.data?.branch || activeTB?.branch_name || '' } : {}),
      ...(c.field === 'parent' ? { valueGetter: p => cleanGroupName(p.data?.parent) } : {}),
      filter: NUM_FIELDS.includes(c.field) ? 'agNumberColumnFilter' : 'agTextColumnFilter',
      ...(NUM_FIELDS.includes(c.field) ? {
        cellStyle: (p) => {
          const n = Number(p.value)
          if (!Number.isFinite(n) || Math.abs(n) < 0.005) return { color: 'var(--fsr-nil)' }          // nil: recedes
          return c.field === 'closing_balance' ? { color: 'var(--fsr-ink)', fontWeight: 600 } : { color: 'var(--fsr-ink-strong)' }
        },
      } : { cellStyle: { fontWeight: 500, color: 'var(--fsr-ink)' } }),
      floatingFilter: false,   // one header row
      resizable: true,
      sortable: true,
    })),
    {
      colId: 'actions', headerName: '', width: 84, minWidth: 84, maxWidth: 84, pinned: 'right',
      headerComponent: () => (
        <button type="button" onClick={() => setShowAddRow(true)} aria-label="Add Trial Balance row" title="Add a row"
          className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-300 text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
          <Plus size={14} aria-hidden="true" />
        </button>
      ),
      cellRenderer: (p) => {
        if (!p.data || !activeTB?.id) return ''
        const code = p.data.ledger_code || p.data.name
        return (
          <div className="flex h-full items-center justify-center gap-2">
            {code && <RemarkCell
              tbId={activeTB.id} scope="tb" scopeKey={code}
              initialValue={getRemark('tb', code)}
              onSaved={onRemarkSaved}
              label={p.data.name || code}
              compact
            />}
            <button
              onClick={() => setRowToDelete(p.data)}
              title="Delete this row"
              aria-label={`Delete ${p.data.name || 'row'}`}
              className="text-red-600 hover:text-red-800 text-sm rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </div>
        )
      },
      sortable: false, filter: false, resizable: false,
    },
  ]

  const fmt = (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  // The Trial Balance as uploaded is shown here. Adjustments typed on the Mapped TB revise the
  // closing balance everywhere else (statements, notes, ratios, checks).
  const adjustedCount = rows.filter(r => r.adj_debit != null || r.adj_credit != null).length
  // T-103: which of them the Stock tab posted (its own rows and the stock ledger it moves out) - from the database's
  // own rule (shared/stockLedgers.js), via the Adjustment summary.
  const [adjSummary, setAdjSummary] = useState(null)
  useEffect(() => {
    let live = true
    setAdjSummary(null)
    if (activeTB?.id && adjustedCount > 0) {
      Promise.resolve(fsgApi?.getAdjustmentSummary(activeTB.id)).then(s => { if (live) setAdjSummary(s || null) }).catch(() => {})
    }
    return () => { live = false }
  }, [activeTB?.id, adjustedCount])
  const stockCount = adjSummary?.stock_rows_adjusted ?? 0
  const typedCount = adjSummary ? adjSummary.rows_adjusted : adjustedCount
  const hasAdjustments = adjustedCount > 0
  const movement = totals.closing_balance - totals.revised_closing

  return (
    <div className={`flex h-full gap-2 ${embedded ? '' : 'p-4'}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
      {searchSlot ? createPortal(
        <>
          <input
            type="text"
            placeholder="Search trial balance…"
            aria-label="Search trial balance"
            value={quickFilter}
            onChange={e => setQuickFilter(e.target.value)}
            className="h-8 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-500 focus:ring-2 focus:ring-brand focus:outline-none"
          />
          {quickFilter && (
            <button onClick={() => setQuickFilter('')} aria-label="Clear trial balance search" className="fsr-keep text-sm text-slate-500 hover:text-slate-800">✕</button>
          )}
        </>, searchSlot) : (
        <div className="ml-auto flex shrink-0 items-center gap-2">
        <>
          <input
            type="text"
            placeholder="Search trial balance…"
            aria-label="Search trial balance"
            value={quickFilter}
            onChange={e => setQuickFilter(e.target.value)}
            className="h-8 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-500 focus:ring-2 focus:ring-brand focus:outline-none"
          />
          {quickFilter && (
            <button onClick={() => setQuickFilter('')} aria-label="Clear trial balance search" className="fsr-keep text-sm text-slate-500 hover:text-slate-800">✕</button>
          )}
        </>
        </div>
      )}

      {!activeTB && (
        <div className="text-amber-600 text-sm bg-amber-50 border border-amber-200 rounded px-3 py-2">
          No Trial Balance selected — use Upload Trial Balance above to upload one, or pick one from the Trial Balance list.
        </div>
      )}

      {error && <div className="text-red-500 text-sm bg-red-50 border border-red-200 rounded px-3 py-2">{error}</div>}

      {/* Figures of the Trial Balance: five tiles and one verdict. Opening and Closing are the net of every ledger (nil when it balances),
          shown with Dr / Cr; the verdict says in one place whether the Trial Balance balances. */}
      {rows.length > 0 && (() => {
        const sideOf = (n) => (Math.abs(n) < 0.005 ? '0.00' : `${fmt(Math.abs(n))} ${n < 0 ? 'Dr' : 'Cr'}`)
        const drCrDiff = Math.abs(totals.debit - totals.credit)
        const balanced = drCrDiff < 0.005 && Math.abs(totals.opening_balance) < 0.005 && Math.abs(totals.closing_balance) < 0.005
        const off = Math.max(drCrDiff, Math.abs(totals.opening_balance), Math.abs(totals.closing_balance))
        const tiles = [
          { label: 'Ledgers', value: rows.length.toLocaleString('en-IN'), bar: 'bg-slate-400' },
          { label: 'Opening Balance', value: sideOf(totals.opening_balance), bar: 'bg-blue-500', hint: 'Net of the opening balances of all ledgers (nil in a balanced Trial Balance).' },
          { label: 'Total Debit', value: fmt(totals.debit), bar: 'bg-amber-500' },
          { label: 'Total Credit', value: fmt(totals.credit), bar: 'bg-sky-500' },
          // One Closing Balance tile: with adjustments it is the revised figure the statements use, otherwise the closing as imported.
          { label: 'Closing Balance', value: sideOf(hasAdjustments ? totals.revised_closing : totals.closing_balance), bar: 'bg-violet-500',
            hint: hasAdjustments ? 'After the Adjustments and the Stock tab entries - the figure the statements use.' : 'Net of the closing balances of all ledgers (nil in a balanced Trial Balance).' },
        ]
        return (
          <div className="grid shrink-0 gap-2 grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.5fr)]" data-testid="tb-checks" aria-label="Trial Balance figures" role="group">
            {tiles.map(t => (
              <div key={t.label} title={t.hint || undefined} className="relative min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white px-3 pb-1.5 pt-2">
                <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-0.5 ${t.bar}`} />
                <div className="text-[11px] font-medium text-slate-600">{t.label}</div>
                <div className="truncate text-sm font-semibold tabular-nums text-slate-900">{t.value}</div>
              </div>
            ))}
          </div>
        )
      })()}

      {/* Grid */}
      <div className="flex min-h-0 flex-1 gap-2">
      <div ref={gridContainerRef} className="min-w-0 flex-1 ag-theme-alpine fsg-neutral-tb-grid fsg-tb-table overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" data-testid="actual-tb-grid">
        {loading ? (
          <div className="flex items-center justify-center h-full text-gray-400">Loading…</div>
        ) : !activeTB ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-2">
            <svg className="w-12 h-12 text-blue-100" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <p className="text-sm">Upload a Trial Balance to view data here</p>
          </div>
        ) : (
          <AgGridReact
            ref={gridRef}
            rowData={rows}
            columnDefs={colDefs}
            onFirstDataRendered={refreshAmountHeaders}
            onColumnResized={refreshAmountHeaders}
            onDisplayedColumnsChanged={refreshAmountHeaders}
            onSortChanged={refreshAmountHeaders}
            onFilterChanged={refreshAmountHeaders}
            quickFilterText={quickFilter}
            includeHiddenColumnsInQuickFilter={true}
            onRowClicked={(e) => { if (!e.data || e.event?.target?.closest?.('button')) return; setDetailRow(e.data) }}
            pagination={true}
            paginationPageSize={100}
            suppressMovableColumns={false}
            defaultColDef={{ resizable: true, sortable: true, filter: true, floatingFilter: false }}
            rowHeight={34}
            headerHeight={40}
            rowClass="tb-row"
            suppressCellFocus={true}
            tooltipShowDelay={300}
          />
        )}
      </div>
      </div>
      </div>
      {detailRow && activeTB && (
        <LedgerDrawer
          row={detailRow} activeTB={activeTB}
          remark={getRemark('tb', detailRow.ledger_code || detailRow.name)}
          onRemarkSaved={onRemarkSaved}
          onClose={() => setDetailRow(null)}
          onDelete={() => setRowToDelete(detailRow)}
        />
      )}

      {/* Add Row modal */}
      {showAddRow && (
        <div className="modal-backdrop" onClick={() => setShowAddRow(false)}>
          <div className="modal-box max-w-lg" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-blue-900">Add Manual Row</h2>
              <button onClick={() => setShowAddRow(false)} className="text-gray-400 hover:text-gray-600 text-xl">&times;</button>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="col-span-2">
                <label className="block text-xs text-gray-500 mb-1">Ledger Name *</label>
                <input type="text" value={addRowData.name} onChange={e => setAddRowData(p => ({ ...p, name: e.target.value }))}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:ring-2 focus:ring-blue-400 focus:outline-none" autoFocus />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Ledger Code</label>
                <input type="text" value={addRowData.ledger_code} onChange={e => setAddRowData(p => ({ ...p, ledger_code: e.target.value }))}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:ring-2 focus:ring-blue-400 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Opening Balance</label>
                <input type="number" step="0.01" value={addRowData.opening_balance} onChange={e => setAddRowData(p => ({ ...p, opening_balance: e.target.value }))}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-right font-mono focus:ring-2 focus:ring-blue-400 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Debit</label>
                <input type="number" step="0.01" value={addRowData.debit} onChange={e => setAddRowData(p => ({ ...p, debit: e.target.value }))}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-right font-mono focus:ring-2 focus:ring-blue-400 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Credit</label>
                <input type="number" step="0.01" value={addRowData.credit} onChange={e => setAddRowData(p => ({ ...p, credit: e.target.value }))}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-right font-mono focus:ring-2 focus:ring-blue-400 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Closing Balance</label>
                <input type="number" step="0.01" value={addRowData.closing_balance} onChange={e => setAddRowData(p => ({ ...p, closing_balance: e.target.value }))}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm text-right font-mono focus:ring-2 focus:ring-blue-400 focus:outline-none" />
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowAddRow(false)} className="flex-1 py-2 border border-gray-300 text-gray-600 rounded text-sm hover:bg-gray-50 transition">Cancel</button>
              <button onClick={handleInsertRow} disabled={!addRowData.name} className="flex-1 py-2 text-white rounded text-sm font-medium hover:opacity-90 disabled:opacity-40 transition" style={{ background: 'var(--color-primary)' }}>
                Add Row
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete row confirmation */}
      {rowToDelete && (
        <div className="modal-backdrop" onClick={() => setRowToDelete(null)}>
          <div className="modal-box max-w-sm" onClick={e => e.stopPropagation()}>
            <h2 className="text-base font-bold text-red-700 mb-2">Delete Row?</h2>
            <p className="text-sm text-gray-600 mb-3">This will permanently delete this row from the Trial Balance:</p>
            <div className="bg-gray-50 border border-gray-200 rounded px-3 py-2 mb-4 text-sm space-y-0.5">
              <div><span className="text-gray-500">Name:</span> <span className="font-semibold">{rowToDelete.name}</span></div>
              <div><span className="text-gray-500">Opening:</span> {numFmt({ value: rowToDelete.opening_balance })}</div>
              <div><span className="text-gray-500">Closing:</span> {numFmt({ value: rowToDelete.closing_balance })}</div>
            </div>
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 mb-4">This action cannot be undone.</p>
            <div className="flex gap-2">
              <button onClick={() => setRowToDelete(null)} className="flex-1 py-2 border border-gray-300 text-gray-600 rounded text-sm hover:bg-gray-50 transition">Cancel</button>
              <button onClick={handleDeleteRow} disabled={deletingRow} className="flex-1 py-2 bg-red-600 text-white rounded text-sm font-medium hover:bg-red-700 disabled:opacity-40 transition">
                {deletingRow ? 'Deleting…' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
