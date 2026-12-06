import { confirmDialog, tellDialog } from '../shared/FsgDialog'
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { AgGridReact } from 'ag-grid-react'
import OverrideModal from './OverrideModal'
import RequiredMark from '../shared/RequiredMark'
import { ALIE_LABEL, ALIE_ORDER, alieOfRow, levelState, mapping1Options } from '../../utils/mappingLevels'
import ConflictModal from './ConflictModal'
import DiscrepancyModal from './DiscrepancyModal'
import BulkOverrideModal from './BulkOverrideModal'
import TBContextBar from '../shared/TBContextBar'
import FsrMenu, { Chevron, MENU_BUTTON } from '../shared/FsrMenu'
import { DENOMINATIONS as VERA_DENOMINATIONS } from '../../hooks/useFinancials'
import RemarkCell, { useRemarks } from '../shared/RemarkCell'
import LockBanner from '../shared/LockBanner'
import { exportMappedRemarksExcel } from './remarksExport'
import AJEDialog from './AJEDialog'
import AJERegister from './AJERegister'
import { useEngagement } from '@/contexts/EngagementContext'
import { fsAdjustmentEngagementId } from '@/lib/reportEvidence'
import { ajeApi } from '../../ajeApi.js'
import { ledgerEffects, ajeTagText } from '../../utils/aje.js'
import { tbDisplayName } from '../../utils/tbVersions'
import { mergeMappingEdit } from '../../utils/mappingEdit'
import { agAmountFilter, AMOUNT_FILTER_HELP } from '../../utils/amountFilter'
import LoadingNote from '../shared/LoadingNote'
import { fsgApi } from '../../api.js'

// ── Constants ─────────────────────────────────────────────────────────────────
const STATUS_LABEL = {
  auto_high:     'Auto — High',
  auto_medium:   'Auto — Medium',
  auto_low:      'Auto — Low',
  unmapped:      'Unmapped',
  conflict:      'Conflict',
  discrepancy:   'Discrepancy',
  user_approved: 'Approved',
  user_override: 'Overridden',
  needs_review:  'Needs Review',
  not_required:  'Mapping not required',
}

// T-120: nil opening and nil closing balance (with or without entries during the year), not adjusted, not added by
// hand - the same test as electron/fsg/shared/nilLedger.js. Such a ledger moves no figure; one the rules could not
// categorise is "Mapping not required".
const isNilBalanceLedger = (r) => {
  const nil = (v) => Math.abs(parseFloat(v) || 0) < 0.005
  if (!r || !nil(r.opening_balance) || !nil(r.closing_balance)) return false
  if (r.adj_debit != null || r.adj_credit != null) return false
  const nature = r.upload_nature || ''
  return !(nature === 'Manual Ledger' || nature.startsWith('Stock Entry') || nature === 'Opening Stock (Manual)')
}

const ROW_CLASS = {
  auto_high:     'row-high',
  auto_medium:   'row-medium',
  auto_low:      'row-low',
  unmapped:      'row-unmapped',
  conflict:      'row-conflict',
  discrepancy:   'row-discrepancy',
  user_approved: 'row-approved',
  user_override: 'row-approved',
  needs_review:  'row-review',
}

// Number format options (alias for DENOMINATIONS imported at top)
const NUM_FORMATS = VERA_DENOMINATIONS

let _numFormatKey = 'as_is'
function setNumFormatKey(k) { _numFormatKey = k }

// The Mapped TB opens with the ledger, the closing balance as imported, the Adjustments, the revised
// closing balance and Status / Actions (plus the tick box). Every other column is one click away in
// "Columns"; what is picked there is remembered, and "Default view" brings this one back.
// The four views of the screen. Mapping and Adjustments are fixed column sets; Remarks is its own read-only grid; Custom is the
// list picked under Display > Columns (picking a column by hand while in Mapping or Adjustments switches to Custom).
export const VIEWS = ['Mapping', 'Adjustments', 'Remarks', 'Custom']
const VIEW_STORAGE_KEY = 'fsg-mappedtb-view'
const MAPPING_VIEW_COLS = ['name', 'clos_bal_debit', 'clos_bal_credit', 'mapping1', 'mapping2', 'mapping3', 'location', 'status']
const ADJUSTMENTS_VIEW_COLS = ['name', 'clos_bal_debit', 'clos_bal_credit', 'adj_debit', 'adj_credit', 'rev_clos_debit', 'rev_clos_credit', 'ledger_status', 'status']
function loadView() {
  try { const v = localStorage.getItem(VIEW_STORAGE_KEY); if (VIEWS.includes(v)) return v } catch { /* storage not available */ }
  return 'Mapping'
}
const DEFAULT_VISIBLE_COLS = ['name', 'clos_bal_debit', 'clos_bal_credit', 'adj_debit', 'adj_credit', 'rev_clos_debit', 'rev_clos_credit', 'ledger_status', 'status']
const COLS_STORAGE_KEY = 'fsg-mappedtb-columns'
// Columns holding amounts: each is sized to its own figures (the ledger name takes the width that is left).
const AMOUNT_COL_IDS = ['opening_balance', 'debit', 'credit', 'closing_balance', 'py_closing_balance', 'opn_bal_debit', 'opn_bal_credit',
  'clos_bal_debit', 'clos_bal_credit', 'adj_debit', 'adj_credit', 'rev_clos_debit', 'rev_clos_credit']
function loadVisibleCols() {
  try {
    const saved = JSON.parse(localStorage.getItem(COLS_STORAGE_KEY) || 'null')
    if (Array.isArray(saved) && saved.length) {
      // T-103: a column picked before Ledger Status existed gets it once; hiding it afterwards is remembered.
      if (!saved.includes('ledger_status') && !localStorage.getItem(COLS_STORAGE_KEY + ':ledger_status')) {
        saved.push('ledger_status')
        localStorage.setItem(COLS_STORAGE_KEY + ':ledger_status', '1')
      }
      return new Set(saved)
    }
  } catch { /* storage not available - open with the default view */ }
  return new Set(DEFAULT_VISIBLE_COLS)
}

// Adjustment amount as a number (0 when blank); keepNull returns null when blank.
function adjAmt(v, keepNull = false) {
  if (v === null || v === undefined || v === '') return keepNull ? null : 0
  const n = parseFloat(v)
  return Number.isFinite(n) ? n : (keepNull ? null : 0)
}

// Closing balance as imported / as revised by the Adjustments. Balances are stored Cr positive,
// Dr negative; the revised one (what every statement reads) is imported + Adj (Credit) - Adj (Debit),
// kept exact by the database. A ledger never adjusted has no separate imported figure.
const importedOf = (r) => parseFloat(r.imported_closing_balance ?? r.closing_balance ?? 0) || 0
const revisedOf = (r) => parseFloat(r.closing_balance ?? 0) || 0
// Rows the Stock tab owns - never adjusted here.
const STOCK_TAB_ROWS = ['Stock Entry', 'Stock Entry PY', 'Opening Stock (Manual)']
// T-103 (owner, 1 December 2026): Ledger Status - "Trial Balance" for a ledger as originally pulled, "Updated" for one
// changed after the import: an Adjustment (typed here, or posted by the Stock tab - its own rows and the stock ledger
// whose closing it moves out), or a ledger added after the import. Separate from Status, which is the mapping status.
const ADDED_AFTER_IMPORT = ['Stock Entry', 'Stock Entry PY', 'Opening Stock (Manual)', 'Manual Ledger', 'Journal Passed Manually']
function ledgerStatusOf(r) {
  if (!r || r._isTotal) return ''
  if (STOCK_TAB_ROWS.includes(r.upload_nature)) return { status: 'Updated', why: 'Posted by the Opening & Closing Stock tab' }
  if (ADDED_AFTER_IMPORT.includes(r.upload_nature)) return { status: 'Updated', why: 'Added after the import (' + r.upload_nature + ')' }
  if (adjAmt(r.adj_debit) !== 0 || adjAmt(r.adj_credit) !== 0) return { status: 'Updated', why: 'Carries an Adjustment (Revised Closing Balance differs from the Trial Balance)' }
  return { status: 'Trial Balance', why: 'As pulled from the Trial Balance' }
}
const inr = (n) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function numFmt(p) {
  if (p.value === null || p.value === undefined) return ''
  const fmt = NUM_FORMATS[_numFormatKey] || NUM_FORMATS['as_is']
  const val = Number(p.value) / fmt.divisor
  return val.toLocaleString('en-IN', { minimumFractionDigits: fmt.decimals, maximumFractionDigits: fmt.decimals })
}

// ── Location map builder ──────────────────────────────────────────────────────
// Mirrors the note-assignment logic in useFinancials to compute per-row location.
// Returns Map<rowId, locationAbbr string>
function buildLocationMap(rows) {
  const BUCKETS   = ['EQUITY AND LIABILITIES', 'ASSETS', 'Income', 'Expenses']
  const BS_BUCKETS = new Set(['EQUITY AND LIABILITIES', 'ASSETS'])
  const PL_BUCKETS = new Set(['Income', 'Expenses'])

  // Collect ordered unique keys per bucket
  const l2NoteMap  = new Map() // key `${alie}|${l1}|${l2}` → noteNum  (BS items, by level2)
  const l1NoteMap  = new Map() // key `${alie}|${l1}` → noteNum          (PL items, by level1)

  let noteNum = 1

  // BS: note per unique level2 (E&L first, then Assets)
  for (const alie of ['EQUITY AND LIABILITIES', 'ASSETS']) {
    const seenL2 = new Set()
    for (const row of rows) {
      if ((row.alie || '') !== alie) continue
      const l1  = row.level1 || 'Uncategorised'
      const l2  = row.mapping2_resultant || row.level2 || ''
      if (!l2) continue
      const key = `${alie}|${l1}|${l2}`
      if (!seenL2.has(key)) { seenL2.add(key); l2NoteMap.set(key, noteNum++) }
    }
  }

  // PL: note per unique level1 (Income first, then Expenses)
  for (const alie of ['Income', 'Expenses']) {
    const seenL1 = new Set()
    for (const row of rows) {
      if ((row.alie || '') !== alie) continue
      const l1  = row.level1 || 'Uncategorised'
      const key = `${alie}|${l1}`
      if (!seenL1.has(key)) { seenL1.add(key); l1NoteMap.set(key, noteNum++) }
    }
  }

  const locMap = new Map()
  for (const row of rows) {
    const alie = row.alie || ''
    const l1   = row.level1 || 'Uncategorised'
    const l2   = row.mapping2_resultant || row.level2 || ''
    let   loc  = '—'

    if (alie === 'EQUITY AND LIABILITIES') {
      const n = l2NoteMap.get(`${alie}|${l1}|${l2}`)
      loc = n ? `BS·E&L N${n}` : 'BS·E&L'
    } else if (alie === 'ASSETS') {
      const n = l2NoteMap.get(`${alie}|${l1}|${l2}`)
      loc = n ? `BS·Ast N${n}` : 'BS·Ast'
    } else if (alie === 'Income') {
      const n = l1NoteMap.get(`${alie}|${l1}`)
      loc = n ? `P&L·Inc N${n}` : 'P&L·Inc'
    } else if (alie === 'Expenses') {
      const n = l1NoteMap.get(`${alie}|${l1}`)
      loc = n ? `P&L·Exp N${n}` : 'P&L·Exp'
    }

    locMap.set(row.id, loc)
  }
  return locMap
}

