import React, { useState, useEffect, useRef } from 'react'
import { AgGridReact } from 'ag-grid-react'
import 'ag-grid-community/styles/ag-grid.css'
import 'ag-grid-community/styles/ag-theme-alpine.css'
import RemarkCell, { useRemarks } from '../shared/RemarkCell'
import { fsgApi } from '../../api.js'
import { Plus, Trash2 } from 'lucide-react'
import { tbPeriodLabel } from '../../utils/tbPeriod.js'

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
  { field: 'trail_balance',     headerName: 'Trail Balance',   width: 130, type: 'numericColumn', valueFormatter: numFmt },
  { field: 'parent',            headerName: 'Parent',          width: 200 },
  { field: 'group_parent',      headerName: 'Group.$Parent',   width: 200 },
  { field: 'group_parent_1',    headerName: 'Group.$Parent.1', width: 200 },
  { field: 'group_parent_2',    headerName: 'Group.$Parent.2', width: 200 },
  { field: 'group_parent_3',    headerName: 'Group.$Parent.3', width: 200 },
  { field: 'group_parent_4',    headerName: 'Group.$Parent.4', width: 180 },
  { field: 'group_parent_5',    headerName: 'Group.$Parent.5', width: 180 },
  { field: 'group_parent_6',    headerName: 'Group.$Parent.6', width: 180 },
  { field: 'group_parent_7',    headerName: 'Group.$Parent.7', width: 180 },
  { field: 'group_parent_8',    headerName: 'Group.$Parent.8', width: 180 },
  { field: 'upload_nature',     headerName: 'Nature of Upload', width: 140 },
]

