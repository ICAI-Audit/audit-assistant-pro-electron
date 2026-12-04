import React, { useState, useEffect, useRef } from 'react'
import * as XLSX from 'xlsx-js-style'
import { Download, FileSpreadsheet, Info, Upload } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import PYTBSelector from '../shared/PYTBSelector'
import ConfirmDialog from '@/components/shared/ConfirmDialog'
import { buildStockBlankTemplate, buildStockFilledWorkbook, parseStockWorkbook, stockExcelSpec } from './stockWorkbook'
import { finishWorkbook } from '../../utils/veraExcel'
import { fsgApi } from '../../api.js'
import {
  INVENTORY_TYPES, HEAD_TYPES, cleanHead, headKey, hasFigures, typesNeedingHead, headsToSave,
  stockDestination, RAW_FALLBACK_HINT, headOptions, snapHead, filterHeadOptions,
} from './stockHeads'

// Category labels used by an earlier version of this form. Rows saved back
// then are still sitting in the database under these old names — without
// this normalisation they become invisible (no longer match any of the 8
// rows above) while still being summed into the Total, which is exactly the
// "Total has a value but every row above shows 0" bug this fixes.
const LEGACY_ALIASES = {
  'work-in-progress': 'Work in Progress',
  'stores and spares': 'Stores & Spares',
  'others (specify nature)': 'Others',
  'uncategorised inventory': 'Uncategorised Stock',
}

function normalizeCategory(raw) {
  const trimmed = (raw || '').trim()
  const lower = trimmed.toLowerCase()
  const exact = INVENTORY_TYPES.find(t => t.toLowerCase() === lower)
  if (exact) return exact
  if (LEGACY_ALIASES[lower]) return LEGACY_ALIASES[lower]
  return trimmed // genuinely unrecognised — surfaced separately, never silently folded in
}

// Where each type of inventory is adjusted in the Profit and Loss (the Adjusted in (P&L) column). Shown from the column heading.
const WHERE_EACH_TYPE_GOES = [
  ['Raw Materials', 'Cost of materials consumed'],
  ['Work in Progress, Finished Goods, Stock-in-Trade, Uncategorised', 'Changes in inventories'],
  ['Stores & Spares, Loose Tools, Others', 'An Other expenses line you name'],
]

function AdjustedInHelp() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Where each type goes" title="Where each type goes"
          className="fsr-keep ml-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 align-middle text-blue-700 transition-colors hover:bg-blue-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600">
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-4 text-sm">
        <h4 className="mb-2 flex items-center gap-2 font-semibold text-slate-900"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-blue-600" />Where each type goes</h4>
        <ul className="m-0 list-none rounded-lg border border-slate-200 bg-white px-3 p-0">
          {WHERE_EACH_TYPE_GOES.map(([type, where]) => (
            <li key={type} className="flex items-start justify-between gap-4 border-b border-slate-100 py-1.5 last:border-0">
              <span className="font-medium text-slate-900">{type}</span>
              <span className="text-right text-slate-600">{where}</span>
            </li>
          ))}
        </ul>
        <p className="m-0 mt-2 text-slate-600">Raw Materials go to Changes in inventories when there is no Cost of materials line, and for a Trader. For the Other expenses types, type the line (for example Consumption of stores and spare parts); Opening minus Closing is added into it.</p>
      </PopoverContent>
    </Popover>
  )
}