// ── Tags: one colour system, never colour alone (each carries a word or a symbol) ──────────────────────────────────────
// In the Status column a state tag replaces the confidence tag, so a Conflict row shows Conflict only.
const STATE_TAG = {
  auto_high:     { label: '● High',       cls: 'bg-green-100 text-green-900' },
  auto_medium:   { label: '● Medium',     cls: 'bg-amber-100 text-amber-900' },
  auto_low:      { label: '● Low',        cls: 'bg-orange-100 text-orange-900' },
  conflict:      { label: '◆ Conflict',   cls: 'bg-violet-100 text-violet-900' },
  discrepancy:   { label: 'Discrepancy',  cls: 'bg-amber-200 text-amber-900' },
  unmapped:      { label: 'Unmapped',     cls: 'bg-red-100 text-red-900' },
  needs_review:  { label: 'Needs review', cls: 'bg-slate-200 text-slate-800' },
  user_approved: { label: '✓ Approved',   cls: 'bg-blue-100 text-blue-900' },
  user_override: { label: '✓ Approved',   cls: 'bg-blue-100 text-blue-900' },
  not_required:  { label: 'Not required', cls: 'bg-slate-100 text-slate-600' },
}
const TAG_BASE = 'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold'
function StatusBadge({ status }) {
  const t = STATE_TAG[status] || { label: STATUS_LABEL[status] || status, cls: 'bg-slate-100 text-slate-700' }
  return <span className={TAG_BASE + ' ' + t.cls}>{t.label}</span>
}
// Where the ledger lands: Balance Sheet or Profit and Loss, with its note number.
function LocationTag({ value }) {
  const v = value || '—'
  const cls = v.startsWith('BS') ? 'bg-blue-100 text-blue-900' : v.startsWith('P&L') ? 'bg-green-100 text-green-900' : ''
  return cls ? <span className={TAG_BASE + ' ' + cls}>{v}</span> : <span className="text-xs text-slate-500">{v}</span>
}
const isApprovedStatus = (st) => st === 'user_approved' || st === 'user_override'

// One contextual button per row - Resolve for a conflict, Review for a discrepancy, Override for an unmapped or an approved row,
// Approve for the rest - and a ⋯ menu for the rest (Override, Add remark, Remove for a ledger added by hand).
function RowActions({ r, onResolve, onReview, onApprove, onOverride, onAddRemark, onRemove }) {
  const approved = isApprovedStatus(r.status)
  const primary = r.status === 'conflict' ? { label: 'Resolve', cls: 'border-violet-700 bg-violet-700 text-white hover:bg-violet-800', onClick: onResolve }
    : r.status === 'discrepancy' ? { label: 'Review', cls: 'border-amber-700 bg-amber-700 text-white hover:bg-amber-800', onClick: onReview }
    : (approved || r.status === 'unmapped') ? { label: 'Override', cls: 'border-blue-300 bg-white text-blue-700 hover:bg-blue-50', onClick: onOverride }
    : { label: 'Approve', cls: 'border-green-700 bg-green-700 text-white hover:bg-green-800', onClick: onApprove }
  return (
    <div className="flex h-full items-center gap-1">
      <button type="button" onClick={primary.onClick} data-row-action={primary.label}
        className={'fsr-keep h-6 rounded-md border px-2.5 text-xs font-semibold ' + primary.cls}>{primary.label}</button>
      <FsrMenu ariaLabel={'Row menu for ' + (r.name || 'ledger')} label="⋯" chevron={false} align="right" width={200}
        buttonClassName="fsr-keep inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-300 bg-white text-xs text-slate-800 hover:bg-slate-50"
        items={[
          { key: 'row-override', label: 'Override…', onClick: onOverride },
          { key: 'row-remark', label: 'Add remark…', onClick: onAddRemark },
          ...(onRemove ? [{ divider: true, key: 'row-d' }, { key: 'row-remove', label: 'Remove ledger', danger: true, onClick: onRemove }] : []),
        ]} />
    </div>
  )
}

// ── Slash-option helper ──────────────────────────────────────────────────────
function parseSlashOptions(val) {
  if (!val) return null
  if (val.includes('/')) return val.split('/').map(s => s.trim()).filter(Boolean)
  return null
}