function numFmt(p) {
  if (p.value === null || p.value === undefined) return ''
  return Number(p.value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

const NUM_FIELDS = ['opening_balance','debit','credit','closing_balance','trail_balance']
const KEY_FIELDS = ['name', 'opening_balance', 'debit', 'credit', 'closing_balance']
const SHORT_HEADERS = { opening_balance: 'OB', debit: 'Dr', credit: 'Cr', closing_balance: 'CB' }

// `embedded` (T-088): drawn inside Upload Trial Balance, which supplies the padding.
export default function ActualTBTable({ entity, activeTB, embedded = false }) {
  const [rows, setRows]             = useState([])
  const [loading, setLoading]       = useState(false)
  const [quickFilter, setQuickFilter] = useState('')
  const [showAll, setShowAll] = useState(false)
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
      hide: !showAll && !KEY_FIELDS.includes(c.field),
      pinned: showAll ? c.pinned : null,
      flex: !showAll ? (c.field === 'name' ? 2 : 1) : 0,
      minWidth: c.field === 'name' ? 180 : 120,
      ...(SHORT_HEADERS[c.field] ? { headerValueGetter: amountHeader } : {}),
      ...(c.field === 'period' ? {
        valueGetter: p => tbPeriodLabel(String(p.data?.period || '').trim() || activeTB?.period) || 'Not recorded',
        getQuickFilterText: p => `${p.value || ''} ${p.data?.period || ''} ${activeTB?.period || ''}`,
      } : {}),
      ...(c.field === 'branch' ? { valueGetter: p => p.data?.branch || activeTB?.branch_name || '' } : {}),
      filter: NUM_FIELDS.includes(c.field) ? 'agNumberColumnFilter' : 'agTextColumnFilter',
      floatingFilter: true,
      resizable: true,
      sortable: true,
    })),
    {
      colId: 'actions', headerName: '', width: 84, minWidth: 84, maxWidth: 84, pinned: 'right',
      headerComponent: () => (
        <button type="button" onClick={() => setShowAddRow(true)} aria-label="Add Trial Balance row" title="Add a row"
          className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-300 text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-800">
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
              className="text-red-600 hover:text-red-800 text-sm rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-800"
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
    <div className={`flex flex-col h-full gap-3 ${embedded ? '' : 'p-4'}`}>
      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap shrink-0">
        {activeTB && (
          <button
            onClick={() => setShowAll(value => !value)}
            aria-pressed={showAll}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-700 text-sm rounded-lg hover:bg-slate-50 transition font-medium"
            title={showAll ? 'Show the key Trial Balance fields' : 'Show every imported field, including Period and Branch'}
          >
            {showAll ? 'Show key fields' : 'Show all'}
          </button>
        )}

        {/* Global search */}
        <div className="ml-auto flex items-center gap-2">
          <input
            type="text"
            placeholder="Search trial balance..."
            aria-label="Search trial balance"
            value={quickFilter}
            onChange={e => setQuickFilter(e.target.value)}
            className="border border-slate-300 rounded-lg px-3 py-1.5 text-sm w-56 focus:ring-2 focus:ring-rose-800 focus:outline-none"
          />
          {quickFilter && (
            <button onClick={() => setQuickFilter('')} aria-label="Clear trial balance search" className="text-slate-500 hover:text-slate-800 text-sm rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-800">✕</button>
          )}
        </div>
      </div>

      {!activeTB && (
        <div className="text-amber-600 text-sm bg-amber-50 border border-amber-200 rounded px-3 py-2">
          No Trial Balance selected — go to Trial Balance → Upload TB to upload or select one.
        </div>
      )}

      {error && <div className="text-red-500 text-sm bg-red-50 border border-red-200 rounded px-3 py-2">{error}</div>}

      {hasAdjustments && (
        <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded px-3 py-2 shrink-0">
          This is the Trial Balance <strong>as uploaded</strong>.
          {stockCount > 0 && <> {stockCount} ledger{stockCount === 1 ? ' carries' : 's carry'} Stock tab entries (the stock movement Tally works out internally).</>}
          {' '}{typedCount} ledger{typedCount === 1 ? ' carries' : 's carry'} adjustments typed on the Mapped TB.
          {' '}The Balance Sheet, P&amp;L, notes and ratios use the revised closing balances (Mapped TB → Revised Clos Bal, Ledger Status "Updated").
        </div>
      )}

      {/* Summary totals */}
      {rows.length > 0 && (
        <div className="flex gap-3 shrink-0">
          {[
            { label: 'Opening Balance', value: totals.opening_balance },
            { label: 'Total Debit',     value: totals.debit },
            { label: 'Total Credit',    value: totals.credit },
            { label: hasAdjustments ? 'Closing Balance (as uploaded)' : 'Closing Balance', value: totals.closing_balance,
              hint: hasAdjustments && stockCount > 0 && Math.abs(movement) >= 0.005
                ? `The difference as uploaded includes ${fmt(Math.abs(movement))} taken in by the Adjustments - with Stock tab entries, the change in inventories Tally works out internally.`
                : '' },
            ...(hasAdjustments ? [{ label: 'Closing Balance (after adjustments)', value: totals.revised_closing,
              hint: 'Revised closing balance: as uploaded, plus the Adjustments typed on the Mapped TB and the Stock tab entries - the figures the statements use.' }] : []),
          ].map(({ label, value, hint }) => (
            <div key={label} title={hint || undefined} className="summary-card flex-1 min-w-0 !border-slate-200 !rounded-xl !text-left">
              <div className="text-xs text-gray-500">{label}</div>
              <div className={`text-sm font-semibold tabular-nums mt-0.5 ${value < 0 ? 'text-red-600' : 'text-slate-900'}`}>
                {fmt(value)}
              </div>
            </div>
          ))}
          <div className="summary-card flex-1 min-w-0 !border-slate-200 !rounded-xl !text-left">
            <div className="text-xs text-gray-500">Total Rows</div>
            <div className="text-sm font-semibold tabular-nums mt-0.5 text-slate-900">{rows.length.toLocaleString()}</div>
          </div>
        </div>
      )}

      {/* Grid */}
      <div ref={gridContainerRef} className="flex-1 min-h-0 ag-theme-alpine fsg-neutral-tb-grid overflow-hidden rounded-xl border border-slate-200" data-testid="actual-tb-grid">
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
            pagination={true}
            paginationPageSize={100}
            suppressMovableColumns={false}
            defaultColDef={{ resizable: true, sortable: true, filter: true, floatingFilter: true }}
            rowHeight={28}
            headerHeight={36}
            floatingFiltersHeight={32}
            suppressCellFocus={false}
            tooltipShowDelay={300}
          />
        )}
      </div>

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
