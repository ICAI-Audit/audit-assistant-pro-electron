import { tellDialog } from '../shared/FsgDialog'
import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { AgGridReact } from 'ag-grid-react'
import MappingEntryTable from './MappingEntryTable'
import FsrMenu, { MENU_BUTTON } from '../shared/FsrMenu'
import MenuPicker, { CONSTITUTION_ITEMS } from './MenuPicker'
import { fsgApi } from '../../api.js'
import { finishWorkbook } from '../../utils/veraExcel'
import { mappingRulesExcelSpec, learnedRulesExcelSpec } from '../../utils/tbExcelSpecs'

const CONSTITUTION_MAP = { 1: 'Individual/Prop./Partnership', 2: 'LLP', 3: 'Company' }

function parseSlashOptions(val) {
  if (!val) return null
  if (val.includes('/')) return val.split('/').map(s => s.trim()).filter(Boolean)
  return null
}

function CellRenderer(p) {
  const val = p.value
  if (!val) return <span className="text-gray-300">—</span>
  const opts = parseSlashOptions(val)
  if (opts) {
    return (
      <select className="border border-blue-200 rounded text-xs px-1 py-0.5 bg-white text-blue-800 max-w-full">
        <option value="">Select…</option>
        {opts.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    )
  }
  if (val.toLowerCase().includes('specify nature')) {
    return <span className="text-xs text-gray-400 italic">Specify nature…</span>
  }
  return <span className="text-xs text-gray-700">{val}</span>
}

const LEVEL_COLS = ['alie', 'level1', 'level2', 'level3', 'level4', 'level5', 'level6', 'level7']
const LEVEL_HEADERS = ['ALIE', 'Mapping 1', 'Mapping 2', 'Mapping 3', 'Mapping 4', 'Mapping 5', 'Mapping 6', 'Mapping 7']

export default function ModelFormat({ entity, activeRsId, onRsChange }) {
  const [constitution, setConstitution] = useState(entity?.constitution || 3)
  const [lf, setLf]                     = useState([])
  const [rsId, setRsId]                 = useState(activeRsId)
  const [ruleSets, setRuleSets]         = useState([])
  const [loading, setLoading]           = useState(false)
  const [globalFilter, setGlobalFilter] = useState('')
  const [uploading, setUploading]       = useState(false)
  const [learnedBusy, setLearnedBusy]   = useState(false)
  const [learnedMsg, setLearnedMsg]     = useState('')
  const [showEntryTable, setShowEntryTable] = useState(false)
  const [hiddenCols, setHiddenCols]     = useState(new Set())
  const [showColPanel, setShowColPanel] = useState(false)
  const colPanelRef = useRef(null)
  const gridRef = useRef()

  useEffect(() => {
    if (entity?.constitution) setConstitution(entity.constitution)
  }, [entity])

  useEffect(() => {
    if (!entity) return
    fsgApi?.getRuleSets(entity.id).then(rs => {
      setRuleSets(rs)
      if (!rsId && rs.length) {
        const def = rs.find(r => r.is_default) || rs[0]
        setRsId(def.id)
        onRsChange?.(def.id)
      }
    }).catch(() => {})
  }, [entity])

  useEffect(() => {
    if (!rsId) return
    setLoading(true)
    fsgApi?.getLevelFormat(constitution, rsId).then(data => {
      setLf(data || [])
    }).catch(() => {}).finally(() => setLoading(false))
  }, [constitution, rsId])

  // Close column panel on outside click
  useEffect(() => {
    if (!showColPanel) return
    const handler = (e) => {
      if (colPanelRef.current && !colPanelRef.current.contains(e.target)) setShowColPanel(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showColPanel])

  const handleDownload = async () => {
    if (!rsId) return
    const buf = await fsgApi?.downloadMapping(rsId)
    const result = await fsgApi?.saveFileDialog({
      defaultPath: 'Mapping_Rules.xlsx',
      filters: [{ name: 'Excel', extensions: ['xlsx'] }]
    })
    if (!result?.canceled && result?.filePath) {
      // T-047: VERA style (How to Fill, Constitution / ALIE dropdowns) — utils/tbExcelSpecs.js.
      await fsgApi?.writeFile(result.filePath, Array.from(await finishWorkbook(new Uint8Array(buf), mappingRulesExcelSpec())))
    }
  }

  const handleUpload = async () => {
    if (!entity) return
    const result = await fsgApi?.openFileDialog({
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
      properties: ['openFile'],
      title: 'Upload Mapping Excel'
    })
    if (result?.canceled || !result?.filePaths?.length) return
    setUploading(true)
    try {
      const { rsId: newRsId, skippedRows } = await fsgApi?.uploadMapping({
        entityId: entity.id,
        filePath: result.filePaths[0],
        name: `Custom Mapping — ${new Date().toLocaleDateString()}`
      })
      const rs = await fsgApi?.getRuleSets(entity.id)
      setRuleSets(rs)
      setRsId(newRsId)
      onRsChange?.(newRsId)
      if (skippedRows) {
        tellDialog('Mapping uploaded', `${skippedRows} row(s) with a blank or wrong Constitution were skipped.`)
      }
    } catch (err) {
      tellDialog('Upload failed', err.message)
    } finally {
      setUploading(false)
    }
  }

  const handleRevert = async () => {
    if (!entity) return
    const { defaultRsId } = await fsgApi?.revertToDefault(entity.id)
    if (defaultRsId) { setRsId(defaultRsId); onRsChange?.(defaultRsId) }
  }

  // ── Learned Ledger Rules — download/upload ─────────────────────────────────
  // Distinct from "Download/Upload Mapping" above (which is the static
  // Map1/2/3/LevelFormat keyword rules). This is the entity's actual learned
  // per-ledger decisions (every ledger you've approved/fixed in
  // Categorisation) — durable and TB-independent (see schema.js's
  // learned_ledger_rules), so it survives deleting every Trial Balance for
  // this entity, and can be uploaded into a different entity (a genuinely
  // different company, or a fresh duplicate of this one) since the file
  // carries no entity identity, only ledger name + mapping.
  const handleDownloadLearned = async () => {
    if (!entity) return
    setLearnedBusy(true); setLearnedMsg('')
    try {
      const { buffer, count } = await fsgApi?.downloadLearnedRules(entity.id)
      const result = await fsgApi?.saveFileDialog({
        defaultPath: `${(entity.name || 'Entity').replace(/[^A-Za-z0-9]+/g, '_')}_Learned_Ledger_Rules.xlsx`,
        filters: [{ name: 'Excel', extensions: ['xlsx'] }],
      })
      if (!result?.canceled && result?.filePath) {
        await fsgApi?.writeFile(result.filePath, Array.from(await finishWorkbook(new Uint8Array(buffer), learnedRulesExcelSpec())))
        setLearnedMsg(`Downloaded ${count} learned ledger rule${count !== 1 ? 's' : ''}.`)
      }
    } catch (err) {
      setLearnedMsg('Download failed: ' + (err?.message || err))
    } finally {
      setLearnedBusy(false)
    }
  }

  const handleUploadLearned = async () => {
    if (!entity) return
    const result = await fsgApi?.openFileDialog({
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
      properties: ['openFile'],
      title: 'Upload Learned Ledger Rules',
    })
    if (result?.canceled || !result?.filePaths?.length) return
    setLearnedBusy(true); setLearnedMsg('')
    try {
      const bytes = await fsgApi?.readFile(result.filePaths[0])
      const { applied, skipped, rowsApplied = 0, tbsTouched, tbsLocked, unmatched = [], customCaptions = [] } = await fsgApi?.uploadLearnedRules(entity.id, bytes)
      const list = (arr, n = 8) => arr.slice(0, n).join(', ') + (arr.length > n ? ` … (+${arr.length - n} more)` : '')
      setLearnedMsg(
        `Imported ${applied} rule${applied !== 1 ? 's' : ''}` +
        `${skipped ? `, skipped ${skipped} blank/duplicate row(s)` : ''}. ` +
        (tbsTouched
          ? `Applied to ${rowsApplied} ledger${rowsApplied !== 1 ? 's' : ''} on ${tbsTouched} Trial Balance${tbsTouched !== 1 ? 's' : ''} straight away.`
          : `Stored. No mapped ledger matched by name yet — they apply automatically on the next Auto-Mapping run (or as soon as a matching ledger appears).`) +
        (tbsLocked ? ` ${tbsLocked} locked period(s) were left untouched.` : '') +
        (customCaptions.length ? ` ${customCaptions.length} custom caption(s) kept as-is: ${list(customCaptions, 6)}.` : '') +
        (unmatched.length ? ` ${unmatched.length} rule(s) name a ledger that is on none of this entity's Trial Balances (named differently here?): ${list(unmatched)}.` : '')
      )
    } catch (err) {
      setLearnedMsg('Upload failed: ' + (err?.message || err))
    } finally {
      setLearnedBusy(false)
    }
  }

  const toggleColumn = (colId) => {
    setHiddenCols(prev => {
      const next = new Set(prev)
      if (next.has(colId)) next.delete(colId)
      else next.add(colId)
      return next
    })
  }

  // AG Grid column definitions
  const allColDefs = [
    { colId: '_row', headerName: '#', valueGetter: 'node.rowIndex + 1', width: 60, pinned: 'left', sortable: false, filter: false },
    ...LEVEL_COLS.map((col, i) => ({
      colId: col,
      field: col,
      headerName: LEVEL_HEADERS[i],
      width: 160,
      resizable: true,
      sortable: true,
      filter: 'agTextColumnFilter',
      cellRenderer: CellRenderer,
    }))
  ]

  const toggleableCols = allColDefs.filter(c => c.colId && c.colId !== '_row')
  // The toolbar is drawn into the tab bar of the Mapping Rules screen (one row) when it is there, else where it stands.
  const [toolbarSlot, setToolbarSlot] = useState(null)
  useEffect(() => { setToolbarSlot(document.getElementById('mr-toolbar-slot')) }, [])
  const inSlot = (node) => (toolbarSlot ? createPortal(node, toolbarSlot) : node)   // a function, not a component: the search box must keep its focus
  const colDefs = allColDefs.filter(c => !c.colId || c.colId === '_row' || !hiddenCols.has(c.colId))

  return (
    <div className="flex flex-col h-full p-4 gap-3">
      {/* One toolbar row: what the rules are for (Constitution, Rule Set), then search, columns and the file actions in menus */}
      {inSlot(
      <div className="flex shrink-0 flex-nowrap items-center gap-1.5" role="toolbar" aria-label="Model format" title={`${lf.length} rows for ${CONSTITUTION_MAP[constitution]}`}>
        <MenuPicker label="Constitution" value={CONSTITUTION_MAP[constitution] || constitution} width={300}
          items={CONSTITUTION_ITEMS.map(([v, label]) => ({ key: 'c' + v, label, checked: constitution === v, onClick: () => setConstitution(v) }))} />
        {ruleSets.length > 0 && (
          <MenuPicker label="Rule Set" value={(ruleSets.find(r => r.id === rsId)?.name || 'Default')} width={300}
            items={ruleSets.map(rs => ({ key: 'rs' + rs.id, label: rs.name, hint: rs.is_default ? 'Default' : '', checked: rs.id === rsId, onClick: () => { setRsId(rs.id); onRsChange?.(rs.id) } }))} />
        )}

        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <input
              type="text"
              placeholder="Search model format…"
              aria-label="Search model format"
              value={globalFilter}
              onChange={e => setGlobalFilter(e.target.value)}
              className="h-8 w-40 rounded-lg border border-slate-300 bg-white px-3 pr-7 text-xs text-slate-900 placeholder:text-slate-500 focus:ring-2 focus:ring-blue-400 focus:outline-none"
            />
            {globalFilter && <button onClick={() => setGlobalFilter('')} aria-label="Clear search" className="fsr-keep absolute right-2 top-1.5 text-xs text-slate-500 hover:text-slate-800">✕</button>}
          </div>
          <FsrMenu label={hiddenCols.size > 0 ? `Columns (${hiddenCols.size} hidden)` : 'Columns'} ariaLabel="Columns" align="right" width={240}
            items={[
              ...toggleableCols.map(c => ({ key: 'col-' + c.colId, label: c.headerName, checked: !hiddenCols.has(c.colId), keepOpen: true, onClick: () => toggleColumn(c.colId) })),
              ...(hiddenCols.size > 0 ? [{ divider: true, key: 'd-cols' }, { key: 'cols-all', label: 'Show all columns', onClick: () => setHiddenCols(new Set()) }] : []),
            ]} />
          <FsrMenu label="Mapping" ariaLabel="Mapping file" align="right" width={260}
            items={[
              { key: 'map-down', label: 'Download Mapping', onClick: handleDownload },
              { key: 'map-up', label: uploading ? 'Uploading…' : 'Upload User Mapping', disabled: uploading, onClick: handleUpload },
              { divider: true, key: 'd-learned' },
              { header: 'Learned Ledger Rules', key: 'h-learned' },
              { key: 'learned-down', label: '↓ Download learned rules', disabled: learnedBusy, onClick: handleDownloadLearned },
              { key: 'learned-up', label: '↑ Upload learned rules', disabled: learnedBusy, onClick: handleUploadLearned },
              { divider: true, key: 'd-map' },
              { key: 'map-revert', label: 'Revert to Default', danger: true, onClick: handleRevert },
            ]} />
        </div>
      </div>
      )}

      {learnedMsg && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2 shrink-0">{learnedMsg}</div>
      )}

      {/* AG Grid table */}
      <div className="flex-1 ag-theme-alpine overflow-hidden rounded border border-blue-100">
        {loading ? (
          <div className="flex items-center justify-center h-full text-gray-400">Loading…</div>
        ) : (
          <AgGridReact
            ref={gridRef}
            rowData={lf}
            columnDefs={colDefs}
            quickFilterText={globalFilter}
            defaultColDef={{
              resizable: true, sortable: true,
              filter: 'agTextColumnFilter', floatingFilter: true,
            }}
            rowHeight={30}
            headerHeight={36}
            floatingFiltersHeight={32}
            pagination={true}
            paginationPageSize={100}
            tooltipShowDelay={300}
          />
        )}
      </div>

      {/* Entry table toggle */}
      <div className="shrink-0">
        <button
          onClick={() => setShowEntryTable(p => !p)}
          className="flex items-center gap-2 text-sm text-blue-700 font-medium hover:text-blue-900 transition"
        >
          <svg className={`w-4 h-4 transition-transform ${showEntryTable ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
          {showEntryTable ? 'Hide' : 'Show'} Custom Mapping Entry Table
        </button>

        {showEntryTable && (
          <div className="mt-3 border border-blue-100 rounded overflow-hidden">
            <MappingEntryTable
              entity={entity}
              rsId={rsId}
              constitution={constitution}
              levelFormatData={lf}
            />
          </div>
        )}
      </div>
    </div>
  )
}