// ── Main component ────────────────────────────────────────────────────────────
export default function MappedTB({ entity, activeTB, prevTB, onPrevTBChange, activeRsId, numFormat: propNumFormat, onNumFormatChange, onOpenMappingRules,
  entityPeriods = [], currentEntityPeriodId = null, onPeriodChange, onOpenTB, onUseAsPrevious, initialView, branchBar }) {
  // T-141: the open assignment, whose Evidence Vault holds the support of an adjustment entry.
  const { currentEngagement } = useEngagement()
  const [rows, setRows]               = useState([])
  const [adjTick, setAdjTick]         = useState(0)   // bumps when an Adjustment is typed, to refresh the pinned totals
  const [adjSummary, setAdjSummary]   = useState(null) // what the Adjustments do to the Trial Balance (mappedTB:adjustmentSummary)
  const [adjNotice, setAdjNotice]     = useState('')
  const [prevRowMap, setPrevRowMap]   = useState(new Map())
  const [loading, setLoading]         = useState(false)
  const [running, setRunning]         = useState(false)
  const [summary, setSummary]         = useState(null)
  const [quickFilter, setQuickFilter] = useState('')
  // Filters: a confidence (All / High / Medium / Low) and one state chip, combined. All counts count each ledger once.
  const [conf, setConf]               = useState('all')
  const [chip, setChip]               = useState(null)   // conflict | approved | aje | discrepancy | unmapped | needs_review
  const [view, setViewState]          = useState(loadView)
  const setView = useCallback((v) => { setViewState(v); try { localStorage.setItem(VIEW_STORAGE_KEY, v) } catch { /* not remembered */ } }, [])
  // The old key 'Mapped TB (Remarks)' arrives as initialView 'Remarks'.
  useEffect(() => { if (initialView && VIEWS.includes(initialView)) setView(initialView) }, [initialView, setView])
  // AJE (Year-End Adjustment Entries): { mode: 'new' | 'edit' | 'view', entry } while the dialog is open
  const [ajeDialog, setAjeDialog]     = useState(null)
  const [ajeRegisterOpen, setAjeRegisterOpen] = useState(false)
  const [ajeEntries, setAjeEntries]   = useState([])
  const [ajeLedgers, setAjeLedgers]   = useState([])   // every ledger of the Trial Balance, zero-balance ones too
  const [remarkRow, setRemarkRow]     = useState(null)   // the row whose remark dialog is open (row menu > Add remark)
  const [remarkData, setRemarkData]   = useState([])     // rows of the read-only Remarks view
  const [remarksLoading, setRemarksLoading] = useState(false)
  const [exportingRemarks, setExportingRemarks] = useState(false)
  const [selectedRows, setSelectedRows] = useState([])
  const [overrideRow, setOverrideRow]         = useState(null)
  const [addLedgerOpen, setAddLedgerOpen]     = useState(false)   // + Add Ledger (a ledger not in the imported Trial Balance)
  const [conflictRow, setConflictRow]         = useState(null)
  const [discrepancyRow, setDiscrepancyRow]   = useState(null)
  const [showBulkOverride, setShowBulkOverride] = useState(false)
  const [confirmClear, setConfirmClear]       = useState(false)
  const [clearing, setClearing]               = useState(false)
  const [downloading, setDownloading]         = useState(false)
  const [visibleCols, setVisibleCols]         = useState(loadVisibleCols)
  useEffect(() => { try { localStorage.setItem(COLS_STORAGE_KEY, JSON.stringify([...visibleCols])) } catch { /* not remembered */ } }, [visibleCols])
  const [amountWidths, setAmountWidths]     = useState({})   // width each amount column was fitted to (kept, so a re-render does not undo it)
  const [gridWidth, setGridWidth]           = useState(1400)
  // Rows are listed as the mapping run produced them; the last run's date shows in the Run menu.
  const [lastRun, setLastRun]                 = useState('')
  const [hideNil, setHideNil]                 = useState(false)   // T-120: every ledger is listed; this hides the nil-balance ones
  const [levelFormat, setLevelFormat]         = useState([])
  const numFormat = propNumFormat || 'as_is'
  const setNumFormat = onNumFormatChange || (() => {})
  // Remarks lookup (for TB remark column)
  const { get: getRemark, set: setRemark } = useRemarks(activeTB?.id)
  const onRemarkSaved = (scope, key, value) => setRemark(scope, key, value)
  // Sync module-level format key when prop changes
  useEffect(() => {
    setNumFormatKey(numFormat)
    gridRef.current?.api?.refreshCells({ force: true })
  }, [numFormat])
  const [error, setError]             = useState('')
  const gridRef   = useRef()
  const searchRef = useRef()

  // ── Add conflict row CSS to document once ────────────────────────────────
  useEffect(() => {
    const style = document.createElement('style')
    style.textContent = `
      .row-conflict { background: #f5f3ff !important; }
      .row-review   { background: #f9fafb !important; }
      .pinned-total-row { background: #eff6ff !important; font-weight: 700 !important; }
      .pinned-total-row .ag-cell { font-weight: 700 !important; color: #1e40af !important; }
      /* Compact grid: smaller type and tighter columns so the default columns fit one screen, headers wrap onto 2-3 lines */
      .mtb-compact { --ag-font-size: 10.5px; --ag-grid-size: 4px; --ag-cell-horizontal-padding: 6px; }
      .mtb-compact .ag-cell { font-size: 11.5px; }
      .mtb-compact .ag-header-cell, .mtb-compact .ag-header-group-cell { padding-left: 6px; padding-right: 6px; }
      .mtb-compact .ag-header-cell-text { white-space: normal; line-height: 1.2; font-size: 11px; }
      .mtb-compact .ag-floating-filter-input input { font-size: 11px; padding-left: 4px; padding-right: 4px; }
    `
    document.head.appendChild(style)
    return () => style.remove()
  }, [])

  // ── Keyboard shortcuts (only when no modal is open) ───────────────────────
  useEffect(() => {
    const noModalOpen = !overrideRow && !conflictRow && !discrepancyRow && !showBulkOverride && !confirmClear
    if (!noModalOpen) return

    const handler = (e) => {
      const tag = document.activeElement?.tagName
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'

      // Ctrl+R — Run Mapping
      if ((e.ctrlKey || e.metaKey) && e.key === 'r' && !e.altKey) {
        e.preventDefault()
        handleRunMapping()
        return
      }
      // Ctrl+F — Focus search
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      // Escape — clear search if focused, otherwise ignore
      if (e.key === 'Escape' && inInput) {
        setQuickFilter('')
        searchRef.current?.blur()
        return
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [overrideRow, conflictRow, discrepancyRow, showBulkOverride, confirmClear, activeTB, activeRsId])

  // ── Escape closes inline confirmClear ────────────────────────────────────
  useEffect(() => {
    if (!confirmClear) return
    const handler = (e) => { if (e.key === 'Escape') setConfirmClear(false) }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [confirmClear])

  const loadRows = useCallback(async (tbId) => {
    setLoading(true)
    try {
      const data = await fsgApi?.getMappedRows(tbId)
      setRows(data || [])
      setSelectedRows([])
    } catch (err) { setError(err.message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (activeTB?.id) loadRows(activeTB.id)
    else setRows([])
  }, [activeTB])

  // Previous Year ledger-level lookup for the "PY Closing Bal." column —
  // matched by ledger_code (falling back to name), an actual identity match
  // across the two TBs (same convention as buildPrevRowsByLedger in
  // useFinancials.js used for Annexures' per-ledger PY figures).
  useEffect(() => {
    if (!prevTB?.id) { setPrevRowMap(new Map()); return }
    fsgApi?.getMappedRows(prevTB.id).then(data => {
      const map = new Map()
      for (const r of (data || [])) {
        const key = (r.ledger_code || r.name || '').trim().toLowerCase()
        if (!key) continue
        map.set(key, (map.get(key) || 0) + parseFloat(r.closing_balance || 0))
      }
      setPrevRowMap(map)
    }).catch(() => setPrevRowMap(new Map()))
  }, [prevTB?.id])

  // Load LevelFormat for inline dropdown options
  useEffect(() => {
    if (!entity?.constitution) return
    fsgApi?.getLevelFormat(entity.constitution, activeRsId || null)
      .then(data => setLevelFormat(data || []))
      .catch(() => {})
  }, [entity?.constitution, activeRsId])

  // ── LevelFormat lookup helpers for inline dropdowns ───────────────────────
  const lfUnique = (arr) => [...new Set(arr.filter(Boolean))]
  const lfM2ByM1 = useMemo(() => {
    const map = {}
    for (const r of levelFormat) {
      if (!r.level1 || !r.level2) continue
      if (!map[r.level1]) map[r.level1] = new Set()
      const opts = parseSlashOptions(r.level2)
      if (opts) opts.forEach(o => map[r.level1].add(o)); else map[r.level1].add(r.level2)
    }
    return Object.fromEntries(Object.entries(map).map(([k, v]) => [k, [...v]]))
  }, [levelFormat])
  const lfM3ByM1M2 = useMemo(() => {
    const map = {}
    for (const r of levelFormat) {
      if (!r.level1 || !r.level2 || !r.level3) continue
      const key = `${r.level1}||${r.level2}`
      if (!map[key]) map[key] = new Set()
      // If the L3 cell holds slash-separated alternates (e.g.
      // "Due to MSME / Due to Creditors other than MSME" or
      // "Secured, considered good / Unsecured, considered good / Doubtful"),
      // expose each alternate as its own dropdown option — matching the way
      // Model Format renders these cells.
      const opts = parseSlashOptions(r.level3)
      if (opts) {
        for (const o of opts) map[key].add(o)
      } else {
        map[key].add(r.level3)
      }
    }
    return Object.fromEntries(Object.entries(map).map(([k, v]) => [k, [...v]]))
  }, [levelFormat])

  // ── Inline save helper (local update, no full reload) ──────────────────
  const inlineSaveMapping = useCallback(async (rowData, updates) => {
    // Fields the edit sets to null are cleared, not kept (utils/mappingEdit.js).
    const merged = mergeMappingEdit(rowData, updates)
    // Update locally first (instant UI feedback)
    setRows(prev => prev.map(r => r.id === rowData.id
      ? { ...r, ...merged, status: 'user_override', confidence: 'high' }
      : r
    ))
    // Save to DB in background
    try { await fsgApi?.overrideRow(rowData.id, merged) } catch {}
  }, [])

  // ── Apply mapping to all selected rows (bulk inline) ──────────────────────
  const applyToSelected = useCallback(async (updates) => {
    const sel = gridRef.current?.api?.getSelectedRows() || []
    if (sel.length === 0) return
    const ids = sel.map(r => r.id)
    // Update locally first
    setRows(prev => prev.map(r => ids.includes(r.id)
      ? { ...r, ...updates, status: 'user_override', confidence: 'high' }
      : r
    ))
    // Save to DB
    const payload = {
      alie: updates.alie || null,
      mapping1_resultant: updates.mapping1_resultant || null,
      mapping2_resultant: updates.mapping2_resultant || null,
      mapping3_resultant: updates.mapping3_resultant || null,
      level_format_id: updates.level_format_id || null,
      level4_value: updates.level4_value || null,
      level5_value: updates.level5_value || null,
      level6_value: updates.level6_value || null,
      level7_value: updates.level7_value || null,
      override_note: null,
    }
    try { await fsgApi?.overrideMany(ids, payload) } catch {}
  }, [])

  // ── AJE entries of this Trial Balance (none until the storage is connected) ──
  const loadAje = useCallback(async () => {
    if (!activeTB?.id || !ajeApi.available()) { setAjeEntries([]); return }
    try { setAjeEntries((await ajeApi.list(activeTB.id)) || []) } catch { setAjeEntries([]) }
  }, [activeTB?.id])
  useEffect(() => { loadAje() }, [loadAje])
  // The ledgers a line can be passed to: every ledger of the Trial Balance (a zero-balance ledger is not in the mapped rows).
  const openAjeDialog = async (mode, entry = null) => {
    if (activeTB?.id) {
      try {
        const tbRows = (await fsgApi?.getTBRows(activeTB.id)) || []
        const mapped = new Map(rows.map(r => [ledgerKeyOf(r), r]))
        const seen = new Set()
        const list = []
        for (const r of tbRows) {
          const key = ledgerKeyOf(r)
          if (!key || seen.has(key)) continue
          seen.add(key)
          const m = mapped.get(key)
          list.push({ key, name: r.name, code: r.ledger_code || '', tb_row_id: r.id, mapping2_resultant: m?.mapping2_resultant, mapping3_resultant: m?.mapping3_resultant, unmapped: !m })
        }
        setAjeLedgers(list.sort((a, b) => a.name.localeCompare(b.name)))
      } catch { setAjeLedgers([]) }
    }
    setAjeDialog({ mode, entry })
  }
  const openAjeByTag = (ref) => {
    const full = ajeEntries.find(e => e.id === ref.id)
    if (full) openAjeDialog('view', full)
  }
  const ajePeriod = entityPeriods.find(p => p.id === (activeTB?.entity_period_id ?? currentEntityPeriodId)) || null

  // ── Run mapping ───────────────────────────────────────────────────────────
  // T-120: every ledger of the Trial Balance is mapped, nil-balance ones too (they used to be left out by default,
  // with an "Include Zero Balance" re-run to bring them in). A nil-balance ledger the rules cannot categorise is
  // "Mapping not required" and blocks nothing; "Hide nil-balance ledgers" keeps the list short.
  const handleRunMapping = () => {
    if (!activeTB)    { setError('Load a Trial Balance first (Trial Balance screen).'); return }
    if (!activeRsId)  { setError('No mapping rule set selected (Mapping Rules tab).'); return }
    executeMapping()
  }

  const executeMapping = async () => {
    setRunning(true); setError('')
    try {
      const s = await fsgApi?.runMapping(activeTB.id, activeRsId, {})
      setSummary(s)
      setLastRun(new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-'))
      await loadRows(activeTB.id)
    } catch (err) { setError(err.message || 'Mapping failed.') }
    finally { setRunning(false) }
  }

  // ── Single approve ────────────────────────────────────────────────────────
  const handleApprove = async (rowData) => {
    await fsgApi?.approveRow(rowData.id)
    setRows(prev => prev.map(r => r.id === rowData.id ? { ...r, status: 'user_approved' } : r))
  }

  // ── Override save ─────────────────────────────────────────────────────────
  const handleOverrideSave = async (id, data) => {
    await fsgApi?.overrideRow(id, data)
    await loadRows(activeTB.id)
    setOverrideRow(null)
  }

  // ── Conflict resolve ──────────────────────────────────────────────────────
  // ── A ledger added at the end of the Trial Balance, and its removal ──────
  const handleAddLedgerSave = async (_id, data) => {
    await fsgApi.addManualLedger(activeTB.id, data)    // refused with a message (shown in the dialog) if anything is wrong
    setAddLedgerOpen(false)
    await loadRows(activeTB.id)
    await refreshAdjSummary()
  }
  const handleRemoveManualLedger = async (r) => {
    if (!(await confirmDialog('Remove this ledger?', `"${r.name}" and its adjustment will be removed, also from the Balance Sheet, Profit & Loss, Notes and Annexures.`, 'Remove'))) return
    try { await fsgApi.deleteManualLedger(r.id) }
    catch (e) { await tellDialog('The ledger could not be removed', String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')); return }
    await loadRows(activeTB.id)
    await refreshAdjSummary()
  }

  const handleConflictResolve = async (id, chosen) => {
    await fsgApi?.resolveConflict(id, chosen)
    await loadRows(activeTB.id)
    setConflictRow(null)
  }

  // ── Discrepancy resolve ───────────────────────────────────────────────────
  const handleDiscrepancyResolve = async (id, action, option) => {
    await fsgApi?.resolveDiscrepancy(id, action, option)
    await loadRows(activeTB.id)
    setDiscrepancyRow(null)
  }

  // ── Bulk actions ──────────────────────────────────────────────────────────
  const handleBulkApprove = async () => {
    const ids = selectedRows.map(r => r.id)
    await fsgApi?.approveMany(ids)
    await loadRows(activeTB.id)
  }

  const handleMarkReview = async () => {
    const ids = selectedRows.map(r => r.id)
    await fsgApi?.markReview(ids)
    await loadRows(activeTB.id)
  }

  const handleBulkDone = async () => {
    setShowBulkOverride(false)
    await loadRows(activeTB.id)
  }

  const handleDownloadExcel = async () => {
    if (!activeTB) return
    setDownloading(true); setError('')
    try {
      const buf = await fsgApi?.downloadMappedTB(activeTB.id)
      const branchTag = activeTB.branch_name ? `_${activeTB.branch_name.replace(/[\\/:*?"<>|]/g, '')}` : ''
      const result = await fsgApi?.saveFileDialog({
        defaultPath: `MappedTB${branchTag}_${activeTB.period || 'export'}.xlsx`,
        filters: [{ name: 'Excel', extensions: ['xlsx'] }],
      })
      if (result?.filePath && buf) await fsgApi?.writeFile(result.filePath, buf)
    } catch (err) { setError(err.message || 'Download failed.') }
    finally { setDownloading(false) }
  }

  const handleClearMappings = async () => {
    setClearing(true); setError('')
    try {
      await fsgApi?.clearAllMappings(activeTB.id)
      setRows([]); setSummary(null); setSelectedRows([])
    } catch (err) { setError(err.message || 'Clear failed.') }
    finally { setClearing(false); setConfirmClear(false) }
  }

  // ── Grid selection change ─────────────────────────────────────────────────
  const onSelectionChanged = useCallback(() => {
    if (!gridRef.current?.api) return
    setSelectedRows(gridRef.current.api.getSelectedRows())
  }, [])

  const handleSelectAll = () => {
    gridRef.current?.api?.selectAll()
  }

  const handleDeselectAll = () => {
    gridRef.current?.api?.deselectAll()
    setSelectedRows([])
  }

  // ── Ledgers touched by a posted AJE (Phase 3 fills this; drafts have no effect and carry no tag) ──
  const ajeEffects = useMemo(() => ledgerEffects(ajeEntries), [ajeEntries])
  const ledgerKeyOf = (r) => String(r.ledger_code || r.name || '').trim().toLowerCase()

  // ── Location map (mirrors note-assignment in useFinancials) ──────────────
  const locationMap = useMemo(() => buildLocationMap(rows), [rows])

  // ── Filtered rows ─────────────────────────────────────────────────────────
  // Each ledger is counted once: by its confidence for the segmented control, by its state for the chips.
  const isApprovedRow = (r) => isApprovedStatus(r.status)
  const CHIP_TEST = {
    conflict:     (r) => r.status === 'conflict',
    approved:     isApprovedRow,
    discrepancy:  (r) => r.status === 'discrepancy',
    unmapped:     (r) => r.status === 'unmapped',
    needs_review: (r) => r.status === 'needs_review',
    not_required: (r) => r.status === 'not_required',
    aje:          (r) => ajeEffects.has(ledgerKeyOf(r)),
  }
  const statusRows = rows.filter(r => (conf === 'all' || r.confidence === conf) && (!chip || CHIP_TEST[chip](r)))
  const filteredRows = hideNil ? statusRows.filter(r => !isNilBalanceLedger(r)) : statusRows

  // ── Pinned bottom totals row ──────────────────────────────────────────────
  const pinnedBottomRowData = useMemo(() => {
    if (filteredRows.length === 0) return []
    const sum = (fn) => filteredRows.reduce((s, r) => s + (fn(r) || 0), 0)
    // Closing Balance = as imported; Revised Closing Balance = after the Adjustments (what the statements use).
    return [{
      name: 'TOTAL',
      opening_balance: sum(r => parseFloat(r.opening_balance)),
      debit: sum(r => parseFloat(r.debit)),
      credit: sum(r => parseFloat(r.credit)),
      closing_balance: sum(importedOf),
      is_deemed_positive: null,
      _isTotal: true,
      _opnBalDebit:  sum(r => r.is_deemed_positive ? parseFloat(r.opening_balance || 0) * -1 : 0),
      _opnBalCredit: sum(r => !r.is_deemed_positive ? parseFloat(r.opening_balance || 0) : 0),
      _closBalDebit: sum(r => r.is_deemed_positive ? importedOf(r) * -1 : 0),
      _closBalCredit: sum(r => !r.is_deemed_positive ? importedOf(r) : 0),
      _adjDebit:  sum(r => adjAmt(r.adj_debit)),
      _adjCredit: sum(r => adjAmt(r.adj_credit)),
      _revDebit:  sum(r => r.is_deemed_positive ? revisedOf(r) * -1 : 0),
      _revCredit: sum(r => !r.is_deemed_positive ? revisedOf(r) : 0),
    }]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredRows, adjTick])

  // ── Adjustments (typed by the CA after the import) ───────────────────────
  // The closing balance is the one figure every statement, note, ratio and check
  // reads, and the database keeps it equal to  imported + Adj (Credit) - Adj (Debit)
  // (Cr positive, Dr negative) - so Revised (Debit) = Clos (Debit) + Adj (Debit) - Adj (Credit)
  // and Revised (Credit) = Clos (Credit) + Adj (Credit) - Adj (Debit). The screen shows the
  // figure it saved: what comes back replaces what was shown while the save ran.
  const refreshAdjSummary = useCallback(async () => {
    if (!activeTB?.id) { setAdjSummary(null); return }
    try { setAdjSummary(await fsgApi?.getAdjustmentSummary(activeTB.id)) } catch { setAdjSummary(null) }
  }, [activeTB?.id])
  useEffect(() => { setAdjNotice(''); refreshAdjSummary() }, [refreshAdjSummary])

  // Adjustments are read only (T-088 Phase 3): the columns show the sum of the posted AJEs on each ledger, plus the Stock tab's own
  // entries. Nothing is typed into them any more - to change an adjustment, pass an AJE, or reverse one.
  const adjCol = (key, headerName) => {
    const field = key === 'debit' ? 'adj_debit' : 'adj_credit'
    const color = key === 'debit' ? 'var(--fsr-debit)' : 'var(--fsr-credit)'
    return {
      colId: 'adj_' + key,
      headerName: '🔒 ' + headerName,
      width: 150,
      type: 'numericColumn',
      sortable: true,
      editable: false,
      headerTooltip: 'Read only. The sum of the posted AJEs on this ledger. To change it, pass an AJE (Pass AJE) or reverse one. Revised Closing Balance = Closing Balance + the AJE effect.',
      valueGetter: (p) => {
        if (!p.data) return null
        if (p.data._isTotal) return key === 'debit' ? p.data._adjDebit : p.data._adjCredit
        return adjAmt(p.data[field], true)
      },
      valueFormatter: (p) => p.value == null ? '' : numFmt(p),
      cellStyle: (p) => p.node?.rowPinned ? { color } : { color, background: 'var(--fsr-total-cell)' },
    }
  }
  const revCol = (key, headerName) => ({
    colId: 'rev_clos_' + key,
    headerName,
    width: 150,
    type: 'numericColumn',
    sortable: true,
    valueGetter: (p) => {
      if (!p.data) return null
      if (p.data._isTotal) return key === 'debit' ? p.data._revDebit : p.data._revCredit
      // Shown on the side the ledger sits on, as the Closing Balance columns do: a debit ledger in the
      // Debit column (balances stored negative, so x -1), the rest in the Credit column.
      if (key === 'debit') return p.data.is_deemed_positive ? revisedOf(p.data) * -1 : null
      return p.data.is_deemed_positive ? null : revisedOf(p.data)
    },
    valueFormatter: (p) => p.value == null ? '' : numFmt(p),
    cellStyle: { color: key === 'debit' ? 'var(--fsr-debit)' : 'var(--fsr-credit)', fontWeight: 600 },
  })

  const handleClearAdjustments = async () => {
    if (!activeTB?.id || !adjSummary?.rows_adjusted) return
    const n = adjSummary.rows_adjusted
    if (!(await confirmDialog(`Remove ${n === 1 ? 'the adjustment' : `all ${n} adjustments`}?`, 'The Balance Sheet, Profit & Loss and Notes will use the imported closing balances again.', 'Remove'))) return
    try {
      await fsgApi?.clearAdjustments(activeTB.id)
      setAdjNotice('')
      await loadRows(activeTB.id)
      await refreshAdjSummary()
    } catch (e) {
      await tellDialog('The adjustments could not be removed', String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''))
    }
  }

  // ── Level cell renderer factory (for Level 5/6/7 slash-option dropdowns) ─
  const makeLevelRenderer = (field, lfField) => (p) => {
    if (!p.data || p.data._isTotal) return p.value || ''
    const val = p.value
    const lfVal = p.data[lfField] || ''
    const opts = parseSlashOptions(lfVal) || parseSlashOptions(val)
    const state = levelState(levelFormat, { m1: p.data.mapping1_resultant, m2: p.data.mapping2_resultant, m3: p.data.mapping3_resultant, levelFormatId: p.data.level_format_id })[Number(field.slice(5, 6))]
    if (opts) {
      return (
        <span className="flex items-center gap-1 w-full">{state.required && <RequiredMark />}
        <select
          className="border border-blue-200 rounded text-xs px-1 py-0.5 bg-white text-blue-800 min-w-0 flex-1"
          value={val || ''}
          onChange={async (e) => {
            e.stopPropagation()
            const newVal = e.target.value
            try {
              await fsgApi?.overrideRow(p.data.id, {
                mapping1_resultant: p.data.mapping1_resultant,
                mapping2_resultant: p.data.mapping2_resultant,
                mapping3_resultant: p.data.mapping3_resultant,
                level_format_id: p.data.level_format_id,
                level4_value: field === 'level4_value' ? newVal : (p.data.level4_value || null),
                level5_value: field === 'level5_value' ? newVal : (p.data.level5_value || null),
                level6_value: field === 'level6_value' ? newVal : (p.data.level6_value || null),
                level7_value: field === 'level7_value' ? newVal : (p.data.level7_value || null),
                override_note: p.data.override_note || null,
              })
              p.node.setDataValue(field, newVal)
            } catch {}
          }}
          onClick={e => e.stopPropagation()}
        >
          <option value="">Select...</option>
          {opts.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
        </span>
      )
    }
    return <span className="text-xs text-gray-700">{val || ''}</span>
  }

  // ── Column definitions ────────────────────────────────────────────────────
  const allColDefs = [
    // Checkbox selection column
    {
      headerName: '',
      checkboxSelection: true,
      headerCheckboxSelection: true,
      headerCheckboxSelectionFilteredOnly: true,
      pinned: 'left',
      width: 38,
      sortable: false,
      filter: false,
      resizable: false,
      suppressMenu: true,
    },
    // TB columns
    { colId: 'ledger_code', field: 'ledger_code', headerName: 'Ledger Code', pinned: 'left', width: 100 },
    { colId: 'name', field: 'name', headerName: 'Ledger Name', pinned: 'left', width: 240, minWidth: 170, tooltipField: 'name',
      // An indigo AJE tag beside the name of every ledger a posted entry touches (the first entry and a count, "AJE-002 +1");
      // a click opens that entry. A draft has no effect and carries no tag.
      cellRenderer: (p) => {
        if (!p.data || p.data._isTotal) return p.value || ''
        const eff = ajeEffects.get(ledgerKeyOf(p.data))
        return (
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{p.value}</span>
            {eff && (
              <button type="button" onClick={(e) => { e.stopPropagation(); openAjeByTag(eff.entries[0]) }}
                title={'Posted adjustment entries on this ledger: ' + eff.entries.map(x => x.no).join(', ')}
                className={'fsr-keep shrink-0 rounded-full bg-indigo-100 px-1.5 text-[10px] font-semibold leading-4 text-indigo-900 hover:bg-indigo-200'}>{ajeTagText(eff)}</button>
            )}
          </span>
        )
      } },
    { colId: 'opening_balance', field: 'opening_balance', headerName: 'Opening Bal.', width: 120, type: 'numericColumn', valueFormatter: numFmt },
    { colId: 'debit', field: 'debit', headerName: 'Debit', width: 120, type: 'numericColumn', valueFormatter: numFmt },
    { colId: 'credit', field: 'credit', headerName: 'Credit', width: 120, type: 'numericColumn', valueFormatter: numFmt },
    { colId: 'closing_balance', headerName: 'Closing Bal.', width: 120, type: 'numericColumn',
      valueGetter: (p) => !p.data ? null : p.data._isTotal ? p.data.closing_balance : importedOf(p.data),
      valueFormatter: numFmt },
    { colId: 'py_closing_balance', headerName: 'PY Closing Bal.', width: 130, type: 'numericColumn',
      valueGetter: p => {
        const key = (p.data?.ledger_code || p.data?.name || '').trim().toLowerCase()
        return key ? (prevRowMap.get(key) ?? null) : null
      },
      valueFormatter: numFmt,
    },
    {
      colId: 'opn_bal_debit',
      headerName: 'Opn Bal (Debit)',
      width: 130,
      type: 'numericColumn',
      sortable: true,
      filter: 'agNumberColumnFilter',
      valueGetter: (p) => {
        if (!p.data) return null
        if (p.data._isTotal) return p.data._opnBalDebit
        return p.data.is_deemed_positive ? p.data.opening_balance * -1 : null
      },
      valueFormatter: (p) => p.value == null ? '' : numFmt(p),
      cellStyle: { color: 'var(--fsr-debit)' },
    },
    {
      colId: 'opn_bal_credit',
      headerName: 'Opn Bal (Credit)',
      width: 130,
      type: 'numericColumn',
      sortable: true,
      filter: 'agNumberColumnFilter',
      valueGetter: (p) => {
        if (!p.data) return null
        if (p.data._isTotal) return p.data._opnBalCredit
        return p.data.is_deemed_positive ? null : p.data.opening_balance
      },
      valueFormatter: (p) => p.value == null ? '' : numFmt(p),
      cellStyle: { color: 'var(--fsr-credit)' },
    },
    {
      colId: 'clos_bal_debit',
      headerName: 'Closing Balance (Debit)',
      width: 130,
      type: 'numericColumn',
      sortable: true,
      filter: 'agNumberColumnFilter',
      valueGetter: (p) => {
        if (!p.data) return null
        if (p.data._isTotal) return p.data._closBalDebit
        return p.data.is_deemed_positive ? importedOf(p.data) * -1 : null
      },
      valueFormatter: (p) => p.value == null ? '' : numFmt(p),
      cellStyle: { color: 'var(--fsr-debit)' },
    },
    {
      colId: 'clos_bal_credit',
      headerName: 'Closing Balance (Credit)',
      width: 130,
      type: 'numericColumn',
      sortable: true,
      filter: 'agNumberColumnFilter',
      valueGetter: (p) => {
        if (!p.data) return null
        if (p.data._isTotal) return p.data._closBalCredit
        return p.data.is_deemed_positive ? null : importedOf(p.data)
      },
      valueFormatter: (p) => p.value == null ? '' : numFmt(p),
      cellStyle: { color: 'var(--fsr-credit)' },
    },
    adjCol('debit',  'Adjustments (Debit)'),
    adjCol('credit', 'Adjustments (Credit)'),
    revCol('debit',  'Revised Closing Balance (Debit)'),
    revCol('credit', 'Revised Closing Balance (Credit)'),
    {
      colId: 'ledger_status', headerName: 'Ledger Status', width: 120,
      headerTooltip: '"Trial Balance" = as originally pulled; "Updated" = changed after the import (an Adjustment, a Stock tab entry, or a ledger added later)',
      valueGetter: (p) => ledgerStatusOf(p.data)?.status || '',
      tooltipValueGetter: (p) => ledgerStatusOf(p.data)?.why || '',
      filter: 'agTextColumnFilter', sortable: true,
      cellStyle: (p) => p.value === 'Updated'
        ? { color: 'var(--fsr-amber)', fontWeight: 600, fontSize: 'var(--fsr-text-xs)' }
        : { color: 'var(--fsr-muted-cell)', fontSize: 'var(--fsr-text-xs)' },
    },
    { colId: 'group_parent', field: 'group_parent', headerName: 'Tally Group', width: 160 },
    // ALIE column before Mapping columns
    // T-127: chosen first; Mapping 1 lists that side only. Nothing is saved until Mapping 1 is chosen.
    { colId: 'alie', field: 'alie', headerName: 'ALIE', width: 190,
      cellRenderer: (p) => {
        if (!p.data || p.data._isTotal) return p.value || ''
        const value = alieOfRow(levelFormat, p.data)
        const onAlie = (e) => {
          e.stopPropagation()
          const alie = e.target.value
          if (!alie || alie === value) return
          const sel = gridRef.current?.api?.getSelectedRows() || []
          const ids = new Set(sel.length > 1 && sel.some(r => r.id === p.data.id) ? sel.map(r => r.id) : [p.data.id])
          setRows(prev => prev.map(r => (ids.has(r.id) ? { ...r, alie, mapping1_resultant: null, mapping2_resultant: null, mapping3_resultant: null,
            level_format_id: null, level4_value: null, level5_value: null, level6_value: null, level7_value: null } : r)))
        }
        return (
          <span className="flex items-center gap-1 w-full"><RequiredMark />
            <select aria-label="ALIE" className="border border-blue-200 rounded text-xs px-1 py-0.5 bg-white text-blue-800 min-w-0 flex-1 font-medium"
              value={value} onChange={onAlie} onClick={e => e.stopPropagation()}>
              {!value && <option value="">—</option>}
              {ALIE_ORDER.map(a => <option key={a} value={a}>{ALIE_LABEL[a]}</option>)}
            </select>
          </span>
        )
      },
    },
    // Mapping columns — inline dropdown editing with multi-row apply
    { colId: 'mapping1', field: 'mapping1_resultant', headerName: 'Mapping 1 (Broad)', width: 200, flex: 1, minWidth: 150,
      cellRenderer: (p) => {
        if (!p.data || p.data._isTotal) return p.value || ''
        const alie = alieOfRow(levelFormat, p.data)
        const opts = mapping1Options(levelFormat, alie)
        return (
          <span className="flex items-center gap-1 w-full">{alie && <RequiredMark />}
          <select
            className="border border-blue-200 rounded text-xs px-1 py-0.5 bg-white text-blue-800 min-w-0 flex-1 font-medium"
            disabled={!alie}
            title={alie ? undefined : 'Choose ALIE first'}
            value={p.value || ''}
            onChange={(e) => {
              e.stopPropagation()
              const val = e.target.value
              const updates = {
                alie,
                mapping1_resultant: val,
                mapping2_resultant: null, mapping3_resultant: null,
                level_format_id: null,
                level4_value: null, level5_value: null, level6_value: null, level7_value: null,
              }
              const sel = gridRef.current?.api?.getSelectedRows() || []
              if (sel.length > 1 && sel.some(r => r.id === p.data.id)) {
                applyToSelected(updates)
              } else {
                inlineSaveMapping(p.data, updates)
              }
            }}
            onClick={e => e.stopPropagation()}
          >
            <option value="">—</option>
            {(p.value && !opts.includes(p.value) ? [p.value, ...opts] : opts).map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          </span>
        )
      }
    },
    { colId: 'mapping2', field: 'mapping2_resultant', headerName: 'Mapping 2 (Category)', width: 220, flex: 1, minWidth: 150,
      cellRenderer: (p) => {
        if (!p.data || p.data._isTotal) return p.value || ''
        const m1 = p.data.mapping1_resultant || ''
        const opts = lfM2ByM1[m1] || []
        const need = levelState(levelFormat, { m1, m2: p.value })[2]
        if (!need.show && !p.value) return <span className="text-gray-300 text-xs">–</span>
        return (
          <span className="flex items-center gap-1 w-full">{need.required && <RequiredMark />}
          <select
            className="border border-blue-200 rounded text-xs px-1 py-0.5 bg-white text-blue-800 min-w-0 flex-1"
            value={p.value || ''}
            onChange={(e) => {
              e.stopPropagation()
              const val = e.target.value
              const updates = {
                mapping1_resultant: m1,
                mapping2_resultant: val, mapping3_resultant: null,
                level_format_id: null,
                level4_value: null, level5_value: null, level6_value: null, level7_value: null,
              }
              const sel = gridRef.current?.api?.getSelectedRows() || []
              if (sel.length > 1 && sel.some(r => r.id === p.data.id)) {
                applyToSelected(updates)
              } else {
                inlineSaveMapping(p.data, updates)
              }
            }}
            onClick={e => e.stopPropagation()}
          >
            <option value="">—</option>
            {opts.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          </span>
        )
      }
    },
    { colId: 'mapping3', field: 'mapping3_resultant', headerName: 'Mapping 3 (Specific)', width: 240, flex: 1, minWidth: 150,
      cellRenderer: (p) => {
        if (!p.data || p.data._isTotal) return p.value || ''
        const m1 = p.data.mapping1_resultant || ''
        const m2 = p.data.mapping2_resultant || ''
        const opts = lfM3ByM1M2[`${m1}||${m2}`] || []
        const need = levelState(levelFormat, { m1, m2, m3: p.value })[3]
        if (!need.show && !p.value) return <span className="text-gray-300 text-xs">–</span>
        return (
          <span className="flex items-center gap-1 w-full">{need.required && <RequiredMark />}
          <select
            className="border border-blue-200 rounded text-xs px-1 py-0.5 bg-white text-blue-800 min-w-0 flex-1"
            value={p.value || ''}
            onChange={(e) => {
              e.stopPropagation()
              const val = e.target.value
              const updates = {
                mapping1_resultant: m1, mapping2_resultant: m2,
                mapping3_resultant: val,
                level_format_id: null,
                level4_value: null, level5_value: null, level6_value: null, level7_value: null,
              }
              const sel = gridRef.current?.api?.getSelectedRows() || []
              if (sel.length > 1 && sel.some(r => r.id === p.data.id)) {
                applyToSelected(updates)
              } else {
                inlineSaveMapping(p.data, updates)
              }
            }}
            onClick={e => e.stopPropagation()}
          >
            <option value="">—</option>
            {opts.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          </span>
        )
      }
    },
    { colId: 'level4', field: 'level4_value', headerName: 'Mapping 4', width: 180, cellRenderer: makeLevelRenderer('level4_value', 'lf_level4') },
    { colId: 'level5', field: 'level5_value', headerName: 'Mapping 5', width: 180, cellRenderer: makeLevelRenderer('level5_value', 'lf_level5') },
    { colId: 'level6', field: 'level6_value', headerName: 'Mapping 6', width: 180, cellRenderer: makeLevelRenderer('level6_value', 'lf_level6') },
    { colId: 'level7', field: 'level7_value', headerName: 'Mapping 7', width: 180, cellRenderer: makeLevelRenderer('level7_value', 'lf_level7') },
    // TB Remark column
    {
      colId: 'tb_remark', headerName: 'Remark', width: 160,
      cellRenderer: (p) => {
        if (!p.data || p.data._isTotal) return ''
        if (!activeTB?.id) return <span className="text-gray-300 text-xs">—</span>
        // Fall back to ledger name when code is missing (many TBs don't carry codes)
        const code = p.data.ledger_code || p.data.name
        if (!code) return <span className="text-gray-300 text-xs">—</span>
        return (
          <RemarkCell
            tbId={activeTB.id} scope="tb" scopeKey={code}
            initialValue={getRemark('tb', code)}
            onSaved={onRemarkSaved}
            label={p.data.name || code}
          />
        )
      },
      sortable: false, filter: false,
    },
    // Location: where the ledger lands, as a tag
    {
      colId: 'location',
      headerName: 'Location',
      width: 130,
      sortable: true,
      filter: 'agTextColumnFilter',
      valueGetter: (p) => locationMap.get(p.data?.id) || '—',
      cellRenderer: (p) => (p.data ? <LocationTag value={p.value} /> : null),
    },
    // Status - pinned right: one state tag (a state replaces the confidence)
    {
      colId: 'status', headerName: 'Mapping Status', field: 'status', width: 140, pinned: 'right',
      sortable: true, filter: false,
      cellRenderer: (p) => p.data ? <StatusBadge status={p.data.status} /> : null,
    },
    // Actions - pinned right: ONE contextual button and a ⋯ menu
    {
      headerName: 'Action', width: 150, pinned: 'right',
      sortable: false, filter: false, resizable: false,
      cellRenderer: (p) => {
        const r = p.data
        if (!r) return null
        return (
          <RowActions
            r={r}
            onResolve={() => setConflictRow(r)}
            onReview={() => setDiscrepancyRow(r)}
            onApprove={() => handleApprove(r)}
            onOverride={() => setOverrideRow(r)}
            onAddRemark={() => setRemarkRow(r)}
            onRemove={r.upload_nature === 'Manual Ledger' ? () => handleRemoveManualLedger(r) : null}
          />
        )
      }
    }
  ]

  // Toggleable columns (all that have colId, excluding checkbox)
  const toggleableCols = allColDefs.filter(c => c.colId)
  // The columns on screen depend on the view; Custom is the list picked under Display > Columns.
  const shownCols = useMemo(
    () => new Set(view === 'Mapping' ? MAPPING_VIEW_COLS : view === 'Adjustments' ? ADJUSTMENTS_VIEW_COLS : [...visibleCols]),
    [view, visibleCols])
  // Every amount column filters by typed amount - >100000, <500, 1000-5000 - read as displayed (Lakhs / Crores
  // included), utils/amountFilter.js.
  const amountFilter = agAmountFilter(() => (NUM_FORMATS[_numFormatKey] || NUM_FORMATS['as_is']).divisor)
  // Amount columns are fitted to their figures (autoFitAmounts); the ledger name - which can be long, and shows in full in
  // its tooltip - takes the width that is left. With a fixed view showing there is nothing to scroll sideways, unless the
  // window is too narrow to hold it.
  const fixedView = view === 'Mapping' || view === 'Adjustments'
  const onlyDefaultCols = fixedView || [...shownCols].every(id => DEFAULT_VISIBLE_COLS.includes(id))
  // Width left for the ledger name once the tick box, Status, Action, the fitted amount columns and the other columns have theirs.
  const amountsWidth = AMOUNT_COL_IDS.filter(id => shownCols.has(id)).reduce((sum, id) => sum + (amountWidths[id] ?? 104), 0)
  const otherWidth = allColDefs.filter(c => c.colId && shownCols.has(c.colId) && !AMOUNT_COL_IDS.includes(c.colId) && !['name', 'status'].includes(c.colId))
    .reduce((sum, c) => sum + (c.minWidth || c.width || 100), 0)
  const nameFill = gridWidth - (38 + 120 + 150 + 6) - amountsWidth - otherWidth
  const defaultsFit = onlyDefaultCols && nameFill >= 170      // the view holds on one screen: nothing to scroll
  const colDefs = allColDefs.filter(c => !c.colId || shownCols.has(c.colId))
    .map(c => {
      if (c.type === 'numericColumn') {
        return { ...c, width: amountWidths[c.colId] ?? c.width, minWidth: 100, maxWidth: 220, ...amountFilter, ...(c.headerTooltip ? { headerTooltip: c.headerTooltip } : {}) }
      }
      if (c.colId === 'name' && onlyDefaultCols) return { ...c, width: Math.max(170, Math.floor(nameFill)) }
      return c
    })
  const hiddenCount = toggleableCols.filter(c => !shownCols.has(c.colId)).length

  const autoFitAmounts = useCallback(() => {
    const api = gridRef.current?.api
    if (!api) return
    const ids = AMOUNT_COL_IDS.filter(id => shownCols.has(id))
    if (!ids.length) return
    api.autoSizeColumns(ids, true)
    const widths = {}
    for (const id of ids) { const col = api.getColumn(id); if (col) widths[id] = Math.ceil(col.getActualWidth()) + 4 }
    setAmountWidths(prev => (ids.every(id => prev[id] === widths[id]) ? prev : { ...prev, ...widths }))
  }, [shownCols])
  // Re-fit when the figures change (a new load, an Adjustment typed, another number format) or other columns are shown.
  useEffect(() => {
    const t = setTimeout(autoFitAmounts, 80)
    return () => clearTimeout(t)
  }, [autoFitAmounts, numFormat, adjTick, rows.length, conf, chip, loading, view])

  // Picking a column by hand switches to Custom, starting from the columns the current view shows.
  const toggleColumn = (colId) => {
    const base = view === 'Custom' ? visibleCols : shownCols
    const next = new Set(base)
    if (next.has(colId)) next.delete(colId)
    else next.add(colId)
    setVisibleCols(next)
    if (view !== 'Custom') setView('Custom')
  }
  const resetColumns = () => {
    setVisibleCols(new Set(DEFAULT_VISIBLE_COLS))
    if (view === 'Custom') return
    setView(view === 'Remarks' ? 'Mapping' : view)
  }

  const getRowClass = (p) => ROW_CLASS[p.data?.status] || ''

  // ── Counts: each ledger once ─────────────────────────────────────────────
  const counts = {
    all:          rows.length,
    high:         rows.filter(r => r.confidence === 'high').length,
    medium:       rows.filter(r => r.confidence === 'medium').length,
    low:          rows.filter(r => r.confidence === 'low').length,
    conflict:     rows.filter(CHIP_TEST.conflict).length,
    approved:     rows.filter(CHIP_TEST.approved).length,
    discrepancy:  rows.filter(CHIP_TEST.discrepancy).length,
    unmapped:     rows.filter(CHIP_TEST.unmapped).length,
    needs_review: rows.filter(CHIP_TEST.needs_review).length,
    not_required: rows.filter(CHIP_TEST.not_required).length,
    nil:          rows.filter(isNilBalanceLedger).length,
    aje:          rows.filter(CHIP_TEST.aje).length,
  }
  const reviewedPct = rows.length ? Math.round((counts.approved / rows.length) * 100) : 0
  const hasAdjustments = (adjSummary?.rows_adjusted || 0) > 0

  const chipDefs = [
    { key: 'conflict',     label: 'Conflict',   cls: 'bg-violet-600', always: true },
    { key: 'approved',     label: 'Approved',   cls: 'bg-blue-600', always: true },
    { key: 'aje',          label: 'AJE',          cls: 'bg-indigo-600', always: false },
    { key: 'discrepancy',  label: 'Discrepancy',  cls: 'bg-amber-500', always: false },
    { key: 'unmapped',     label: 'Unmapped',     cls: 'bg-red-500', always: false },
    { key: 'needs_review', label: 'Needs review', cls: 'bg-slate-500', always: false },
    { key: 'not_required', label: 'Mapping not required', cls: 'bg-slate-400', always: false },
  ]
  const shownChips = chipDefs.filter(c => c.always || counts[c.key] > 0 || chip === c.key)
  const moreItems = ['discrepancy', 'unmapped', 'needs_review'].map(k => {
    const d = chipDefs.find(c => c.key === k)
    return { key: 'more-' + k, label: d.label, hint: String(counts[k]), checked: chip === k, onClick: () => setChip(chip === k ? null : k) }
  })

  // ── Remarks view (read only): every remark of every scope against the ledger it belongs to ──
  const loadRemarkData = useCallback(async () => {
    if (!activeTB?.id) { setRemarkData([]); return }
    setRemarksLoading(true)
    try { setRemarkData((await fsgApi?.remarksConsolidated(activeTB.id, prevTB?.id || null)) || []) }
    catch { /* the grid shows its empty state */ }
    finally { setRemarksLoading(false) }
  }, [activeTB?.id, prevTB?.id])
  useEffect(() => { if (view === 'Remarks') loadRemarkData() }, [view, loadRemarkData])

  const handleExportRemarks = async () => {
    if (!activeTB?.id) return
    setExportingRemarks(true); setError('')
    try {
      const data = view === 'Remarks' && remarkData.length ? remarkData : ((await fsgApi?.remarksConsolidated(activeTB.id, prevTB?.id || null)) || [])
      await exportMappedRemarksExcel(data, activeTB)
    } catch (err) { setError(err.message || 'Download failed.') }
    finally { setExportingRemarks(false) }
  }

  const amtFmt = (p) => (p.value == null ? '' : Number(p.value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  const remarkCell = (tint) => ({ whiteSpace: 'normal', fontSize: 'var(--fsr-text-xs)', ...(tint ? { background: tint } : {}) })
  const remarkColDefs = [
    { field: 'ledger_code', headerName: 'Code', width: 110, pinned: 'left' },
    { field: 'ledger_name', headerName: 'Ledger Name', width: 240, pinned: 'left', tooltipField: 'ledger_name' },
    { field: 'alie', headerName: 'ALIE', width: 170 },
    { field: 'mapping1_resultant', headerName: 'Mapping 1', width: 170 },
    { field: 'mapping2_resultant', headerName: 'Mapping 2', width: 190 },
    { field: 'mapping3_resultant', headerName: 'Mapping 3', width: 190 },
    { field: 'closing_balance', headerName: 'Revised Closing Balance', width: 150, type: 'numericColumn', headerTooltip: 'After the Adjustments: the figure the statements use', valueFormatter: amtFmt },
    { field: 'py_closing_balance', headerName: 'PY Closing Bal.', width: 130, type: 'numericColumn', valueFormatter: amtFmt },
    { field: 'adj_debit', headerName: 'Adjustments (Debit)', width: 140, type: 'numericColumn', valueFormatter: amtFmt },
    { field: 'adj_credit', headerName: 'Adjustments (Credit)', width: 140, type: 'numericColumn', valueFormatter: amtFmt },
    { field: 'tb_remark', headerName: 'TB remark', width: 200, wrapText: true, autoHeight: true, cellStyle: remarkCell() },
    { field: 'bs_remark', headerName: 'BS remark', width: 200, wrapText: true, autoHeight: true, cellStyle: remarkCell('var(--fsr-tint-bs)') },
    { field: 'pl_remark', headerName: 'P&L remark', width: 200, wrapText: true, autoHeight: true, cellStyle: remarkCell('var(--fsr-tint-pl)') },
    { field: 'notes_remark', headerName: 'Notes remark', width: 200, wrapText: true, autoHeight: true, cellStyle: remarkCell('var(--fsr-tint-notes)') },
    { field: 'annexure_remark', headerName: 'Annexure remark', width: 200, wrapText: true, autoHeight: true, cellStyle: remarkCell('var(--fsr-tint-annex)') },
  ].map(c => (c.type === 'numericColumn' ? { ...c, ...agAmountFilter() } : c))

  // ── Display menu: Columns and Amounts ────────────────────────────────────
  const displayItems = [
    { header: 'Columns', key: 'h-cols' },
    { key: 'cols-default', label: 'Default view', onClick: resetColumns },
    ...toggleableCols.map(c => ({ key: 'col-' + c.colId, label: c.headerName, checked: shownCols.has(c.colId), keepOpen: true, onClick: () => toggleColumn(c.colId) })),
    { divider: true, key: 'd-amt' },
    { header: 'Amounts', key: 'h-amt' },
    ...Object.entries(NUM_FORMATS).map(([k, v]) => ({
      key: 'amt-' + k, label: v.label, checked: numFormat === k,
      onClick: () => { setNumFormat(k); setNumFormatKey(k); gridRef.current?.api?.refreshCells({ force: true }) },
    })),
  ]

  // Filters live in one menu on the toolbar row: confidence (one choice) and state (one choice), combined. The button says how many are on.
  const activeFilters = (conf !== 'all' ? 1 : 0) + (chip ? 1 : 0) + (hideNil ? 1 : 0)
  const filterItems = [
    { header: 'Confidence', key: 'h-conf' },
    ...[['all', 'All'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']].map(([k, label]) => ({ key: 'conf-' + k, label, hint: String(counts[k]), checked: conf === k, onClick: () => setConf(k) })),
    { divider: true, key: 'd-state' },
    { header: 'State', key: 'h-state' },
    { key: 'state-any', label: 'Any state', hint: String(counts.all), checked: !chip, onClick: () => setChip(null) },
    ...chipDefs.filter(c => c.always || counts[c.key] > 0 || chip === c.key || ['discrepancy', 'unmapped', 'needs_review'].includes(c.key))
      .map(c => ({ key: 'state-' + c.key, label: c.label, hint: String(counts[c.key]), checked: chip === c.key, onClick: () => setChip(chip === c.key ? null : c.key) })),
    { divider: true, key: 'd-nil' },
    { key: 'hide-nil', label: 'Hide nil-balance ledgers', hint: String(counts.nil), checked: hideNil, keepOpen: true, onClick: () => setHideNil(v => !v) },
    ...(activeFilters ? [{ divider: true, key: 'd-clear' }, { key: 'filters-clear', label: 'Clear filters', onClick: () => { setConf('all'); setChip(null); setHideNil(false) } }] : []),
  ]
  const canAddLedger = Number.isInteger(Number(activeTB?.id))
  const TAB_CLS = (on) => `fsr-keep -mb-px border-b-2 px-3 py-1.5 text-sm ${on ? 'fsr-tab-glow border-blue-700 font-semibold text-blue-700' : 'border-transparent text-slate-700 hover:text-slate-900'}`
  const SEG_CLS = (on) => `fsr-keep inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-xs transition-colors ${on ? 'bg-white font-semibold text-blue-700 shadow-sm' : 'font-medium text-slate-700 hover:bg-white/60 hover:text-slate-900'}`
  const BTN = MENU_BUTTON

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full gap-1">
      <LockBanner entity={entity} activeTB={activeTB} onUnlocked={() => activeTB?.id && loadRows(activeTB.id)} />
      <div className="flex flex-col px-3 pb-2 pt-1 gap-1.5 flex-1 overflow-hidden">

      {/* ── Header: Year, Trial Balance, Previous Year (left); Search and Display (right) ── */}
      <TBContextBar
        entity={entity}
        entityPeriods={entityPeriods}
        currentEntityPeriodId={currentEntityPeriodId}
        onPeriodChange={onPeriodChange}
        activeTB={activeTB}
        prevTB={prevTB}
        onPrevTBChange={onPrevTBChange}
        onOpenTB={onOpenTB}
        onUseAsPrevious={onUseAsPrevious}
        leading={branchBar}
      >
        <div className="relative flex min-w-0 flex-1 items-center">
          <input
            ref={searchRef}
            type="text"
            placeholder="Search…  Ctrl+F"
            aria-label="Search mapped trial balance"
            value={quickFilter}
            onChange={e => setQuickFilter(e.target.value)}
            onKeyDown={e => e.key === 'Escape' && (setQuickFilter(''), e.target.blur())}
            className="h-8 w-full min-w-0 rounded-lg border border-slate-300 bg-white pl-3 pr-14 text-xs text-slate-900 focus:ring-2 focus:ring-blue-400 focus:outline-none"
          />
          {quickFilter && <button type="button" onClick={() => setQuickFilter('')} aria-label="Clear search" className="fsr-keep absolute right-8 text-xs text-slate-500 hover:text-slate-800">✕</button>}
          <span tabIndex={0} role="note" aria-label={AMOUNT_FILTER_HELP} title={AMOUNT_FILTER_HELP}
            className="absolute right-2 inline-flex h-5 w-5 items-center justify-center rounded-full border border-slate-300 text-[10px] font-semibold text-slate-600">?</span>
        </div>
        <FsrMenu label="Display" ariaLabel="Display" align="right" width={256} items={displayItems} title="Columns and amounts" />
      </TBContextBar>

      {/* ── Toolbar: view tabs (left); actions (right) ── */}
      <div className="flex shrink-0 items-end gap-2 border-b border-slate-200">
        <div role="tablist" aria-label="Mapped Trial Balance views" className="flex gap-0.5">
          {VIEWS.map(v => (
            <button key={v} type="button" role="tab" aria-selected={view === v} data-view={v} onClick={() => setView(v)} className={TAB_CLS(view === v)}>{v}</button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 pb-0.5">
        {view !== 'Remarks' && (
          <div role="group" aria-label="Filters" className="flex items-center gap-3">
            <FsrMenu ariaLabel="Filter ledgers" align="right" width={248} items={filterItems}
              buttonClassName={MENU_BUTTON + (activeFilters ? ' !border-blue-600 !bg-blue-50 !text-blue-900' : '')}>
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="M2 3h12l-4.5 5.5V13l-3-1.5V8.5z" /></svg>
              Filter{activeFilters ? <span className="rounded-full bg-blue-600 px-1.5 text-[11px] font-semibold text-white">{activeFilters}</span> : null}
            </FsrMenu>
            <div className="hidden items-center gap-2 text-xs text-slate-700 xl:flex" aria-label="Review progress">
              Reviewed {counts.approved} of {counts.all}
              <div className="h-1.5 w-20 rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={counts.all} aria-valuenow={counts.approved}>
                <div className="h-1.5 rounded-full bg-blue-700" style={{ width: reviewedPct + '%', minWidth: counts.approved ? '6px' : 0 }} />
              </div>
            </div>
            <span aria-hidden="true" className="h-5 w-px bg-slate-300" />
          </div>
        )}
        <div role="toolbar" aria-label="Mapped Trial Balance actions" className="flex items-center gap-2">
          {canAddLedger && (
            <button type="button" onClick={() => setAddLedgerOpen(true)} className={BTN} title="Add a ledger that is not in the imported Trial Balance">+ Add Ledger</button>
          )}
          <div className="inline-flex">
            <button type="button" onClick={() => openAjeDialog('new')} disabled={!canAddLedger}
              className="fsr-keep inline-flex h-8 shrink-0 items-center gap-1.5 rounded-l-lg border border-indigo-300 bg-white px-3 text-xs font-medium text-indigo-900 shadow-sm hover:bg-indigo-50 disabled:opacity-40"
              title="Pass a year-end adjustment entry (AJE)">Pass AJE</button>
            <FsrMenu ariaLabel="Pass AJE options" align="right" width={208}
              renderButton={({ ref, props, open }) => (
                <button ref={ref} {...props} disabled={!activeTB}
                  className="fsr-keep inline-flex h-8 items-center rounded-r-lg border border-l-0 border-indigo-300 bg-white px-2 text-xs font-medium text-indigo-900 shadow-sm hover:bg-indigo-50 disabled:opacity-40"><Chevron open={open} className="!text-indigo-900" /></button>
              )}
              items={[
                { key: 'aje-new', label: 'Pass AJE…', onClick: () => openAjeDialog('new') },
                { key: 'aje-register', label: 'View AJE register', hint: String(ajeEntries.length), onClick: () => setAjeRegisterOpen(true) },
              ]} />
          </div>
                    <FsrMenu label="Export" ariaLabel="Export" align="right" width={288} disabled={!activeTB}
            items={[
              { key: 'export-mapped', label: 'Mapped Trial Balance (Excel)', disabled: downloading || rows.length === 0, onClick: handleDownloadExcel },
              { key: 'export-remarks', label: 'Mapped Trial Balance with remarks (Excel)', disabled: exportingRemarks || rows.length === 0, onClick: handleExportRemarks },
            ]} />
          <div className="inline-flex">
            <button type="button" onClick={handleRunMapping} disabled={running || !activeTB} title="Run Auto-Mapping (Ctrl+R)"
              className="fsr-primary inline-flex h-8 items-center gap-1.5 rounded-l-lg px-3.5 text-xs font-semibold shadow-sm disabled:opacity-40">
              {running ? 'Running…' : '▶ Run Auto-Mapping'}
            </button>
            <FsrMenu ariaLabel="Run options" align="right" width={248}
              renderButton={({ ref, props, open }) => (
                <button ref={ref} {...props} disabled={running || !activeTB}
                  className="fsr-primary inline-flex h-8 items-center rounded-r-lg border-l border-blue-300 px-2 text-xs font-semibold disabled:opacity-40"><Chevron open={open} className="!text-white" /></button>
              )}
              items={[
                { key: 'run-now', label: 'Run now', hint: 'Ctrl+R', disabled: running || !activeTB, onClick: handleRunMapping },
                { key: 'run-rules', label: 'Open Mapping Rules', disabled: !onOpenMappingRules, onClick: () => onOpenMappingRules?.() },
                ...(lastRun ? [{ divider: true, key: 'd-last' }, { header: 'Last run ' + lastRun, key: 'h-last' }] : []),
              ]} />
          </div>
          <FsrMenu label="⋯" chevron={false} ariaLabel="More actions" align="right" width={224}
            buttonClassName="fsr-keep inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-sm text-slate-800 shadow-sm hover:border-slate-400 hover:bg-slate-50 aria-expanded:border-blue-600 aria-expanded:bg-blue-50"
            items={[
              { key: 'reset-cols', label: 'Reset columns', onClick: resetColumns },
              // posted AJEs are never cleared: reverse them (the main process refuses it as well)
              ...(hasAdjustments && !ajeEntries.some(e => e.status !== 'draft') ? [{ key: 'clear-adj', label: 'Clear all adjustments', onClick: handleClearAdjustments }] : []),
              { divider: true, key: 'd-clear' },
              { key: 'clear-mappings', label: 'Clear Mappings…', danger: true, disabled: rows.length === 0 || clearing, onClick: () => setConfirmClear(true) },
            ]} />
        </div>
        </div>
      </div>

      {/* ── Trial Balance adjustments: what they do to the statements (Adjustments view) ── */}
      {view === 'Adjustments' && (adjSummary?.rows_adjusted > 0 || adjSummary?.stock_rows_adjusted > 0) && (
        <div className={`flex items-center gap-x-4 gap-y-1 flex-wrap shrink-0 px-3 py-1.5 rounded border text-xs ${adjSummary.revised_balanced ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-300 text-red-900'}`}>
          <span className="font-semibold">Adjustments are applied to the Balance Sheet, P&amp;L, notes and ratios</span>
          <span>{adjSummary.rows_adjusted} ledger{adjSummary.rows_adjusted === 1 ? '' : 's'}</span>
          <span>Adjustments: Dr {inr(adjSummary.total_debit)} · Cr {inr(adjSummary.total_credit)}</span>
          {adjSummary.stock_rows_adjusted > 0 && (
            <span title="Posted by the Opening & Closing Stock tab: its own rows, and the books' stock ledger whose closing it re-states by category. Change them on that tab.">
              Stock tab entries: Dr {inr(adjSummary.stock_debit)} · Cr {inr(adjSummary.stock_credit)}
            </span>
          )}
          <span>Revised Trial Balance: Dr {inr(adjSummary.revised_dr)} · Cr {inr(adjSummary.revised_cr)}</span>
          {!adjSummary.revised_balanced && (
            <span className="font-semibold">⚠ Out of balance by {inr(Math.abs(adjSummary.revised_sum))} — the Balance Sheet will not tally until Debit equals Credit.</span>
          )}
          {adjSummary.revised_balanced && !adjSummary.adjustments_balanced && (
            <span>Adjustments Dr and Cr differ by {inr(Math.abs(adjSummary.difference))}, but the imported Trial Balance was out by the same amount — the revised one balances.</span>
          )}
        </div>
      )}
      {adjNotice && (
        <div className="flex items-start gap-2 shrink-0 px-3 py-1.5 rounded border border-amber-300 bg-amber-50 text-xs text-amber-900">
          <span>{adjNotice}</span>
          <button onClick={() => setAdjNotice('')} className="ml-auto text-amber-700 hover:text-amber-900" title="Dismiss">✕</button>
        </div>
      )}

      {/* ── Alerts ── */}
      {!activeTB && (
        <div className="text-amber-700 text-sm bg-amber-50 border border-amber-200 rounded px-3 py-2 shrink-0">
          Upload or pick a Trial Balance on the Trial Balance screen first, then run Auto-Mapping.
        </div>
      )}
      {error && (
        <div className="text-red-600 text-sm bg-red-50 border border-red-200 rounded px-3 py-2 shrink-0">
          {error}
        </div>
      )}

      {/* ── Grid ── */}
      <div className="relative flex-1 min-h-0">
        <div className="absolute inset-0 ag-theme-alpine mtb-compact overflow-hidden rounded border border-blue-100" data-testid="mapped-tb-grid" data-view={view}>
          {view === 'Remarks' ? (
            remarksLoading ? (
              <div className="flex items-center justify-center h-full"><LoadingNote /></div>
            ) : remarkData.length === 0 ? (
              <div className="flex items-center justify-center h-full text-gray-400 text-sm">No ledgers in this Trial Balance.</div>
            ) : (
              <AgGridReact
                rowData={remarkData}
                columnDefs={remarkColDefs}
                quickFilterText={quickFilter}
                defaultColDef={{ resizable: true, sortable: true, filter: 'agTextColumnFilter', floatingFilter: true }}
                rowHeight={38}
                headerHeight={36}
                floatingFiltersHeight={32}
                pagination={true}
                paginationPageSize={100}
              />
            )
          ) : loading ? (
            <div className="flex items-center justify-center h-full"><LoadingNote /></div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-2">
              <p className="text-sm">Run Auto-Mapping to populate this view</p>
            </div>
          ) : (
            <AgGridReact
              ref={gridRef}
              rowData={filteredRows}
              columnDefs={colDefs}
              quickFilterText={quickFilter}
              getRowClass={(p) => {
                if (p.node?.rowPinned) return 'pinned-total-row'
                return ROW_CLASS[p.data?.status] || ''
              }}
              rowSelection="multiple"
              suppressRowClickSelection={true}
              onSelectionChanged={onSelectionChanged}
              pinnedBottomRowData={pinnedBottomRowData}
              pagination={true}
              paginationPageSize={100}
              defaultColDef={{
                resizable: true, sortable: true, wrapHeaderText: true,
                filter: 'agTextColumnFilter', floatingFilter: true
              }}
              rowHeight={30}
              headerHeight={52}
              floatingFiltersHeight={30}
              suppressHorizontalScroll={defaultsFit}
              onGridSizeChanged={(e) => setGridWidth(e.clientWidth)}
              onFirstDataRendered={autoFitAmounts}
              tooltipShowDelay={300}
            />
          )}
        </div>

        {/* Selection bar: floats at the bottom of the grid only while rows are ticked, so it takes no room above the grid.
            A mapping dropdown still applies to every ticked row. */}
        {view !== 'Remarks' && selectedRows.length > 0 && (
          <div role="toolbar" aria-label="Selected ledgers" data-testid="selection-bar"
            className="absolute bottom-12 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-xl bg-slate-900 py-1.5 pl-3.5 pr-2 text-xs text-white shadow-lg">
            <strong>{selectedRows.length} selected</strong>
            <button type="button" onClick={handleBulkApprove} className="fsr-keep h-7 rounded-lg bg-green-700 px-2.5 font-medium text-white hover:bg-green-600">✓ Approve</button>
            <button type="button" onClick={() => setShowBulkOverride(true)} className="fsr-keep h-7 rounded-lg border border-slate-300 bg-white px-2.5 font-medium text-slate-900 hover:bg-slate-100">Override</button>
            <button type="button" onClick={handleMarkReview} className="fsr-keep h-7 rounded-lg border border-slate-300 bg-white px-2.5 font-medium text-slate-900 hover:bg-slate-100">Needs review</button>
            <button type="button" onClick={handleDeselectAll} aria-label="Clear selection" title="Clear selection" className="fsr-keep h-7 rounded-lg px-2 text-slate-200 hover:text-white">✕</button>
          </div>
        )}
      </div>

      {/* ── Modals ── */}
      {ajeDialog && (
        <AJEDialog
          tb={activeTB} tbLabel={tbDisplayName(activeTB)} period={ajePeriod}
          entries={ajeEntries} ledgers={ajeLedgers}
          mode={ajeDialog.mode} entry={ajeDialog.entry}
          engagementId={fsAdjustmentEngagementId(currentEngagement, entity?.client_id, ajePeriod?.year_label)}
          onClose={() => setAjeDialog(null)}
          onSaved={async () => { await loadAje(); await loadRows(activeTB.id); await refreshAdjSummary() }}
        />
      )}
      {ajeRegisterOpen && (
        <AJERegister
          entries={ajeEntries} period={ajePeriod}
          onClose={() => setAjeRegisterOpen(false)}
          onView={(e) => openAjeDialog('view', e)}
          onEdit={(e) => { setAjeRegisterOpen(false); openAjeDialog('edit', e) }}
          onChanged={async () => { await loadAje(); await loadRows(activeTB.id); await refreshAdjSummary() }}
        />
      )}
      {remarkRow && activeTB?.id && (
        <RemarkCell
          hideTrigger forceOpen
          tbId={activeTB.id} scope="tb" scopeKey={remarkRow.ledger_code || remarkRow.name}
          initialValue={getRemark('tb', remarkRow.ledger_code || remarkRow.name)}
          onSaved={(scope, key, value) => { onRemarkSaved(scope, key, value); if (view === 'Remarks') loadRemarkData() }}
          label={remarkRow.name}
          onClose={() => setRemarkRow(null)}
        />
      )}
      {addLedgerOpen && (
        <OverrideModal
          askLedger
          row={{ id: null, name: '' }}
          entity={entity}
          rsId={activeRsId || null}
          onSave={handleAddLedgerSave}
          onClose={() => setAddLedgerOpen(false)}
        />
      )}
      {overrideRow && (
        <OverrideModal
          row={overrideRow}
          entity={entity}
          rsId={activeRsId || null}
          onSave={handleOverrideSave}
          onClose={() => setOverrideRow(null)}
        />
      )}

      {conflictRow && (
        <ConflictModal
          row={conflictRow}
          onResolve={handleConflictResolve}
          onClose={() => setConflictRow(null)}
        />
      )}

      {discrepancyRow && (
        <DiscrepancyModal
          row={discrepancyRow}
          onResolve={handleDiscrepancyResolve}
          onClose={() => setDiscrepancyRow(null)}
        />
      )}

      {showBulkOverride && (
        <BulkOverrideModal
          selectedRows={selectedRows}
          entity={entity}
          rsId={activeRsId || null}
          onDone={handleBulkDone}
          onClose={() => setShowBulkOverride(false)}
        />
      )}

      {confirmClear && (
        <div className="modal-backdrop" onClick={() => setConfirmClear(false)}>
          <div className="modal-box max-w-sm" onClick={e => e.stopPropagation()}>
            <h2 className="text-base font-bold text-red-700 mb-2">Clear All Mappings?</h2>
            <p className="text-sm text-gray-600 mb-3">
              This will delete all <span className="font-semibold">{rows.length}</span> mapping
              results for this Trial Balance. The TB rows themselves will not be affected.
            </p>
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 mb-4">
              All approvals, overrides and conflict resolutions will be lost. This cannot be undone.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmClear(false)}
                className="flex-1 py-2 border border-gray-300 text-gray-600 rounded text-sm hover:bg-gray-50 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleClearMappings}
                disabled={clearing}
                className="flex-1 py-2 bg-red-600 text-white rounded text-sm font-medium hover:bg-red-700 disabled:opacity-40 transition"
              >
                {clearing ? 'Clearing…' : 'Yes, Clear'}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  )
}