function numFmt(v) {
  if (!v || v === 0) return ''
  return Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// Loads a TB's saved stock rows into { [inventoryType]: amount } maps for
// opening/closing (current year, and — for the active TB — the manually
// typed Previous Year figures kept on this same TB, used only when there's
// no separate comparative TB to pull PY from). Legacy category labels are
// normalised to the current canonical set (see LEGACY_ALIASES) so old data
// isn't invisible. `heads` is { category: Other-expenses head } for Stores &
// Spares / Loose Tools / Others, as saved on their stock rows (0.1.93).
export async function loadStockMaps(tbId) {
  const rows = await fsgApi?.getStockRows(tbId)
  const op = {}, cl = {}
  const pyOp = {}, pyCl = {}
  const heads = {}
  const noteHead = (type, r) => {
    const h = cleanHead(r.stock_head)
    if (h && HEAD_TYPES.includes(type) && !heads[type]) heads[type] = h
  }
  for (const r of (rows || [])) {
    if (r.name.startsWith('Opening Stock - ')) {
      const type = normalizeCategory(r.name.replace('Opening Stock - ', ''))
      op[type] = (op[type] || 0) + Math.abs(parseFloat(r.closing_balance) || 0)
      noteHead(type, r)
    } else if (r.name.startsWith('Closing Stock - PL - ')) {
      const type = normalizeCategory(r.name.replace('Closing Stock - PL - ', ''))
      cl[type] = (cl[type] || 0) + Math.abs(parseFloat(r.closing_balance) || 0)
      noteHead(type, r)
    } else if (r.name.startsWith('Closing Stock - BS - ')) {
      noteHead(normalizeCategory(r.name.replace('Closing Stock - BS - ', '')), r)
    } else if (r.name.startsWith('PY Opening Stock - ')) {
      const type = normalizeCategory(r.name.replace('PY Opening Stock - ', ''))
      pyOp[type] = (pyOp[type] || 0) + Math.abs(parseFloat(r.closing_balance) || 0)
      noteHead(type, r)
    } else if (r.name.startsWith('PY Closing Stock - ')) {
      const type = normalizeCategory(r.name.replace('PY Closing Stock - ', ''))
      pyCl[type] = (pyCl[type] || 0) + Math.abs(parseFloat(r.closing_balance) || 0)
      noteHead(type, r)
    }
  }
  return { op, cl, pyOp, pyCl, heads }
}

// ── The box that asks which Other-expenses head a category is adjusted in ─────────
// Stores & Spares / Loose Tools / Others: the line of the Other expenses note their Opening - Closing is added into. It turns red as
// soon as the row has an amount and no head. Clicking it lists last year's head, the lines this Trial Balance's Other expenses already
// has, and the standard Other-expenses captions of the mapping; anything else typed is taken as a head of the CA's own.
export function HeadPicker({ type, value, onChange, options, needed, lastYear = '' }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(value || '')
  const [typed, setTyped] = useState(false)     // the CA is typing: filter the list by it
  const [active, setActive] = useState(-1)
  const wrapRef = useRef(null)
  const missing = !!needed && !cleanHead(value)
  const shown = typed ? filterHeadOptions(options, text) : options
  const isNew = typed && !!cleanHead(text) && !options.some(o => headKey(o.name) === headKey(text))
  // The matches first (so the first arrow-down lands on one), then what was typed, as a head of its own.
  const rows = [
    ...shown.map(o => ({ kind: 'opt', name: o.name, group: o.group })),
    ...(isNew ? [{ kind: 'new', name: cleanHead(text) }] : []),
  ]

  // The box shows what is saved, except while the CA is in it.
  useEffect(() => { if (!open) setText(value || '') }, [value, open])

  const finish = (t) => {
    const v = snapHead(t, options)
    onChange(v)
    setText(v)
    setTyped(false)
    setOpen(false)
    setActive(-1)
  }
  // A click anywhere else keeps what was typed (or just closes the list).
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        if (typed) finish(text); else { setOpen(false); setActive(-1) }
      }
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open, typed, text, options, onChange])

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(rows.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(-1, a - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); finish(active >= 0 && rows[active] ? rows[active].name : text) }
    else if (e.key === 'Escape') { setOpen(false); setTyped(false); setText(value || ''); setActive(-1) }
    else if (e.key === 'Tab' && typed) finish(text)
  }

  let lastGroup = null
  return (
    <div ref={wrapRef} className="relative" data-head-picker={type}>
      <div className="flex items-center gap-1">
        <input
          type="text"
          value={text}
          placeholder={needed ? 'Name the Other Expenses head…' : 'Name the line…'}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}   // the box keeps focus after a head is chosen, so a second click brings no focus event
          onChange={e => { setText(e.target.value); setTyped(true); setOpen(true); setActive(-1) }}
          onKeyDown={onKeyDown}
          aria-label={`Other Expenses head for ${type}`}
          aria-invalid={missing}
          className={`h-7 w-full rounded-md border px-2 text-sm focus:ring-2 focus:ring-blue-400 focus:outline-none ${missing ? 'border-red-400 bg-red-50' : 'border-gray-300'}`}
        />
        {cleanHead(value) && (
          <button type="button" title="Clear" aria-label={`Clear the head for ${type}`}
            onMouseDown={e => { e.preventDefault(); onChange(''); setText(''); setTyped(false) }}
            className="text-gray-400 hover:text-red-600 text-sm leading-none px-1">×</button>
        )}
      </div>
      {missing && (
        <div className="text-sm text-red-600 mt-0.5">
          Needed: the Other expenses line its Opening and Closing stock is adjusted in.
          {lastYear && (
            <> <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => finish(lastYear)}
              className="text-blue-700 hover:underline">Use last year&apos;s: {lastYear}</button></>
          )}
        </div>
      )}
      {open && (
        <div className="absolute z-20 left-0 right-0 mt-0.5 bg-white border border-gray-300 rounded shadow-lg max-h-60 overflow-auto text-sm">
          {rows.length === 0 && <div className="px-2 py-1.5 text-sm text-gray-400">Type a name to use as the head.</div>}
          {rows.map((r, i) => {
            const header = r.kind === 'opt' && r.group !== lastGroup ? r.group : null
            if (r.kind === 'opt') lastGroup = r.group
            return (
              <React.Fragment key={`${r.kind}-${r.name}`}>
                {header && <div className="px-2 py-0.5 text-sm font-semibold uppercase tracking-wide text-gray-400 bg-gray-50">{header}</div>}
                <div
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={e => { e.preventDefault(); finish(r.name) }}
                  onMouseEnter={() => setActive(i)}
                  className={`px-2 py-1 cursor-pointer ${i === active ? 'bg-blue-100' : 'hover:bg-blue-50'} ${r.kind === 'new' ? 'text-blue-800' : 'text-gray-700'}`}
                >
                  {r.kind === 'new' ? <>Use &ldquo;{r.name}&rdquo; as a new head</> : r.name}
                </div>
              </React.Fragment>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── The category table ────────────────────────────────────────────────────────────
// footer (optional): the Total / Total as per Trial Balance / Difference rows.
export function StockTable({ opening, closing, pyOpening, pyClosing, heads, pyHeads, headChoices, businessType, pyLoading, onValue, onHead, footer }) {
  const maps = { opening, closing, pyOpening, pyClosing }
  const diffCell = (d) => (
    <td className={`py-1 px-2 text-right font-mono ${d === null ? 'text-gray-300' : Math.abs(d) < 0.01 ? 'text-green-700' : 'text-red-600'}`}>
      {d === null ? '—' : Math.abs(d) < 0.01 ? <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-sm font-semibold">✓ 0.00</span> : numFmt(d)}
    </td>
  )
  const amountInput = (section, value, type) => (
    <input
      type="number"
      step="0.01"
      value={value[type] || ''}
      onChange={e => onValue(section, type, e.target.value)}
      aria-label={`${type} ${{ opening: 'current year opening', closing: 'current year closing', pyOpening: 'previous year opening', pyClosing: 'previous year closing' }[section]}`}
      className={`h-7 w-full rounded-md border px-2 text-right text-sm tabular-nums transition-colors placeholder:text-slate-400 focus:ring-2 focus:ring-brand focus:outline-none ${value[type] ? 'border-blue-300 bg-blue-50/50 font-semibold text-slate-900' : 'border-slate-300 bg-white'}`}
      placeholder="0.00"
    />
  )
  return (
    <table className="fsr-rise mb-2 w-full table-fixed overflow-hidden rounded-xl border border-slate-200 bg-white text-sm shadow-sm [&_th]:!text-sm [&_td]:!text-sm [&_td_*]:!text-sm [&_td_input]:!text-sm">
      <thead>
        <tr className="bg-gradient-to-b from-slate-50 to-slate-100">
          <th rowSpan={2} className="text-left py-1 px-3 font-semibold text-slate-700 align-bottom border-b border-slate-200 w-[17%]">Types of Inventory</th>
          <th colSpan={2} className="text-center py-0.5 px-2 text-sm font-semibold text-slate-700 border-b border-l border-slate-200">Current Year</th>
          <th colSpan={2} className="text-center py-0.5 px-2 text-sm font-semibold text-slate-700 border-b border-l border-slate-200">Previous Year</th>
          <th rowSpan={2} className="text-left py-1 px-3 font-semibold text-slate-700 align-bottom border-b border-l border-slate-200 w-[23%]">Adjusted in (P&amp;L)<AdjustedInHelp /></th>
        </tr>
        <tr className="bg-gradient-to-b from-slate-50 to-slate-100">
          <th className="text-right py-0.5 px-2 text-sm font-semibold text-slate-700 border-l border-slate-200 w-[15%]">Opening Balance</th>
          <th className="text-right py-0.5 px-2 text-sm font-semibold text-slate-700 w-[15%]">Closing Balance</th>
          <th className="text-right py-0.5 px-2 text-sm font-semibold text-slate-700 border-l border-slate-200 w-[15%]">Opening Balance</th>
          <th className="text-right py-0.5 px-2 text-sm font-semibold text-slate-700 w-[15%]">Closing Balance</th>
        </tr>
      </thead>
      <tbody>
        {INVENTORY_TYPES.map((type, i) => {
          const dest = stockDestination(type, businessType)
          return (
            <tr key={type} className={`transition-colors hover:bg-blue-50/50 ${i % 2 === 0 ? 'bg-white' : 'bg-slate-50/60'}`}>
              <td className="py-1 px-3 text-slate-800 align-middle">{type}</td>
              <td className="py-1 px-2 border-l border-slate-100 align-middle">{amountInput('opening', opening, type)}</td>
              <td className="py-1 px-2 align-middle">{amountInput('closing', closing, type)}</td>
              <td className="py-1 px-2 border-l border-slate-100 align-middle">
                {pyLoading ? <div className="text-right text-gray-400 text-sm py-1">…</div> : amountInput('pyOpening', pyOpening, type)}
              </td>
              <td className="py-1 px-2 align-middle">
                {pyLoading ? <div className="text-right text-gray-400 text-sm py-1">…</div> : amountInput('pyClosing', pyClosing, type)}
              </td>
              {dest ? (
                <td className="py-1 px-3 border-l border-slate-100 text-sm text-slate-600 align-middle">
                  {dest}
                  {type === 'Raw Materials' && dest === 'Cost of materials consumed' && (
                    <span className="block text-sm text-gray-400">({RAW_FALLBACK_HINT})</span>
                  )}
                </td>
              ) : (
                <td className="py-1 px-2 border-l border-slate-100 align-middle">
                  <HeadPicker
                    type={type}
                    value={(heads || {})[type] || ''}
                    onChange={v => onHead(type, v)}
                    options={headOptions({ lastYear: (pyHeads || {})[type], inTB: (headChoices || {}).inTB, standard: (headChoices || {}).standard })}
                    needed={hasFigures(type, maps)}
                    lastYear={cleanHead((pyHeads || {})[type])}
                  />
                </td>
              )}
            </tr>
          )
        })}

        {footer && (
          <>
            <tr className="bg-blue-100 font-bold">
              <td className="py-1.5 px-3 text-blue-800">Total</td>
              <td className="py-1.5 px-2 text-right font-mono text-blue-800 border-l border-blue-200">{numFmt(footer.totOpening) || '0.00'}</td>
              <td className="py-1.5 px-2 text-right font-mono text-blue-800">{numFmt(footer.totClosing) || '0.00'}</td>
              <td className="py-1.5 px-3 text-right font-mono text-blue-800 border-l border-blue-200">{numFmt(footer.totPyOpening) || '0.00'}</td>
              <td className="py-1.5 px-3 text-right font-mono text-blue-800">{numFmt(footer.totPyClosing) || '0.00'}</td>
              <td className="border-l border-blue-200" />
            </tr>

            <tr className="bg-gray-100 font-bold">
              <td className="py-1.5 px-3 text-gray-800">Total as per Trial Balance</td>
              <td className="py-1.5 px-2 text-right font-mono border-l border-gray-200">
                {footer.tbCurOpening === null ? '—' : (numFmt(footer.tbCurOpening) || '0.00')}
                {footer.tbCheck?.embeddedOpeningFromTally && (
                  <span className="ml-1 text-sm font-normal text-blue-600 align-middle" title="Resolved from Tally at import (P&L / Stock-in-Hand ledger / Stock Items), not a TB ledger — bifurcate it into the categories above.">Tally</span>
                )}
              </td>
              <td className="py-1.5 px-2 text-right font-mono">
                {footer.tbCurClosing === null ? '—' : (numFmt(footer.tbCurClosing) || '0.00')}
                {footer.tbCheck?.embeddedClosingFromTally && (
                  <span className="ml-1 text-sm font-normal text-blue-600 align-middle" title="Pulled from Tally's Stock Items (aggregate value), not a TB ledger — bifurcate it into the categories above.">Tally</span>
                )}
              </td>
              <td className="py-1.5 px-2 text-right font-mono border-l border-gray-200">{footer.tbPyOpening === null ? '—' : (numFmt(footer.tbPyOpening) || '0.00')}</td>
              <td className="py-1.5 px-2 text-right font-mono">{footer.tbPyClosing === null ? '—' : (numFmt(footer.tbPyClosing) || '0.00')}</td>
              <td className="border-l border-gray-200" />
            </tr>

            <tr className="font-bold border-t-2 border-gray-300">
              <td className="py-1.5 px-3 text-gray-800">Difference</td>
              {diffCell(footer.diffCurOpening)}
              {diffCell(footer.diffCurClosing)}
              {diffCell(footer.diffPyOpening)}
              {diffCell(footer.diffPyClosing)}
              <td className="border-l border-gray-200 align-middle">
                {(() => {
                  const ds = [footer.diffCurOpening, footer.diffCurClosing, footer.diffPyOpening, footer.diffPyClosing].filter(d => d !== null && d !== undefined)
                  if (!ds.length) return null
                  const tied = ds.every(d => Math.abs(d) < 0.01)
                  return (
                    <span role="status" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-semibold ${tied ? 'bg-green-100 text-green-900' : 'bg-amber-100 text-amber-900'}`}>
                      {tied ? '✓ Agrees to the Trial Balance' : '⚠ Not yet agreed to the Trial Balance'}
                    </span>
                  )
                })()}
              </td>
            </tr>
          </>
        )}
      </tbody>
    </table>
  )
}

export default function StockPage({ entity, activeTB, prevTB, onPrevTBChange }) {
  const tbId = activeTB?.id
  const pyTbId = prevTB?.id
  // Previous Year figures are ALWAYS editable — a TB never carries its own
  // Opening/Closing Stock bifurcation any more than the current year's does,
  // so whichever TB is playing "Previous Year" here needs the exact same
  // entry + reconciliation treatment. What differs is only the SAVE TARGET:
  //   - No separate comparative TB selected → PY is typed here and saved
  //     onto THIS TB (bundled into the main Save button, as before).
  //   - A separate comparative TB IS selected → PY here is that OTHER TB's
  //     own Stock form, edited for convenience without switching to it;
  //     saving writes to pyTbId via its own Save Previous Year button, and
  //     participates in THAT TB's own litmus reconciliation (see
  //     handleSavePY) so its own Balance Sheet can tally too.
  const [opening, setOpening] = useState({})       // current year — editable
  const [closing, setClosing] = useState({})       // current year — editable
  const [pyOpening, setPyOpening] = useState({})   // previous year — editable
  const [pyClosing, setPyClosing] = useState({})   // previous year — editable
  // The Other-expenses head each of Stores & Spares / Loose Tools / Others is adjusted in (0.1.93), the previous year's TB's heads (offered
  // first), and what the pick-list offers besides.
  const [heads, setHeads] = useState({})
  const [pyHeads, setPyHeads] = useState({})
  const [headChoices, setHeadChoices] = useState({ inTB: [], standard: [] })
  // "Total as per Trial Balance" — per the CA's litmus test, this is
  // AUTO-COMPUTED from the TB's own data (a ledger literally named "Opening
  // Stock"/"Closing Stock"), not typed in. See tb:getOpeningStockCheck.
  const [tbCheck, setTbCheck] = useState(null)     // current TB's litmus check
  const [pyTbCheck, setPyTbCheck] = useState(null) // comparative TB's litmus check
  const [saving, setSaving]   = useState(false)
  const [loading, setLoading] = useState(true)
  const [pyLoading, setPyLoading] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError]     = useState('')

  // Load current year stock rows (and, when no comparative TB is selected,
  // this TB's own manually-typed PY figures) whenever the active TB — or
  // whether a comparative TB is selected at all — changes.
  useEffect(() => {
    if (!tbId) { setLoading(false); return }
    setLoading(true)
    Promise.all([
      loadStockMaps(tbId),
      fsgApi?.getOpeningStockCheck(tbId).catch(() => null),
    ]).then(([{ op, cl, pyOp, pyCl, heads: savedHeads }, check]) => {
      setOpening(op)
      setClosing(cl)
      setHeads(savedHeads || {})
      setTbCheck(check)
      if (!pyTbId) { setPyOpening(pyOp); setPyClosing(pyCl) }
    }).catch(() => {}).finally(() => setLoading(false))
  }, [tbId, pyTbId])

  // The lines this Trial Balance's Other expenses already has, and the standard Other-expenses captions of its mapping.
  useEffect(() => {
    if (!tbId) { setHeadChoices({ inTB: [], standard: [] }); return undefined }
    let alive = true
    Promise.resolve(fsgApi?.getOtherExpenseHeads?.(tbId))
      .then(r => { if (alive && r) setHeadChoices({ inTB: r.inTB || [], standard: r.standard || [] }) })
      .catch(() => {})
    return () => { alive = false }
  }, [tbId])

  // Load previous year stock rows (read-only comparative) whenever the PY TB changes
  useEffect(() => {
    if (!pyTbId) { setPyTbCheck(null); setPyHeads({}); return }
    setPyLoading(true)
    Promise.all([
      loadStockMaps(pyTbId),
      fsgApi?.getOpeningStockCheck(pyTbId).catch(() => null),
    ]).then(([{ op, cl, heads: savedHeads }, check]) => {
      setPyOpening(op)
      setPyClosing(cl)
      setPyHeads(savedHeads || {})
      setPyTbCheck(check)
    }).catch(() => {}).finally(() => setPyLoading(false))
  }, [pyTbId])

  const SETTERS = { opening: setOpening, closing: setClosing, pyOpening: setPyOpening, pyClosing: setPyClosing }
  const setVal = (section, type, val) => {
    SETTERS[section](prev => ({ ...prev, [type]: val }))
  }
  const setHead = (type, val) => setHeads(prev => ({ ...prev, [type]: val }))

  const total = (obj) => Object.values(obj).reduce((s, v) => s + (parseFloat(v) || 0), 0)

  const totOpening   = total(opening)
  const totClosing   = total(closing)
  const totPyOpening = total(pyOpening)
  const totPyClosing = total(pyClosing)

  // Entries that survived normalizeCategory() unrecognised — a genuinely
  // unknown category label sitting in the database (not one of the 8 known
  // types, and not a known legacy rename). These still count toward the
  // Total above (nothing is silently dropped from what's shown) but are
  // called out explicitly instead of being invisible, and get cleared out
  // the next time "Save Stock Entries" is clicked (handleSave only persists
  // the 8 known categories).
  const knownSet = new Set(INVENTORY_TYPES)
  const strayTypes = [...new Set([...Object.keys(opening), ...Object.keys(closing)])]
    .filter(t => !knownSet.has(t))

  const diff = (colTotal, tbVal) => {
    if (tbVal === null || tbVal === undefined) return null
    return colTotal - tbVal
  }
  const tbCurOpening = tbCheck ? tbCheck.embeddedOpening : null
  const tbCurClosing = tbCheck ? tbCheck.embeddedClosing : null
  // T-104 (owner, 1 December 2026): the Previous Year comes from a Previous Year TB or what is typed here (Manual
  // PY) - this TB's own opening stock is not last year's figure, so with no Previous Year TB there is nothing to
  // reconcile the Previous Year columns against ("—").
  const tbPyOpening  = pyTbCheck ? pyTbCheck.embeddedOpening : null
  const tbPyClosing  = pyTbCheck ? pyTbCheck.embeddedClosing : null
  const diffCurOpening = diff(totOpening, tbCurOpening)
  const diffCurClosing = diff(totClosing, tbCurClosing)
  const diffPyOpening  = diff(totPyOpening, tbPyOpening)
  const diffPyClosing  = diff(totPyClosing, tbPyClosing)

  // Saves Current Year (always onto tbId) and, in the SAME click, Previous
  // Year too — bundled into tbId when there's no separate comparative TB
  // selected, or written directly to that comparative TB (pyTbId) otherwise.
  // Previously this required two separate buttons/clicks; one is enough.
  const [confirmOpen, setConfirmOpen] = useState(false)   // the "figures do not agree" confirmation
  const handleSave = async (confirmed = false) => {
    if (!tbId) return
    // Stores & Spares / Loose Tools / Others with an amount must say which line of the Other expenses note they are adjusted in.
    const allMaps = { opening, closing, pyOpening, pyClosing }
    const missing = typesNeedingHead(allMaps, heads)
    if (missing.length) {
      setSuccess('')
      setError(`Name the Other Expenses head for ${missing.join(' and ')} before saving: the line of the Other expenses note that its Opening and Closing stock is adjusted in (for example Consumption of stores and spare parts).`)
      return
    }
    // Saving is allowed while the figures do not agree to the Trial Balance, after a clear confirmation.
    const diffs = [diffCurOpening, diffCurClosing, diffPyOpening, diffPyClosing].filter(d => d !== null && d !== undefined)
    if (confirmed !== true && diffs.some(d => Math.abs(d) >= 0.01)) { setConfirmOpen(true); return }
    setConfirmOpen(false)
    setSaving(true)
    setError('')
    try {
      // Only the 8 known categories are ever written back — saveStock
      // replaces ALL stock rows for this TB, so any stray/legacy-labelled
      // entry still lingering (see strayTypes above) is dropped here rather
      // than being re-saved under its old, unrecognised name.
      const pick = (obj) => Object.fromEntries(INVENTORY_TYPES.map(t => [t, obj[t] ?? '']).filter(([, v]) => v !== ''))
      const stockData = { opening: pick(opening), closing: pick(closing), heads: headsToSave(allMaps, heads) }
      if (!pyTbId) {
        stockData.pyOpening = pick(pyOpening)
        stockData.pyClosing = pick(pyClosing)
      }
      const saves = [fsgApi?.saveStock({ tbId, stockData })]
      if (pyTbId) {
        saves.push(fsgApi?.saveStock({
          tbId: pyTbId,
          stockData: { opening: pick(pyOpening), closing: pick(pyClosing), heads: headsToSave({ opening: pyOpening, closing: pyClosing }, heads) },
        }))
      }
      await Promise.all(saves)
      setSuccess('Stock entries saved. Re-run mapping to include stock in financial statements.')
      const [{ op, cl, pyOp, pyCl, heads: savedHeads }, check] = await Promise.all([
        loadStockMaps(tbId),
        fsgApi?.getOpeningStockCheck(tbId).catch(() => null),
      ])
      setOpening(op)
      setClosing(cl)
      setHeads(savedHeads || {})
      setTbCheck(check)
      if (!pyTbId) {
        setPyOpening(pyOp); setPyClosing(pyCl)
      } else {
        const [{ op: pyOp2, cl: pyCl2, heads: pyHeads2 }, pyCheck] = await Promise.all([
          loadStockMaps(pyTbId),
          fsgApi?.getOpeningStockCheck(pyTbId).catch(() => null),
        ])
        setPyOpening(pyOp2)
        setPyClosing(pyCl2)
        setPyHeads(pyHeads2 || {})
        setPyTbCheck(pyCheck)
      }
    } catch (err) {
      setError('Failed to save stock: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  // T-047: finished in the VERA style (How to Fill sheet, blue headers, yellow input cells) — utils/veraExcel.js.
  const saveWorkbook = async (wb, defaultPath, mode) => {
    const buf = await finishWorkbook(wb, stockExcelSpec(mode))
    const result = await fsgApi?.saveFileDialog({
      defaultPath, filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }],
    })
    if (result?.filePath && buf) {
      await fsgApi?.writeFile(result.filePath, Array.from(new Uint8Array(buf)))
      return result.filePath
    }
    return null
  }

  const downloadBlankTemplate = async () => {
    try {
      const path = await saveWorkbook(buildStockBlankTemplate(), 'Inventory_Template.xlsx', 'template')
      if (path) setSuccess('Blank template saved.')
    } catch (err) { setError('Download failed: ' + (err?.message || '')) }
  }

  const downloadFilled = async () => {
    try {
      const eName = (entity?.name || 'Entity').replace(/[^A-Za-z0-9]+/g, '_')
      const path = await saveWorkbook(
        buildStockFilledWorkbook(opening, closing, pyOpening, pyClosing, true, heads),
        `${eName}_Inventory_Filled.xlsx`, 'filled'
      )
      if (path) setSuccess('Filled stock form saved — keep this safe before re-uploading a Trial Balance.')
    } catch (err) { setError('Download failed: ' + (err?.message || '')) }
  }

  const uploadFilled = async () => {
    try {
      const result = await fsgApi?.openFileDialog({
        filters: [{ name: 'Excel Workbook', extensions: ['xlsx', 'xls'] }],
        properties: ['openFile'],
      })
      const filePath = result?.filePaths?.[0]
      if (!filePath) return
      const bytes = await fsgApi?.readFile(filePath)
      const wb = XLSX.read(new Uint8Array(bytes), { type: 'array' })
      const parsed = parseStockWorkbook(wb)
      setOpening(prev => ({ ...prev, ...parsed.opening }))
      setClosing(prev => ({ ...prev, ...parsed.closing }))
      setPyOpening(prev => ({ ...prev, ...parsed.pyOpening }))
      setPyClosing(prev => ({ ...prev, ...parsed.pyClosing }))
      setHeads(prev => ({ ...prev, ...parsed.heads }))
      let msg = 'Loaded from Excel — review below, then click "Save Stock Entries" to persist.'
      if (parsed.unrecognised.length > 0) msg += ` Ignored unrecognised type(s): ${parsed.unrecognised.join(', ')}.`
      setSuccess(msg)
    } catch (err) { setError('Upload failed: ' + (err?.message || '')) }
  }

  useEffect(() => {
    if (!success) return
    const t = setTimeout(() => setSuccess(''), 4000)
    return () => clearTimeout(t)
  }, [success])

  if (!tbId) {
    return (
      <div className="flex flex-col h-full p-4">
        <div className="text-amber-600 text-sm bg-amber-50 border border-amber-200 rounded px-3 py-2">
          No Trial Balance selected — go to Trial Balance to select one before entering Stock details.
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-gray-400">Loading stock data…</div>
    )
  }

  return (
    <div className="fsr-stock grid h-full min-h-0 grid-cols-[minmax(0,1fr)_21rem] gap-3 overflow-hidden px-4 pb-2 pt-2">
      <div className="flex min-h-0 min-w-0 flex-col">
      <div className="mb-3 flex flex-nowrap items-center justify-end gap-3">
        <div className="flex min-w-0 flex-nowrap items-center gap-2">
          <div role="group" aria-label="Excel" className="fsr-keep inline-flex shrink-0 divide-x divide-white overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <button type="button" onClick={downloadBlankTemplate} className="fsr-keep inline-flex h-8 items-center gap-2 whitespace-nowrap px-3.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 bg-blue-50 text-blue-800 hover:bg-blue-100 focus-visible:outline-blue-600" title="An empty Excel file to fill in"><FileSpreadsheet className="h-4 w-4 text-blue-600" aria-hidden="true" />Blank Template</button>
            <button type="button" onClick={downloadFilled} className="fsr-keep inline-flex h-8 items-center gap-2 whitespace-nowrap px-3.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 focus-visible:outline-emerald-600" title="Keep this before re-uploading a Trial Balance"><Download className="h-4 w-4 text-emerald-600" aria-hidden="true" />Download Filled</button>
            <button type="button" onClick={uploadFilled} className="fsr-keep inline-flex h-8 items-center gap-2 whitespace-nowrap px-3.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 bg-amber-50 text-amber-800 hover:bg-amber-100 focus-visible:outline-amber-600" title="Upload the filled file, then Save"><Upload className="h-4 w-4 text-amber-600" aria-hidden="true" />Upload from Excel</button>
          </div>
          <span aria-hidden="true" className="h-6 w-px shrink-0 bg-slate-200" />
          <PYTBSelector entity={entity} currentTBId={tbId} prevTB={prevTB} onChange={onPrevTBChange} compact />
        </div>
      </div>

      <div>
      <div className="min-w-0" style={{ maxWidth: '1080px' }}>
        <StockTable
          opening={opening} closing={closing} pyOpening={pyOpening} pyClosing={pyClosing}
          heads={heads} pyHeads={pyHeads} headChoices={headChoices}
          businessType={entity?.business_type} pyLoading={pyLoading}
          onValue={setVal} onHead={setHead}
          footer={{
            totOpening, totClosing, totPyOpening, totPyClosing,
            tbCheck, tbCurOpening, tbCurClosing, tbPyOpening, tbPyClosing,
            diffCurOpening, diffCurClosing, diffPyOpening, diffPyClosing,
          }}
        />


        <div className="mb-3 flex justify-end">
          <button onClick={() => handleSave()} disabled={saving}
            className="fsr-primary fsr-lift inline-flex h-8 items-center rounded-md px-4 text-sm font-semibold disabled:opacity-40">
            {saving ? 'Saving…' : 'Save Stock Entries'}
          </button>
        </div>
        {/* The notices about the Trial Balance sit under the table, where there is room, and read from what is above them. */}
      {tbCheck && !tbCheck.isBalanced && !tbCheck.hasManualOpeningStock && (
        <div className="fsr-rise mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900" style={{ maxWidth: '1080px' }}>
          <span className="font-semibold">Trial Balance Opening total doesn't net to zero</span> (Dr ≠ Cr by {numFmt(Math.abs(tbCheck.litmusTotal))}) —
          Opening Stock is likely missing from the uploaded Trial Balance altogether. Enter it under the categories above and
          Save — the total you enter will be pushed into the Trial Balance as an "Opening Stock" ledger row automatically.
        </div>
      )}
      {tbCheck && !tbCheck.isBalanced && tbCheck.hasManualOpeningStock && (
        <div className="fsr-rise mb-2 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm text-red-900" style={{ maxWidth: '1080px' }}>
          <span className="font-semibold">Opening Stock was entered and pushed into the Trial Balance, but it still doesn't fully reconcile</span> —
          a difference of {numFmt(Math.abs(tbCheck.litmusTotal))} remains unexplained (Dr ≠ Cr). Verify the entered Opening
          Stock total above against your records, and check the uploaded Trial Balance for other missing/incorrect entries.
        </div>
      )}
      {tbCheck && tbCheck.isBalanced && tbCheck.embeddedOpening === 0 && tbCheck.embeddedClosing === 0 && (
        <div className="fsr-rise mb-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm text-blue-900" style={{ maxWidth: '1080px' }}>
          Trial Balance Opening total nets to zero (Dr = Cr) but no ledger literally named "Opening Stock"/"Closing Stock"
          was found — nothing to reconcile against yet.
        </div>
      )}

      {pyTbId && pyTbCheck && !pyTbCheck.isBalanced && !pyTbCheck.hasManualOpeningStock && (
        <div className="fsr-rise mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900" style={{ maxWidth: '1080px' }}>
          <span className="font-semibold">Previous Year Trial Balance Opening total doesn't net to zero</span> (Dr ≠ Cr by {numFmt(Math.abs(pyTbCheck.litmusTotal))}) —
          Opening Stock is likely missing from that Trial Balance too. Enter it under the Previous Year columns above and click
          <span className="font-semibold"> Save Previous Year Stock Entries</span> — it'll be pushed into that TB the same way.
        </div>
      )}
      {pyTbId && pyTbCheck && !pyTbCheck.isBalanced && pyTbCheck.hasManualOpeningStock && (
        <div className="fsr-rise mb-2 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm text-red-900" style={{ maxWidth: '1080px' }}>
          <span className="font-semibold">Previous Year Opening Stock was entered but that Trial Balance still doesn't fully reconcile</span> —
          a difference of {numFmt(Math.abs(pyTbCheck.litmusTotal))} remains unexplained. Verify the entered Previous Year Opening Stock total.
        </div>
      )}

      {strayTypes.length > 0 && (
        <div className="fsr-rise mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900" style={{ maxWidth: '1080px' }}>
          <span className="font-semibold">Unrecognised category found:</span> {strayTypes.map(t => `"${t}"`).join(', ')} —
          this is still included in the Total below but doesn't match any of the 8 rows, so it's shown here separately.
          Click <span className="font-semibold">Save Stock Entries</span> to clear it out (its value will no longer be
          included anywhere until you re-enter it under the correct category above).
        </div>
      )}

        <ConfirmDialog
          open={confirmOpen}
          title="Stock does not agree to the Trial Balance yet"
          description="You can save these entries now and correct the figures later. Until the difference is cleared, the statements built from them will not tie to the Trial Balance."
          details={[
            ['Current year opening', diffCurOpening], ['Current year closing', diffCurClosing],
            ['Previous year opening', diffPyOpening], ['Previous year closing', diffPyClosing],
          ].filter(([, d]) => d !== null && d !== undefined && Math.abs(d) >= 0.01).map(([label, d]) => ({ label, value: numFmt(d) }))}
          confirmLabel="Save anyway"
          cancelLabel="Go back and fix"
          busy={saving}
          onConfirm={() => handleSave(true)}
          onCancel={() => setConfirmOpen(false)}
        />
        {error && <div className="text-red-600 text-sm bg-red-50 border border-red-200 rounded px-3 py-2 mb-3">{error}</div>}
        {success && <div className="text-green-700 text-sm bg-green-50 border border-green-200 rounded px-3 py-2 mb-3">{success}</div>}

      </div>

      </div>
      </div>
      <aside aria-label="How these figures are used" className="fsr-rise min-h-0 min-w-0 self-stretch overflow-hidden rounded-xl border border-slate-200 bg-gradient-to-b from-slate-50 to-white p-4 text-sm leading-snug text-slate-700 shadow-sm">
        <h3 className="flex items-center gap-2 border-b border-slate-200 pb-2 text-sm font-semibold text-slate-900"><span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 text-sm text-blue-700">i</span>How these figures are used</h3>
        <div className="mt-3 flex flex-col gap-3">
          <section>
            <h4 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-blue-600" />Previous Year</h4>
            <ul className="m-0 list-disc space-y-0.5 pl-4">
              <li>Always editable. With no comparative Trial Balance, it is saved onto this one.</li>
              <li>With a comparative Trial Balance chosen, you edit its own stock entries here, and one Save covers both years.</li>
            </ul>
          </section>
          <section>
            <h4 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-blue-600" />Trial Balance check</h4>
            <ul className="m-0 list-disc space-y-0.5 pl-4">
              <li>"Total as per Trial Balance" is read from a ledger named "Opening Stock" or "Closing Stock" ("—" if none).</li>
              <li>A missing Opening Stock total is added back into the Trial Balance on save. Difference turns green when it agrees.</li>
            </ul>
          </section>
          <section>
            <h4 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-900"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-blue-600" />After you save</h4>
            <p className="m-0">Stock is added as extra ledger rows. Run Auto-Mapping again so it reaches the statements.</p>
          </section>
        </div>
      </aside>
    </div>
  )
}
