import BranchSelect, { BRANCH_REQUIRED_MESSAGE } from '../shared/BranchSelect'
import { stockLedgersAtOpening } from '../../../../../electron/fsg/shared/stockLedgers.js'
import React, { useState, useEffect } from 'react'
import { askDialog, tellDialog } from '../shared/FsgDialog'
import { useModalKeys } from '../../hooks/useModalKeys'
import { parseTallyTB, parseMasterJSON, buildTBRowsFromTally, parseRealBooksTB, parseRealBooksMaster, buildTBRowsFromRealBooks } from '../../utils/tallyParsers'
import { parseZohoTB, buildTBRowsFromZoho } from '../../utils/zohoParsers'
import { parseBusyTB, buildTBRowsFromBusy } from '../../utils/busyParsers'
import FinancialPeriodPicker from '../shared/FinancialPeriodPicker'
import WorkingsModal, { workingsResultText } from './WorkingsModal'
import VersionCarryModal from './VersionCarryModal'
import AfterUploadStrip from './AfterUploadStrip'
import ReimportNotice from './ReimportNotice'
import { ajeApi } from '../../ajeApi.js'
import { ledgerEffects, reimportChanges } from '../../utils/aje.js'
import ActualTBTable from './ActualTBTable'
import TBContextBar from '../shared/TBContextBar'
import FsrMenu from '../shared/FsrMenu'
import { fsgApi } from '../../api.js'
import { finishWorkbook } from '../../utils/veraExcel'
import { workingsExcelSpec } from '../../utils/tbExcelSpecs'
import { checkTbVersionRoom, tbDisplayName } from '../../utils/tbVersions'
import { formatDisplayDate, formatDisplayDateRange } from '../../../../utils/displayDate.js'
import SimpleTbUploadModal, { downloadSimpleTbTemplate } from './SimpleTbUploadModal'

// Every TB is compulsorily tied to a real Financial Period. T-071: each upload
// for the same year (and branch) is a new version, _v1 to _v3; a fourth is
// refused with the way out (utils/tbVersions.js). When earlier versions exist,
// say which version this upload becomes and offer a backup of the latest
// version's workings first. Returns true if the caller should go ahead.
export async function confirmIfPeriodAlreadyHasTB(entityPeriodId, branchName = '') {
  const { proceed, status } = await checkTbVersionRoom(entityPeriodId, branchName)
  if (!proceed) return false
  const existing = status?.versions || []
  if (existing.length === 0) return true
  // T-131: one window with everything: the new version, the earlier versions, and the backup (T-044) as a tick box.
  let latest = null, workings = []
  try {
    latest = [...existing].sort((a, b) => b.id - a.id)[0]
    workings = ((await fsgApi?.workingsSummary(latest.id))?.areas || []).filter(a => a.count > 0)
  } catch { /* best-effort: the backup offer never blocks the upload */ }
  const { ok, checked } = await askDialog({
    title: `This will be saved as version ${status.next}`,
    text: `${status.yearLabel || 'This financial year'}${branchName ? ` (branch ${branchName})` : ''} already has the Trial Balance${existing.length === 1 ? '' : 's'} below. ${existing.length === 1 ? 'It stays as it is.' : 'They stay as they are.'} VERA keeps up to ${status.limit} versions.`,
    list: existing.map(t => ({ label: tbDisplayName(t), value: latest && t.id === latest.id ? 'Latest' : '' })),
    checkbox: workings.length ? {
      label: 'Download a backup of my work first (Excel)',
      detail: `Your work on the latest version: ${workings.map(a => `${a.label} (${a.count})`).join(', ')}. After the upload, you can copy it to the new version.`,
    } : null,
    confirmLabel: 'Continue', cancelLabel: 'Cancel',
  })
  if (ok && checked) await downloadWorkingsFile(latest.id)
  return ok
}

// T-044: every working of one Trial Balance as one Excel file. Returns true when saved.
export async function downloadWorkingsFile(tbId) {
  try {
    const { bytes, filename } = await fsgApi.exportWorkings(tbId)
    const result = await fsgApi?.saveFileDialog({ defaultPath: filename, filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }] })
    if (!result?.filePath) return false
    // T-047: VERA style; the "Workings data" sheet the upload reads is left exactly as built.
    await fsgApi?.writeFile(result.filePath, Array.from(await finishWorkbook(bytes, workingsExcelSpec())))
    return true
  } catch (e) {
    await tellDialog('The backup could not be downloaded', String(e?.message || e))
    return false
  }
}

// Tally can report Opening/Closing Stock from three different places, and they
// do NOT always agree:
//   1. Its own Profit & Loss A/c        — what the client's printed P&L shows.
//   2. A manually-entered Stock-in-Hand ledger — used when F11 "Integrate
//      Accounts and Inventory" is No, which OVERRIDES item-level valuation.
//   3. The Inventory Register           — item-level valuation.
// resolveStockFigures() ranks them and flags `ambiguous` when the ones it found
// materially disagree. Silently picking in that case is how a P&L ends up not
// matching, so ask instead — walking the options in priority order rather than
// guessing. Not ambiguous (or only one source found) → no prompt at all.
async function chooseStockSource(stockTotals) {
  const fallback = {
    opening: stockTotals?.openingStockTotal || 0,
    closing: stockTotals?.closingStockTotal || 0,
    source: stockTotals?.chosenSource || 'none',
  }
  const candidates = stockTotals?.candidates || []
  if (!stockTotals?.ambiguous || candidates.length < 2) return fallback

  const fmt = (n) => (n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const { ok, choice } = await askDialog({
    title: 'Which stock figures should be used?',
    text: ['Tally shows different opening and closing stock in different places. Choose one.',
      stockTotals.manualStockDetected ? 'A stock ledger in Tally has a typed balance, so Tally does not use the item values in its Profit & Loss.' : ''],
    choices: candidates.map(c => ({ label: c.label, detail: `Opening ${fmt(c.opening)} · Closing ${fmt(c.closing)}` })),
    confirmLabel: 'Use this', tone: 'warning',
  })
  const c = candidates[ok ? choice : 0]
  return { opening: c.opening, closing: c.closing, source: c.source }
}

// ── Format chooser ─────────────────────────────────────────────────────────
// T-073: the simple Excel format (Trial Balance and Masters in one workbook)
// comes first. T-074: the manual "ODBC Format" upload is withdrawn: Tally is
// now read directly (Tally Auto-Import). Trial Balances uploaded in that
// format earlier still open and work as before.
function FormatChooserModal({ onChoose, onCancel }) {
  const containerRef = useModalKeys({ onClose: onCancel })
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-box !max-w-4xl !p-0 max-h-[calc(100%-3rem)] mx-4 flex flex-col overflow-hidden" ref={containerRef} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="fsg-format-title" aria-describedby="fsg-format-description">
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 shrink-0">
          <div>
            <h2 id="fsg-format-title" className="text-lg font-semibold text-slate-900">Choose Trial Balance Format</h2>
            <p id="fsg-format-description" className="text-sm text-slate-600 mt-1">Select the source format of your Trial Balance.</p>
          </div>
          <button onClick={onCancel} aria-label="Close" className="text-slate-500 hover:text-slate-900 text-xl leading-none rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">&times;</button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 px-6 pb-6 overflow-y-auto">
          <button
            onClick={() => onChoose('simple')}
            className="fsg-format-simple w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 hover:bg-slate-50 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold text-slate-900">Simple Excel Format (Trial Balance and Masters)</span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">1 workbook</span></div>
            <div className="text-xs leading-relaxed text-slate-600 mt-2">
              One Excel workbook with two sheets: the Trial Balance (Ledger · Under Group · Opening · Debit ·
              Credit · Closing, in Dr and Cr columns) and the Groups master (Group · Under Group · Nature). Works
              for any accounting software. Get the blank format with &quot;Download Template&quot;.
            </div>
          </button>
          <button
            onClick={() => onChoose('tally')}
            className="w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 hover:bg-slate-50 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold text-slate-900">Tally Trial Balance &amp; Chart of Accounts</span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">2 files</span></div>
            <div className="text-xs leading-relaxed text-slate-600 mt-2">
              Two files: a Tally TB Excel (Particulars · Opening · Debit · Credit · Closing with
              Dr/Cr suffixes) and a Tally Master JSON (chart of accounts → builds the Level 1–7
              hierarchy automatically).
            </div>
          </button>
          <button
            onClick={() => onChoose('realbooks')}
            className="w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 hover:bg-slate-50 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold text-slate-900">Real Books Format</span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">2 files</span></div>
            <div className="text-xs leading-relaxed text-slate-600 mt-2">
              Two files: a Real Books Trial Balance Excel (Ledger Group Details Pivot Structure) and
              a Real Books Ledger Master Excel.
            </div>
          </button>
          <button
            onClick={() => onChoose('zoho')}
            className="w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 hover:bg-slate-50 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold text-slate-900">Zoho Books Format</span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">1 file</span></div>
            <div className="text-xs leading-relaxed text-slate-600 mt-2">
              One Excel file — Zoho Books&apos; Trial Balance report (Account · Account Code · Opening
              Balance · Net Debit · Net Credit · Closing Balance). Zoho shows Debit as + and Credit as −;
              it is converted automatically. Suitable for a branch&apos;s Trial Balance too.
            </div>
          </button>
          <button
            onClick={() => onChoose('busy')}
            className="w-full text-left border border-slate-200 rounded-xl p-4 hover:border-slate-400 hover:bg-slate-50 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold text-slate-900">Busy Accounting Software Format</span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">1 file</span></div>
            <div className="text-xs leading-relaxed text-slate-600 mt-2">
              One Excel file — Busy&apos;s Trial Balance (Account/Group Name · Opening Bal. · Debit · Credit · Closing Bal.,
              balances with Dr / Cr). The group tree is read from Busy&apos;s own indentation and checked against every
              group total. Suitable for a branch&apos;s Trial Balance too.
            </div>
          </button>
          <button
            onClick={() => onChoose('tally_auto')}
            className="w-full text-left border border-emerald-300 bg-emerald-50 rounded-xl p-4 hover:border-emerald-500 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm font-semibold text-emerald-800">⚡ Tally Auto-Import (Live) <span className="ml-1 text-[10px] font-semibold">NEW</span></span>
              <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[11px] font-medium text-slate-600">No file</span>
            </div>
            <div className="text-xs leading-relaxed text-slate-600 mt-2">
              Connect directly to Tally while it is open. TB and Chart of Accounts are imported
              automatically — no file export needed. Tally must be running on this computer.
            </div>
          </button>
        </div>
        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-6 py-3 shrink-0">
          <button onClick={onCancel} className="px-3 py-2 border border-slate-300 bg-white text-slate-700 rounded-lg text-xs font-medium hover:bg-slate-100 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Tally dual-file upload modal ─────────────────────────────────────────
function TallyUploadModal({ entity, entityId, hasBranches, onUploaded, onCancel }) {
  const [tbFile, setTBFile]         = useState(null)
  const [masterFile, setMasterFile] = useState(null)
  const [tbData, setTBData]         = useState(null)
  const [masterData, setMasterData] = useState(null)
  const [periodPick, setPeriodPick] = useState(null)
  const [branchName, setBranchName] = useState('')
  const [error, setError]           = useState('')
  const [busy, setBusy]             = useState(false)
  const containerRef = useModalKeys({ onClose: onCancel })

  const handleTB = async (e) => {
    setError(''); const f = e.target.files?.[0]; if (!f) return
    setTBFile(f)
    try {
      const buf = await f.arrayBuffer()
      const parsed = parseTallyTB(buf)
      setTBData(parsed)
    } catch (err) { setError('TB parse failed: ' + (err.message || err)); setTBData(null) }
  }
  const handleMaster = async (e) => {
    setError(''); const f = e.target.files?.[0]; if (!f) return
    setMasterFile(f)
    try {
      const buf = await f.arrayBuffer()
      const parsed = parseMasterJSON(buf)
      setMasterData(parsed)
    } catch (err) { setError('Master JSON parse failed: ' + (err.message || err)); setMasterData(null) }
  }

  const matchStats = React.useMemo(() => {
    if (!tbData || !masterData) return null
    const ledgerMap = masterData.ledgerMap || {}
    let matched = 0
    for (const r of tbData.rows) {
      if (ledgerMap[r.name.trim().toLowerCase()]) matched++
    }
    return { matched, total: tbData.rows.length }
  }, [tbData, masterData])

  const canUpload = !!(tbData?.rows?.length && masterData?.ledgerMap && entityId && periodPick?.entityPeriodId)

  const handleUpload = async () => {
    if (!canUpload) return
    if (hasBranches && !branchName) { await tellDialog('Choose a branch', BRANCH_REQUIRED_MESSAGE); return }
    const proceed = await confirmIfPeriodAlreadyHasTB(periodPick.entityPeriodId, branchName)
    if (!proceed) return
    setBusy(true); setError('')
    try {
      const rows = buildTBRowsFromTally(tbData.rows, masterData.ledgerMap)
      const res = await fsgApi?.uploadTallyTB({
        entityId, period: periodPick.periodText || '',
        fileName: tbFile?.name || 'Tally_TB.xlsx',
        tbRows: rows,
        branchName: branchName || '',
        entityPeriodId: periodPick.entityPeriodId,
      })
      onUploaded(res.tb)
    } catch (err) {
      setError(err.message || 'Upload failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-box max-w-xl" ref={containerRef} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-blue-900">Upload Tally Trial Balance &amp; Chart of Accounts</h2>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600 text-xl">&times;</button>
        </div>
        <div className="space-y-3">
          <div>
            <FinancialPeriodPicker entity={entity} value={periodPick} onChange={setPeriodPick} allowCustom={false} />
          </div>
          {hasBranches && <BranchSelect entityId={entityId} value={branchName} onChange={setBranchName} />}
          <div className="border border-gray-200 rounded p-3 bg-gray-50">
            <label className="block text-xs font-semibold text-blue-900 mb-1">1. Tally Trial Balance (Excel)</label>
            <input type="file" accept=".xlsx,.xls" onChange={handleTB} className="text-xs" />
            {tbFile && (
              <div className="mt-1 text-[11px] text-gray-600">
                <span className="font-medium">{tbFile.name}</span>
                {tbData && <span className="ml-2 text-green-700">{tbData.rows.length} rows parsed</span>}
              </div>
            )}
          </div>
          <div className="border border-gray-200 rounded p-3 bg-gray-50">
            <label className="block text-xs font-semibold text-blue-900 mb-1">2. Chart of Accounts (Tally Master JSON)</label>
            <input type="file" accept=".json" onChange={handleMaster} className="text-xs" />
            {masterFile && (
              <div className="mt-1 text-[11px] text-gray-600">
                <span className="font-medium">{masterFile.name}</span>
                {masterData && (
                  <span className="ml-2 text-green-700">
                    {masterData.ledgerCount} ledgers · {masterData.groupCount} groups
                  </span>
                )}
              </div>
            )}
          </div>
          {matchStats && (
            <div className={`text-xs px-2 py-1 rounded border ${matchStats.matched === matchStats.total ? 'bg-green-50 text-green-800 border-green-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
              {matchStats.matched} / {matchStats.total} ledgers matched to master
              {matchStats.matched < matchStats.total && ' — unmatched ledgers will upload without hierarchy.'}
            </div>
          )}
          {error && <div className="text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 text-xs">{error}</div>}
        </div>
        <div className="flex gap-2 mt-4">
          <button onClick={onCancel} disabled={busy} className="flex-1 py-2 border border-gray-300 text-gray-600 rounded text-sm hover:bg-gray-50 transition">
            Cancel
          </button>
          <button
            onClick={handleUpload}
            disabled={!canUpload || busy}
            className="flex-1 py-2 text-white rounded text-sm font-medium hover:opacity-90 disabled:opacity-40 transition" style={{ background: 'var(--color-primary)' }}
          >
            {busy ? 'Uploading…' : 'Upload'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Tally Auto-Import modal ───────────────────────────────────────────────────
// T-070: the From and To dates and the Financial Year are compulsory, and the
// dates are SENT to Tally: the Trial Balance of that period is read from the
// company open in Tally, whatever period is set on Tally's own screen (for
// example 2024-25 while 2025-26 is open), provided the year's entries are in
// the same company. The company being read is shown throughout.
const showIso = formatDisplayDate
const isIsoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))

function TallyAutoModal({ entity, entityId, hasBranches, onUploaded, onCancel }) {
  const [status, setStatus] = React.useState('checking') // checking | ready | error | importing | done
  const [message, setMessage] = React.useState('Connecting to Tally...')
  const [companies, setCompanies] = React.useState([])
  const [selectedCompany, setSelectedCompany] = React.useState('')
  const [fromDate, setFromDate] = React.useState('')
  const [toDate, setToDate] = React.useState('')
  const [periodPick, setPeriodPick] = React.useState(null)
  const [branchName, setBranchName] = React.useState('')
  const [formError, setFormError] = React.useState('')
  const containerRef = useModalKeys({ onClose: onCancel })

  React.useEffect(() => {
    fsgApi?.checkTally().then(async result => {
      if (!result.running) throw new Error(result.error || 'Tally not found on port 9000')
      const detected = result.detectedCompany

      // Ask Tally for EVERY loaded company, not just the one it happens to
      // report first. Keeping two branches open at once is normal practice,
      // and in that state "the active company" is ambiguous — importing
      // Branch 2 while Branch 1 was still open produced Branch 2's ledgers
      // with Branch 1's stock figures. Naming the company explicitly is the
      // only reliable way to scope the export.
      let coms = []
      try { coms = await fsgApi?.listTallyCompanies() || [] } catch (_) {}
      // T-091: the check above already read every company; use that list when
      // the separate request returns nothing (e.g. Tally slow to answer twice).
      if (!coms.length && Array.isArray(result.companies)) coms = result.companies
      if (!coms.length && detected) coms = [detected]

      setCompanies(coms)
      const initial = (detected && coms.includes(detected)) ? detected : (coms[0] || '')
      setSelectedCompany(initial)
      setStatus('ready')
      setMessage(
        coms.length > 1
          ? `Connected to Tally. ${coms.length} companies are open — choose the one to import below.`
          : coms.length === 1
            ? `Connected to Tally. Company: ${coms[0]}.`
            : 'Connected to Tally, but the company name could not be read. The company open in Tally will be imported.'
      )
    }).catch(err => {
      setStatus('error')
      setMessage(err.message)
    })
  }, [])

  // Choosing the Financial Year fills the dates with that year (they can still
  // be changed, within the year).
  const pickYear = (pick) => {
    setPeriodPick(pick)
    setFormError('')
    if (isIsoDate(pick?.dateFrom)) setFromDate(pick.dateFrom)
    if (isIsoDate(pick?.dateTill)) setToDate(pick.dateTill)
  }

  // What is still missing, in plain words; '' when the import can go ahead.
  const missing = () => {
    if (!entityId) return 'Select an entity first.'
    if (!periodPick?.entityPeriodId) return 'Select the Financial Year (required).'
    if (!isIsoDate(fromDate) || !isIsoDate(toDate)) return 'Enter both the From date and the To date (required).'
    if (fromDate > toDate) return `The From date (${showIso(fromDate)}) is after the To date (${showIso(toDate)}).`
    const fyFrom = periodPick.dateFrom, fyTill = periodPick.dateTill
    if (isIsoDate(fyFrom) && isIsoDate(fyTill) && (fromDate < fyFrom || toDate > fyTill)) {
      return `The dates must fall within the Financial Year ${periodPick.yearLabel || ''} (${showIso(fyFrom)} to ${showIso(fyTill)}).`
    }
    return ''
  }

  const handleImport = async () => {
    const problem = missing()
    if (problem) { setFormError(problem); return }
    setFormError('')
    const fyFrom = periodPick.dateFrom, fyTill = periodPick.dateTill
    if (isIsoDate(fyFrom) && isIsoDate(fyTill) && (fromDate !== fyFrom || toDate !== fyTill)) {
      const { ok } = await askDialog({
        title: 'Import only part of the year?',
        text: 'The dates you chose do not cover the whole financial year.',
        list: [{ label: 'Dates chosen', value: `${showIso(fromDate)} to ${showIso(toDate)}` },
          { label: `Financial year ${periodPick.yearLabel || ''}`, value: `${showIso(fyFrom)} to ${showIso(fyTill)}` }],
        confirmLabel: 'Import this part', cancelLabel: 'Cancel', tone: 'warning',
      })
      if (!ok) return
    }
    if (hasBranches && !branchName.trim()) { await tellDialog('Choose a branch', BRANCH_REQUIRED_MESSAGE); return }
    const proceed = await confirmIfPeriodAlreadyHasTB(periodPick.entityPeriodId, branchName.trim())
    if (!proceed) return
    const companyText = selectedCompany ? `“${selectedCompany}”` : 'the company open in Tally'
    setStatus('importing')
    setMessage(`Reading the Trial Balance of ${companyText} for ${showIso(fromDate)} to ${showIso(toDate)} from Tally...`)
    try {
      // multipleCompanies tells the backend whether this company choice was
      // actually a disambiguation between several open in Tally, or just the
      // single company that happened to be loaded — see tb.js's tally:fetchTB
      // handler: the ODBC fallback cannot target a specific company at all,
      // so it must refuse rather than silently substitute whichever company
      // Tally's ODBC layer considers "current" when there was a real choice
      // to honour. T-070: the period is sent too (compulsory).
      const fetched = await fsgApi?.fetchTallyTB({
        company: selectedCompany || undefined,
        multipleCompanies: companies.length > 1,
        period: { from: fromDate, to: toDate },
      })
      const { tbRows, masterData, stockTotals, company, periodApplied, periodReport } = fetched || {}
      if (!tbRows?.length) throw new Error('No TB rows returned from Tally.')
      // T-070: Tally's ODBC driver cannot be given dates; it answers for the
      // period open on Tally's own screen. Use it only on the user's word.
      if (periodApplied === false && !(await askDialog({
        title: 'Check the dates open in Tally',
        text: ["The direct connection to Tally failed. The other route (Tally ODBC) reads only the dates open on Tally's screen.",
          'Import only if Tally now shows exactly these dates:'],
        list: [{ label: 'Dates needed', value: `${showIso(fromDate)} to ${showIso(toDate)}` }],
        confirmLabel: 'Tally shows these dates, import', cancelLabel: 'Stop', tone: 'warning',
      })).ok) {
        setStatus('ready')
        setMessage('Import stopped. Nothing was saved.')
        return
      }
      // Build rows using the same Tally parser (reuse buildTBRowsFromTally)
      const { buildTBRowsFromTally } = await import('../../utils/tallyParsers')
      const rows = buildTBRowsFromTally(tbRows, masterData.ledgerMap)

      // CA logic: Tally almost never carries an "Opening Stock" ledger with a
      // balance, which is exactly why the TB's Dr/Cr often doesn't net to
      // zero on import. If Tally's own Stock Items give us an aggregate
      // Opening Stock value and the TB doesn't already have a ledger for it,
      // embed it directly as a synthetic "Opening Stock" ledger row — same
      // as if the books themselves had one. tb:uploadTally's existing
      // isOpeningStock detection picks this up automatically (tags it
      // 'Opening Stock (Tally)', auto-maps it into PL), so the TB now
      // reconciles without the CA having to type anything first.
      // Which of Tally's three stock sources to trust — asks the CA only when
      // the sources materially disagree (see chooseStockSource above).
      const stock = await chooseStockSource(stockTotals)
      // T-128: stock ledgers enter the Trial Balance at their opening value, as on Tally's own Trial Balance.
      const stockOpening = stockLedgersAtOpening(rows)
      if (stockOpening.applied && !(stock.closing > 1)) stock.closing = stockOpening.closingStock

      // ONLY inject when the TB is actually out of balance. The comment above
      // states the premise plainly — "which is exactly why the TB's Dr/Cr often
      // doesn't net to zero on import" — but the condition never tested it, so
      // the row was embedded whenever no Opening Stock ledger was present.
      //
      // For a Tally TB whose opening balances ALREADY net to zero, that
      // one-sided expense row *creates* an imbalance equal to the opening
      // stock. Downstream, saveStockEntries sees the now-unbalanced TB and
      // adds its own reconciling 'Opening Stock' row on top — which is how a
      // 42,75,620 opening stock came to display as 85,51,240 in the Stock
      // form (confirmed on TB 37: raw TB summed to exactly 0.00, then
      // -42,75,620 after import, then -85,51,240 after the Stock tab save).
      //
      // A TB that already balances needs nothing embedded: the Stock tab is
      // the correct route for opening stock there, and it posts BOTH sides
      // (P&L expense + BS inventory) instead of one.
      const openingLitmus = rows.reduce((s, r) => s + (parseFloat(r.opening_balance) || 0), 0)
      const tbAlreadyBalances = Math.abs(openingLitmus) < 1

      const hasOpeningStockRow = rows.some(r => /opening\s*stock/i.test((r.name || '').trim()))
      if (!hasOpeningStockRow && stock.opening > 1 && !tbAlreadyBalances) {
        const v = stock.opening
        rows.push({
          period: '', branch: '', ledger_code: '', name: 'Opening Stock',
          opening_balance: -v, debit: 0, credit: 0, closing_balance: -v,
          is_revenue: null, is_deemed_positive: true, trail_balance: 0,
          parent: '', group_parent: '', group_parent_1: '', group_parent_2: '',
          group_parent_3: '', group_parent_4: '', group_parent_5: '',
          group_parent_6: '', group_parent_7: '',
        })
      }

      const labelCompany = company || selectedCompany || 'Tally'
      const res = await fsgApi?.uploadTallyTB({
        entityId, period: periodPick.periodText || '',
        fileName: `Tally_${labelCompany}_${fromDate}_${toDate}.auto`,
        tbRows: rows,
        branchName: branchName.trim(),
        entityPeriodId: periodPick.entityPeriodId,
        // Closing Stock is deliberately NOT inserted as a ledger row (Tally
        // never has one for it, and giving it one risks the mapping engine
        // double-counting it into the financial statements). It's stored as
        // plain reference data instead, surfaced in the Stock form's "Total
        // as per Trial Balance" column for the CA to manually bifurcate.
        closingStockTotal: stock.closing > 1 ? stock.closing : null,
        // Opening Stock is stored as reference data too now, rather than being
        // embedded as a synthetic ledger row — see schema.js's
        // tally_opening_stock_total comment for why that embedding was wrong.
        openingStockTotal: stock.opening > 1 ? stock.opening : null,
        // Recorded so a branch TB can be checked against the company it
        // really came from, rather than the one you meant to export.
        tallyCompany: company || selectedCompany || null,
      })
      setStatus('done')
      const srcLabel = (stockTotals?.candidates || []).find(c => c.source === stock.source)?.label
      const unmatched = periodReport?.unmatched || 0
      setMessage(`✓ Imported ${rows.length} ledgers`
        + ` from Tally company “${labelCompany}”`
        + ` for ${showIso(fromDate)} to ${showIso(toDate)}`
        + (res?.tb?.tb_version ? ` as version _v${res.tb.tb_version}` : '')
        + '.'
        + (srcLabel ? ` Stock taken from: ${srcLabel}.` : '')
        + (stockOpening.applied ? ` ${stockOpening.ledgers} stock ledger${stockOpening.ledgers === 1 ? '' : 's'} brought in at opening value, as in Tally's Trial Balance; enter the closing stock in Inventory.` : '')
        + (unmatched ? ` Check ${unmatched} ledger${unmatched === 1 ? '' : 's'} against Tally's Trial Balance for the period: opening + debit − credit did not agree with the closing balance (${(periodReport.unmatchedNames || []).slice(0, 5).join(', ')}${unmatched > 5 ? ', …' : ''}).` : ''))
      setTimeout(() => onUploaded(res.tb), unmatched ? 6000 : 1500)
    } catch (err) {
      setStatus('error')
      setMessage('Import failed: ' + err.message)
    }
  }

  const statusColor = { checking: 'text-gray-600', ready: 'text-green-700', error: 'text-red-600', importing: 'text-blue-600', done: 'text-green-700' }
  const req = <span className="text-red-600"> *</span>

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-box max-w-md fsg-tally-auto" ref={containerRef} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-green-800">⚡ Tally Auto-Import</h2>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600 text-xl">&times;</button>
        </div>

        <div className={`text-xs mb-4 p-2 rounded border ${status === 'error' ? 'bg-red-50 border-red-300' : 'bg-gray-50 border-gray-200'} ${statusColor[status]}`}>
          {status === 'checking' && <span className="animate-pulse">⏳ </span>}
          {message}
        </div>

        {status === 'ready' && (
          <div className="space-y-3">
            <div className="fsg-tally-company border border-green-300 bg-green-50 rounded px-3 py-2">
              <div className="text-[11px] text-green-800 mb-1">Data will be pulled from this Tally company{req}</div>
              {companies.length > 1 ? (
                <>
                  <select value={selectedCompany} onChange={e => setSelectedCompany(e.target.value)}
                    className="w-full border border-amber-400 bg-amber-50 rounded px-2 py-1.5 text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-400">
                    {companies.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <p className="text-[10px] text-amber-700 mt-1">
                    {companies.length} companies are open in Tally. With more than one open, Tally cannot be relied on
                    to answer every request from the same one, so the import is locked to the company chosen here.
                  </p>
                </>
              ) : (
                <div className="text-sm font-semibold text-gray-900">
                  {companies[0] || 'The company open in Tally (its name could not be read)'}
                </div>
              )}
            </div>
            <div>
              <FinancialPeriodPicker entity={entity} value={periodPick} onChange={pickYear} allowCustom={false} required label="Financial Year" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-gray-500 mb-1">From Date{req}</label>
                <input type="date" value={fromDate} onChange={e => { setFromDate(e.target.value); setFormError('') }}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:ring-2 focus:ring-blue-400 focus:outline-none" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">To Date{req}</label>
                <input type="date" value={toDate} onChange={e => { setToDate(e.target.value); setFormError('') }}
                  className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:ring-2 focus:ring-blue-400 focus:outline-none" />
              </div>
            </div>
            <p className="text-[10px] text-gray-500 -mt-1">
              The Trial Balance of these dates is read from Tally even when Tally&apos;s screen shows another year
              (for example 2024-25 while 2025-26 is open), as long as that year&apos;s entries are in the same company.
              If the year was split into a separate company in Tally, open that company instead.
            </p>
            {hasBranches && <BranchSelect entityId={entityId} value={branchName} onChange={v => { setBranchName(v); setFormError('') }} />}
            {formError && <div className="fsg-tally-form-error text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">{formError}</div>}
            <div className="text-[10px] text-gray-400 bg-yellow-50 border border-yellow-200 rounded p-2">
              ℹ Tally must have HTTP Server enabled: Tally → F12 → Advanced Configuration → Enable HTTP Server = Yes (Port 9000)
            </div>
          </div>
        )}

        <div className="flex gap-2 mt-4">
          <button onClick={onCancel} className="flex-1 py-2 border border-gray-300 text-gray-600 rounded text-sm hover:bg-gray-50">
            Cancel
          </button>
          {status === 'ready' && (
            <button onClick={handleImport}
              title={missing() || 'Import the Trial Balance of these dates from Tally'}
              className="flex-1 py-2 text-white rounded text-sm font-medium disabled:opacity-40"
              style={{ background: 'var(--color-primary)' }}>
              Import from Tally
            </button>
          )}
          {status === 'importing' && (
            <button disabled className="flex-1 py-2 text-white rounded text-sm font-medium opacity-60"
              style={{ background: 'var(--color-primary)' }}>
              Importing…
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Real Books dual-file upload modal ────────────────────────────────────────
function RealBooksUploadModal({ entity, entityId, hasBranches, onUploaded, onCancel }) {
  const [tbFile, setTBFile]         = useState(null)
  const [masterFile, setMasterFile] = useState(null)
  const [tbData, setTBData]         = useState(null)
  const [masterData, setMasterData] = useState(null)
  const [period, setPeriod]         = useState('')  // auto-detected from file, used as fallback
  const [periodPick, setPeriodPick] = useState(null)
  const [branchName, setBranchName] = useState('')
  const [error, setError]           = useState('')
  const [busy, setBusy]             = useState(false)
  const containerRef = useModalKeys({ onClose: onCancel })

  const handleTB = async (e) => {
    setError(''); const f = e.target.files?.[0]; if (!f) return
    setTBFile(f)
    try {
      const buf = await f.arrayBuffer()
      const parsed = parseRealBooksTB(buf)
      setTBData(parsed)
      if (parsed.period && !period) setPeriod(parsed.period)
    } catch (err) { setError('TB parse failed: ' + (err.message || err)); setTBData(null) }
  }

  const handleMaster = async (e) => {
    setError(''); const f = e.target.files?.[0]; if (!f) return
    setMasterFile(f)
    try {
      const buf = await f.arrayBuffer()
      const parsed = parseRealBooksMaster(buf)
      setMasterData(parsed)
    } catch (err) { setError('Master parse failed: ' + (err.message || err)); setMasterData(null) }
  }

  const matchStats = React.useMemo(() => {
    if (!tbData || !masterData) return null
    const map = masterData.masterMap || {}
    let matched = 0
    for (const r of tbData.rows) {
      if (map[r.name.toLowerCase()]) matched++
    }
    return { matched, total: tbData.rows.length }
  }, [tbData, masterData])

  const canUpload = !!(tbData?.rows?.length && masterData?.masterMap && entityId && periodPick?.entityPeriodId)

  const handleUpload = async () => {
    if (!canUpload) return
    if (hasBranches && !branchName) { await tellDialog('Choose a branch', BRANCH_REQUIRED_MESSAGE); return }
    const proceed = await confirmIfPeriodAlreadyHasTB(periodPick.entityPeriodId, branchName)
    if (!proceed) return
    setBusy(true); setError('')
    try {
      const rows = buildTBRowsFromRealBooks(tbData.rows, masterData.masterMap, masterData.groupHierarchyMap, masterData.groupNatureMap)
      const res = await fsgApi?.uploadRealBooksTB({
        entityId, period: periodPick.periodText || period || tbData.period || '',
        fileName: tbFile?.name || 'RealBooks_TB.xlsx',
        tbRows: rows,
        branchName: branchName || '',
        entityPeriodId: periodPick.entityPeriodId,
      })
      onUploaded(res.tb)
    } catch (err) {
      setError(err.message || 'Upload failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-box max-w-xl" ref={containerRef} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-blue-900">Upload Real Books Trial Balance</h2>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600 text-xl">&times;</button>
        </div>
        <div className="space-y-3">
          <div>
            <FinancialPeriodPicker entity={entity} value={periodPick} onChange={setPeriodPick} allowCustom={false} />
            {period && !periodPick && (
              <p className="text-[10px] text-gray-400 mt-1">File suggests period: <strong>{formatDisplayDateRange(period)}</strong> — still requires selecting a real Financial Period above.</p>
            )}
          </div>
          {hasBranches && <BranchSelect entityId={entityId} value={branchName} onChange={setBranchName} />}
          <div className="border border-gray-200 rounded p-3 bg-gray-50">
            <label className="block text-xs font-semibold text-blue-900 mb-1">
              1. Trial Balance Excel <span className="font-normal text-gray-400">(Ledger Group Details Pivot Structure)</span>
            </label>
            <input type="file" accept=".xlsx,.xls" onChange={handleTB} className="text-xs" />
            {tbFile && (
              <div className="mt-1 text-[11px] text-gray-600">
                <span className="font-medium">{tbFile.name}</span>
                {tbData && <span className="ml-2 text-green-700">{tbData.rows.length} ledger rows parsed</span>}
              </div>
            )}
          </div>
          <div className="border border-gray-200 rounded p-3 bg-gray-50">
            <label className="block text-xs font-semibold text-blue-900 mb-1">
              2. Ledger Master Excel <span className="font-normal text-gray-400">(Chart of Accounts with Nature &amp; Group Hierarchy)</span>
            </label>
            <input type="file" accept=".xlsx,.xls" onChange={handleMaster} className="text-xs" />
            {masterFile && (
              <div className="mt-1 text-[11px] text-gray-600">
                <span className="font-medium">{masterFile.name}</span>
                {masterData && (
                  <span className="ml-2 text-green-700">{masterData.ledgerCount} ledgers in master</span>
                )}
              </div>
            )}
          </div>
          {matchStats && (
            <div className={`text-xs px-2 py-1.5 rounded border ${matchStats.matched === matchStats.total ? 'bg-green-50 text-green-800 border-green-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
              <span className="font-semibold">{matchStats.matched} / {matchStats.total}</span> TB ledgers matched in master
              {matchStats.matched < matchStats.total && (
                <span className="ml-1">— {matchStats.total - matchStats.matched} unmatched ledgers will upload without hierarchy (mapping may be less accurate).</span>
              )}
            </div>
          )}
          {error && <div className="text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 text-xs">{error}</div>}
        </div>
        <div className="flex gap-2 mt-4">
          <button onClick={onCancel} disabled={busy} className="flex-1 py-2 border border-gray-300 text-gray-600 rounded text-sm hover:bg-gray-50 transition">Cancel</button>
          <button
            onClick={handleUpload}
            disabled={!canUpload || busy}
            className="flex-1 py-2 text-white rounded text-sm font-medium hover:opacity-90 disabled:opacity-40 transition" style={{ background: 'var(--color-primary)' }}
          >
            {busy ? 'Uploading…' : 'Upload'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Zoho Books single-file upload modal ──────────────────────────────────────
const fmtInr = (n) => Math.abs(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const drCr = (n) => (Math.abs(n) < 0.005 ? '' : n > 0 ? ' Dr' : ' Cr')

// Dates found in a Financial Period label ("2025-04-01 To 2026-03-31", "01/04/2025 To 31/03/2026"…)
// as ISO strings, so the file's period can be compared with the period the user picked.
function isoDatesIn(text) {
  const out = []
  const rx = /(\d{4})-(\d{2})-(\d{2})|(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/g
  let m
  while ((m = rx.exec(text || ''))) {
    out.push(m[1] ? `${m[1]}-${m[2]}-${m[3]}` : `${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}`)
  }
  return out
}

const ZOHO_SECTION_ORDER = ['Assets', 'Liabilities', 'Equities', 'Income', 'Expense']

// One modal for the two single-file formats that arrive with a Dr + / Cr − (Zoho) or Dr / Cr suffixed (Busy) balance.
const SINGLE_FILE_FLAVORS = {
  zoho: {
    label: 'Zoho Books', fileName: 'Zoho_TB.xlsx', hint: 'Zoho Books — Reports → Trial Balance → Export',
    parse: parseZohoTB, build: buildTBRowsFromZoho, api: 'uploadZohoTB', order: ZOHO_SECTION_ORDER,
    signNote: 'Zoho shows a Debit balance as + and a Credit balance as −; FSG Bharat stores the opposite. Every opening and closing balance is converted on upload — nothing to change by hand. A ledger’s side (asset / liability / income / expense) comes from the Zoho section it sits in, not from the sign of its balance.',
  },
  busy: {
    label: 'Busy', fileName: 'Busy_TB.xlsx', hint: 'Busy — Display → Trial Balance → Export to Excel',
    parse: parseBusyTB, build: buildTBRowsFromBusy, api: 'uploadBusyTB', order: ['Assets', 'Liabilities', 'Equities', 'Income', 'Expense'],
    signNote: 'Busy shows balances with Dr / Cr; FSG Bharat stores a Debit as − and a Credit as +. Every balance is converted on upload. The group tree comes from Busy’s indentation and each group is checked against the accounts under it; a ledger’s side comes from the Busy primary group it sits in. Busy’s Trial Balance carries no closing stock — enter Opening / Closing Stock and its categories (Raw Materials, WIP, Finished Goods, Stock-in-Trade, Stores & Spares) in the Stock menu.',
  },
}

function ZohoUploadModal({ entity, entityId, hasBranches, onUploaded, onCancel, flavor = 'zoho' }) {
  const FL = SINGLE_FILE_FLAVORS[flavor] || SINGLE_FILE_FLAVORS.zoho
  const [file, setFile]             = useState(null)
  const [parsed, setParsed]         = useState(null)
  const [periodPick, setPeriodPick] = useState(null)
  const [branchName, setBranchName] = useState('')
  const [error, setError]           = useState('')
  const [busy, setBusy]             = useState(false)
  const containerRef = useModalKeys({ onClose: onCancel })

  const handleFile = async (e) => {
    setError(''); const f = e.target.files?.[0]; if (!f) return
    setFile(f)
    try {
      setParsed(FL.parse(await f.arrayBuffer()))
    } catch (err) { setError(err.message || String(err)); setParsed(null) }
  }

  const canUpload = !!(parsed?.rows?.length && entityId && periodPick?.entityPeriodId)

  // The file's own period vs the Financial Period the user picked — advisory only.
  const periodNote = React.useMemo(() => {
    if (!parsed?.from || !parsed?.to || !periodPick?.periodText) return null
    const d = isoDatesIn(periodPick.periodText)
    if (d.length < 2) return null
    return (d[0] === parsed.from && d[1] === parsed.to) ? null
      : `The file covers ${parsed.periodLabel}, but the selected Financial Period is ${periodPick.periodText}.`
  }, [parsed, periodPick])

  const handleUpload = async () => {
    if (!canUpload) return
    if (hasBranches && !branchName) { await tellDialog('Choose a branch', BRANCH_REQUIRED_MESSAGE); return }
    const proceed = await confirmIfPeriodAlreadyHasTB(periodPick.entityPeriodId, branchName)
    if (!proceed) return
    setBusy(true); setError('')
    try {
      const rows = FL.build(parsed, { constitution: entity?.constitution })
      const res = await fsgApi?.[FL.api]({
        entityId, period: periodPick.periodText || parsed.periodLabel || '',
        fileName: file?.name || FL.fileName,
        tbRows: rows,
        branchName: branchName || '',
        entityPeriodId: periodPick.entityPeriodId,
      })
      onUploaded(res.tb)
    } catch (err) {
      setError(err.message || 'Upload failed.')
    } finally {
      setBusy(false)
    }
  }

  const st = parsed?.stats
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-box max-w-xl" ref={containerRef} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-blue-900">Upload {FL.label} Trial Balance</h2>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600 text-xl">&times;</button>
        </div>
        <div className="space-y-3">
          <FinancialPeriodPicker entity={entity} value={periodPick} onChange={setPeriodPick} allowCustom={false} />
          {hasBranches && <BranchSelect entityId={entityId} value={branchName} onChange={setBranchName} />}
          <div className="border border-gray-200 rounded p-3 bg-gray-50">
            <label className="block text-xs font-semibold text-blue-900 mb-1">
              Trial Balance Excel <span className="font-normal text-gray-400">({FL.hint})</span>
            </label>
            <input type="file" accept=".xlsx,.xls" onChange={handleFile} className="text-xs" />
            {file && parsed && (
              <div className="mt-1 text-[11px] text-gray-600">
                <span className="font-medium">{file.name}</span>
                <span className="ml-2 text-green-700">{st.imported} ledgers with figures (of {parsed.allRowCount} accounts; {st.zeroSkipped} with nothing in them skipped)</span>
              </div>
            )}
          </div>

          {parsed && (
            <div className="border border-gray-200 rounded p-2 text-[11px] text-gray-700">
              <div className="mb-1">
                {parsed.entityName && <span className="font-semibold">{parsed.entityName}</span>}
                {parsed.periodLabel && <span className="ml-2 text-gray-500">{parsed.periodLabel}</span>}
              </div>
              <table className="w-full">
                <thead>
                  <tr className="text-gray-500 border-b border-gray-200">
                    <th className="text-left font-medium py-0.5">Section</th>
                    <th className="text-right font-medium">Accounts</th>
                    <th className="text-right font-medium">Closing per {FL.label} <span className="text-gray-400">(Dr +, Cr −)</span></th>
                    <th className="text-right font-medium">Stored in FSG Bharat <span className="text-gray-400">(Dr −, Cr +)</span></th>
                  </tr>
                </thead>
                <tbody>
                  {FL.order.map(k => {
                    const sec = st.sections[k]
                    if (!sec || !sec.count) return null
                    const zohoSigned = sec.closing
                    const fsg = -sec.closing
                    return (
                      <tr key={k} className="border-b border-gray-100">
                        <td className="py-0.5">{k}</td>
                        <td className="text-right">{sec.count}</td>
                        <td className="text-right tabular-nums">{zohoSigned < 0 ? '−' : ''}{fmtInr(zohoSigned)}{drCr(zohoSigned)}</td>
                        <td className="text-right tabular-nums">{fsg < 0 ? '−' : ''}{fmtInr(fsg)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5">
                <span className={Math.abs(st.sumClosing) < 0.01 ? 'text-green-700' : 'text-red-600'}>
                  {Math.abs(st.sumClosing) < 0.01 ? '✓ Trial Balance balances (Dr = Cr)' : `✗ Out of balance by ${fmtInr(st.sumClosing)}`}
                </span>
                {st.grandDebit != null && (
                  <span className={Math.abs(st.sumDebit - st.grandDebit) < 0.01 && Math.abs(st.sumCredit - st.grandCredit) < 0.01 ? 'text-green-700' : 'text-red-600'}>
                    {Math.abs(st.sumDebit - st.grandDebit) < 0.01 && Math.abs(st.sumCredit - st.grandCredit) < 0.01
                      ? '✓ Agrees with the file’s own “Total for Trial Balance”'
                      : '✗ Does not agree with the file’s own “Total for Trial Balance”'}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-[10px] text-gray-400">
                {FL.signNote}
              </p>
            </div>
          )}

          {parsed?.warnings?.length > 0 && (
            <div className="text-xs px-2 py-1.5 rounded border bg-amber-50 text-amber-800 border-amber-200 space-y-0.5">
              {parsed.warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
            </div>
          )}
          {periodNote && (
            <div className="text-xs px-2 py-1.5 rounded border bg-amber-50 text-amber-800 border-amber-200">⚠ {periodNote} Upload only if this is intended.</div>
          )}
          {error && <div className="text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 text-xs">{error}</div>}
        </div>
        <div className="flex gap-2 mt-4">
          <button onClick={onCancel} disabled={busy} className="flex-1 py-2 border border-gray-300 text-gray-600 rounded text-sm hover:bg-gray-50 transition">Cancel</button>
          <button
            onClick={handleUpload}
            disabled={!canUpload || busy}
            className="flex-1 py-2 text-white rounded text-sm font-medium hover:opacity-90 disabled:opacity-40 transition" style={{ background: 'var(--color-primary)' }}
          >
            {busy ? 'Uploading…' : 'Upload'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Upload TB — manages the list of uploaded Trial Balances, the upload flow
// itself, and TB-level housekeeping (delete). The Actual TB tab reads whatever
// TB this tab makes active. ──────────────────────────────────────────────
export default function UploadTB({ entity, activeTB, activeRsId, onTBLoaded, onGoToStock, onOpenMapped,
  entityPeriods = [], currentEntityPeriodId = null, onPeriodChange, prevTB = null, onPrevTBChange, onUseAsPrevious }) {
  const [uploading, setUploading]   = useState(false)
  const [error, setError]           = useState('')
  const [showFormatChooser, setShowFormatChooser] = useState(false)
  const [showTallyModal, setShowTallyModal] = useState(false)
  const [showRealBooksModal, setShowRealBooksModal] = useState(false)
  const [showZohoModal, setShowZohoModal] = useState(false)
  const [showBusyModal, setShowBusyModal] = useState(false)
  const [showTallyAutoModal, setShowTallyAutoModal] = useState(false)
  const [showSimpleModal, setShowSimpleModal] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // T-088 phase 2: one "After upload" strip replaces the Stock question, the balance notice and the up-front workings question.
  const [strip, setStrip] = useState(null)
  // Re-import notice: { entries, changes, newTb, fromTb } when the earlier version of this year has posted AJEs (needs the AJE storage)
  const [reimport, setReimport] = useState(null)
  const [reimportBusy, setReimportBusy] = useState(false)
  const [deleting, setDeleting]     = useState(false)
  // T-044: { mode: 'carry' | 'import', fromTb?, toTb, areas, source?, bytes?, warning? } while the workings dialog is open
  const [workingsPrompt, setWorkingsPrompt] = useState(null)
  // T-072: { newTb, prior } while the "bring your work to the new version" questions are open
  const [versionPrompt, setVersionPrompt] = useState(null)

  // T-072: the earlier versions of the new Trial Balance's year and branch, latest first.
  const priorVersionsOf = async (newTB) => {
    if (!newTB?.id || !newTB.entity_period_id) return []
    try {
      return ((await fsgApi?.getTBsForEntityPeriod(newTB.entity_period_id)) || [])
        .filter(t => t.id !== newTB.id && (t.branch_name || '') === (newTB.branch_name || ''))
        .sort((x, y) => y.id - x.id)
    } catch { return [] }   // best-effort: the upload itself already succeeded
  }
  // After every upload: map the new Trial Balance on the default rules at once, check that it balances, and show one strip with
  // what happened and what is still open (workings of an earlier version, Stock). Nothing blocks the screen; the earlier
  // version's workings are offered, not asked for up front (the answer used to decide how the version was mapped; Carry over
  // below maps it again with the answer).
  // Posted AJEs on the version this one replaces: list the ledgers whose imported balance is different now.
  const importedOf = (rows) => Object.fromEntries((rows || []).map(r => [String(r.ledger_code || r.name || '').trim().toLowerCase(), parseFloat(r.imported_closing_balance ?? r.closing_balance) || 0]))
  const checkReimport = async (newTB, prior) => {
    setReimport(null)
    if (!prior.length || !ajeApi.available()) return
    try {
      const fromTb = prior[0]
      const posted = ((await ajeApi.list(fromTb.id)) || []).filter(e => e.status !== 'draft')
      if (!posted.length) return
      const [oldRows, newRows] = await Promise.all([fsgApi.getTBRows(fromTb.id), fsgApi.getTBRows(newTB.id)])
      const effects = ledgerEffects(posted)
      const names = new Map((oldRows || []).map(r => [String(r.ledger_code || r.name || '').trim().toLowerCase(), r.name]))
      const changes = reimportChanges(importedOf(oldRows), importedOf(newRows), effects).map(c => ({ ...c, ledger_name: names.get(c.ledger_key) }))
      setReimport({ entries: posted, changes, newTb: newTB, fromTb })
    } catch { /* the notice is advice; the import itself is done */ }
  }
  const cancelReimport = async () => {
    const p = reimport
    if (!p) return
    const { ok } = await askDialog({ title: 'Cancel this import?', text: `${tbDisplayName(p.newTb)} will be deleted. ${tbDisplayName(p.fromTb)} stays as it is.`, confirmLabel: 'Delete the new import', cancelLabel: 'Keep it', tone: 'warning' })
    if (!ok) return
    setReimportBusy(true)
    try { await fsgApi.deleteTB(p.newTb.id); setReimport(null); setStrip(null); onTBLoaded(p.fromTb) }
    catch (e) { setError(e.message || 'The import could not be cancelled.') }
    finally { setReimportBusy(false) }
  }
  const keepAjes = async () => {
    const p = reimport
    if (!p) return
    setReimportBusy(true)
    try {
      const res = await ajeApi.carry(p.fromTb.id, p.newTb.id)
      setReimport(null); onTBLoaded({ ...p.newTb })
      // an entry whose ledger is not in the new import is reported, never dropped silently
      if (res?.skipped?.length) setError(`${res.copied} AJE${res.copied === 1 ? '' : 's'} carried. Not carried: ` + res.skipped.map(x => `${x.no} (${x.reason}${x.ledgers?.length ? ': ' + x.ledgers.join(', ') : ''})`).join('; ') + '. Check these ledgers in the new import, then pass the entries again.')
    }
    catch (e) { setError(e.message || 'The AJEs could not be carried to the new version.') }
    finally { setReimportBusy(false) }
  }
  const afterUpload = async (newTB) => {
    const prior = await priorVersionsOf(newTB)
    const summary = await runAutoMapping(newTB.id)
    const balance = await checkBalance(newTB.id)
    const ledgers = newTB.row_count ?? null
    await checkReimport(newTB, prior)
    setStrip({
      ledgers,
      mapped: summary ? summary.total : null,
      skipped: summary && ledgers != null ? Math.max(0, ledgers - summary.total) : 0,
      balance,
      stock: 'todo',
      carry: prior.length ? { state: 'todo', from: tbDisplayName(prior[0]), prior, newTb: newTB } : null,
    })
  }
  const confirmVersionCarry = async ({ fromTbId, include, carryRules }) => {
    const p = versionPrompt
    const mapped = await runAutoMapping(p.newTb.id, { carryRules })
    let result = { carried: [], skipped: [] }
    if (include.length) result = await fsgApi.carryOverWorkings({ fromTbId, toTbId: p.newTb.id, include })
    setVersionPrompt(null)
    const rulesLine = carryRules
      ? `Learned Ledger Rules carried forward${mapped?.carriedForward ? `: ${mapped.carriedForward} ledger${mapped.carriedForward === 1 ? '' : 's'} categorised as before` : ''}.`
      : 'Learned Ledger Rules not carried: this version is mapped on the default rules.'
    const balance = await checkBalance(p.newTb.id)
    const ledgers = p.newTb.row_count ?? null
    setStrip(prev => prev && {
      ...prev, balance,
      mapped: mapped ? mapped.total : prev.mapped,
      skipped: mapped && ledgers != null ? Math.max(0, ledgers - mapped.total) : prev.skipped,
      stock: result.carried.some(c => c.key === 'stock') ? 'done' : prev.stock,
      carry: { ...prev.carry, state: 'done', note: [include.length ? result.carried.map(c => `${c.label} (${c.count})`).join(', ') || 'nothing was copied' : 'no details copied', rulesLine].join('. ') },
    })
    onTBLoaded({ ...p.newTb })   // every screen re-reads the Trial Balance
  }
  const closeWorkingsPrompt = () => { setWorkingsPrompt(null) }
  const confirmWorkings = async (include) => {
    const p = workingsPrompt
    const result = p.mode === 'carry'
      ? await fsgApi.carryOverWorkings({ fromTbId: p.fromTb.id, toTbId: p.toTb.id, include })
      : await fsgApi.importWorkings({ tbId: p.toTb.id, bytes: p.bytes, include })
    await tellDialog('Your work has been copied', workingsResultText(result), { tone: 'info' })
    closeWorkingsPrompt()
    onTBLoaded({ ...p.toTb })   // every screen re-reads the Trial Balance
  }
  const handleDownloadWorkings = () => activeTB?.id && downloadWorkingsFile(activeTB.id)
  const handleUploadWorkings = async () => {
    if (!activeTB?.id) return
    try {
      const result = await fsgApi?.openFileDialog({ filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }], properties: ['openFile'] })
      const filePath = result?.filePaths?.[0]
      if (!filePath) return
      const bytes = await fsgApi.readFile(filePath)
      const preview = await fsgApi.importWorkings({ tbId: activeTB.id, bytes, dryRun: true })
      if (!preview.sameClient) { await tellDialog('Wrong file', `This workings file belongs to "${preview.source?.entityName || 'another client'}", not to ${entity?.name}.`); return }
      if (!preview.areas.some(a => a.count > 0)) { await tellDialog('Empty file', 'This workings file is empty.'); return }
      setWorkingsPrompt({ mode: 'import', toTb: activeTB, areas: preview.areas, source: preview.source, bytes,
        warning: preview.sameYear ? '' : `This file was downloaded from financial year ${preview.source?.yearLabel || '(unknown)'}, not ${activeTB.period || 'this year'}. Its figures (Stock, depreciation, adjustments) belong to that year: tick only what applies.` })
    } catch (e) { await tellDialog('The file could not be read', String(e?.message || e)) }
  }

  const handleUpload = () => {
    if (!entity) { setError('Please select an entity first.'); return }
    setError('')
    setShowFormatChooser(true)
  }

  const handleFormatChosen = async (format) => {
    setShowFormatChooser(false)
    if (format === 'tally') {
      setShowTallyModal(true)
      return
    }
    if (format === 'realbooks') {
      setShowRealBooksModal(true)
      return
    }
    if (format === 'zoho') {
      setShowZohoModal(true)
      return
    }
    if (format === 'busy') {
      setShowBusyModal(true)
      return
    }
    if (format === 'tally_auto') {
      setShowTallyAutoModal(true)
      return
    }
    if (format === 'simple') {
      setShowSimpleModal(true)
    }
  }

  // First-run auto-mapping — fires once right after a genuinely fresh
  // upload/import (not when the user just re-selects an existing TB from
  // the dropdown, and not on delete). Best-effort: a failure here shouldn't
  // block the upload from being reported as successful — the user can
  // still run it manually from Mapped TB.
  //
  // Deliberately does NOT trust the `activeRsId` prop here — it's set
  // asynchronously in App.jsx right after an entity is created/selected
  // (awaits getRuleSets() before calling setActiveRsId), so a fresh
  // "create entity → immediately upload TB" flow can race ahead of it and
  // run mapping against a stale or not-yet-set rule set, silently
  // corrupting classification (e.g. a caption resolved against the wrong
  // rule set's data). Re-fetching the entity's actual default rule set
  // right here, at the moment of upload, closes that race regardless of
  // whatever state App.jsx currently holds.
  const runAutoMapping = async (tbId, extra = {}) => {
    if (!tbId || !entity?.id) return null
    try {
      const ruleSets = await fsgApi?.getRuleSets(entity.id)
      const rsId = ruleSets?.find(r => r.is_default)?.id || ruleSets?.[0]?.id || activeRsId
      if (!rsId) return null
      // T-120: every ledger is mapped, nil-balance ones too ("Mapping not required" when the rules cannot categorise them).
      return await fsgApi?.runMapping(tbId, rsId, { ...extra })
    } catch { return null /* non-fatal — user can re-run manually from Mapped TB */ }
  }

  // The net of every ledger: nil in a balanced Trial Balance. Returns { opening, closing } when it is not, else null.
  const checkBalance = async (tbId) => {
    try {
      const rowData = await fsgApi?.getTBRows(tbId)
      if (rowData && rowData.length > 0) {
        const totalOpening = rowData.reduce((s, r) => s + (parseFloat(r.opening_balance) || 0), 0)
        const totalClosing = rowData.reduce((s, r) => s + (parseFloat(r.closing_balance) || 0), 0)
        if (Math.abs(totalOpening) > 0.01 || Math.abs(totalClosing) > 0.01) return { opening: totalOpening, closing: totalClosing }
      }
    } catch { /* the Trial Balance checks above the grid say the same */ }
    return null
  }

  const handleZohoUploaded = async (newTB) => {
    setShowZohoModal(false)
    setShowBusyModal(false)
    await handleRealBooksUploaded(newTB, { keepRealBooksModal: true })
  }

  // Shared by every single-step "prepared rows" upload (Real Books, Zoho).
  const handleRealBooksUploaded = async (newTB, { keepRealBooksModal = false } = {}) => {
    if (!keepRealBooksModal) setShowRealBooksModal(false)
    if (!newTB) return
    try {
      onTBLoaded(newTB)
      await afterUpload(newTB)
    } catch (err) {
      setError(err.message || 'Post-upload load failed.')
    }
  }

  const handleTallyUploaded = async (newTB) => {
    setShowTallyModal(false)
    if (!newTB) return
    try {
      onTBLoaded(newTB)
      await afterUpload(newTB)
    } catch (err) {
      setError(err.message || 'Post-upload load failed.')
    }
  }

  // Escape closes confirmDelete
  useEffect(() => {
    if (!confirmDelete) return
    const handler = (e) => { if (e.key === 'Escape') setConfirmDelete(false) }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [confirmDelete])

  // Adjustments typed on the Mapped TB go with the Trial Balance - say so before it is deleted.
  const [deleteAdjCount, setDeleteAdjCount] = useState(0)
  useEffect(() => {
    if (!confirmDelete || !activeTB?.id) { setDeleteAdjCount(0); return }
    Promise.resolve(fsgApi?.getAdjustmentSummary?.(activeTB.id))
      .then(s => setDeleteAdjCount(s?.rows_adjusted || 0)).catch(() => setDeleteAdjCount(0))
  }, [confirmDelete, activeTB?.id])

  const handleDeleteTB = async () => {
    if (!activeTB) return
    setDeleting(true)
    setError('')
    try {
      await fsgApi?.deleteTB(activeTB.id)
      onTBLoaded(null)
    } catch (err) {
      setError(err.message || 'Delete failed.')
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  // T-073: the blank simple format (Trial Balance and Groups sheets).
  const handleDownloadTemplate = async () => {
    try { await downloadSimpleTbTemplate() } catch (err) { setError(err.message) }
  }

  return (
    <div className="flex flex-col h-full p-4 gap-2">
      {/* One screen for the Trial Balance (T-088, owner 27 Nov 2026; merged with Actual Trial Balance): the Year, Trial Balance and
          Previous Year on the left, the file actions on the right (template, workings, upload - the primary action - and the
          rarely used ones under the ⋯ menu), the grid below. There is no second copy of the grid on another screen. */}
      <TBContextBar
        entity={entity}
        entityPeriods={entityPeriods}
        currentEntityPeriodId={currentEntityPeriodId}
        onPeriodChange={onPeriodChange}
        activeTB={activeTB}
        prevTB={prevTB}
        onPrevTBChange={onPrevTBChange}
        onOpenTB={onTBLoaded}
        onUseAsPrevious={onUseAsPrevious}
        toolbarLabel="Trial Balance"
      >
        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          title="The blank simple Trial Balance format"
          aria-label="Download Template"
        >
          Template
        </button>

        {activeTB && Number.isInteger(Number(activeTB.id)) && (
          <FsrMenu
            label="Workings"
            ariaLabel="Workings"
            align="right"
            width={256}
            items={[
              { key: 'workings-download', label: '⬇ Download all workings', onClick: handleDownloadWorkings },
              { key: 'workings-upload', label: '⬆ Upload all workings', onClick: handleUploadWorkings },
            ]}
            title="One Excel file with every working of this Trial Balance: Fill Details, depreciation, Stock, manual PY, remarks, adjustments, journal entries and the client's learned ledger rules"
          />
        )}

        <button
          type="button"
          onClick={handleUpload}
          disabled={uploading || !entity}
          className="fsr-primary inline-flex h-8 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold disabled:opacity-40"
          title={activeTB ? 'Upload a new Trial Balance (a second upload for the same year becomes its next version)' : 'Upload the Trial Balance for this year'}
        >
          {uploading ? 'Uploading…' : 'Upload Trial Balance'}
        </button>

        {activeTB && (
          <FsrMenu
            ariaLabel="More actions"
            chevron={false}
            align="right"
            width={224}
            buttonClassName="fsr-keep inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-sm text-slate-800 shadow-sm hover:border-slate-400 hover:bg-slate-50 aria-expanded:border-blue-600 aria-expanded:bg-blue-50"
            label="⋯"
            items={[
              { key: 'delete-tb', label: 'Delete this Trial Balance…', danger: true, disabled: deleting, onClick: () => setConfirmDelete(true) },
            ]}
          />
        )}
      </TBContextBar>

      {reimport && (
        <ReimportNotice entries={reimport.entries} changes={reimport.changes} busy={reimportBusy} canKeep={ajeApi.canCarry()}
          onCancelImport={cancelReimport} onKeepAjes={keepAjes} />
      )}

      <AfterUploadStrip
        strip={strip}
        onOpenStock={() => { setStrip(null); onGoToStock?.() }}
        onSkipStock={() => setStrip(prev => prev && { ...prev, stock: 'skipped' })}
        onCarry={() => strip?.carry && setVersionPrompt({ newTb: strip.carry.newTb, prior: strip.carry.prior })}
        onSkipCarry={() => setStrip(prev => prev && { ...prev, carry: { ...prev.carry, state: 'skipped' } })}
        onReview={() => { setStrip(null); onOpenMapped?.() }}
        onDismiss={() => setStrip(null)}
      />

      {!entity && (
        <div className="text-amber-600 text-sm bg-amber-50 border border-amber-200 rounded px-3 py-2">
          Please select or create an entity from the top bar before uploading a Trial Balance.
        </div>
      )}

      {error && <div className="text-red-500 text-sm bg-red-50 border border-red-200 rounded px-3 py-2">{error}</div>}

      {/* T-088 (owner, 27 Nov 2026): a Trial Balance already in the database is shown here, not only on Actual Trial Balance. */}
      {activeTB ? (
        <div className="flex-1 min-h-0" data-testid="upload-tb-current">
          <ActualTBTable entity={entity} activeTB={activeTB} embedded />
        </div>
      ) : entity && (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6" data-testid="upload-tb-empty">
          <p className="text-sm font-semibold text-slate-800">No Trial Balance for this year yet</p>
          <p className="mt-1 max-w-md text-sm text-slate-500">Upload it from Tally, Zoho, Busy, Real Books or the simple Excel format. Get the blank format with Download Template.</p>
          <button onClick={handleUpload} disabled={uploading}
            className="mt-4 flex items-center gap-2 px-4 py-2 text-white text-sm font-semibold rounded hover:opacity-90 disabled:opacity-40 transition" style={{ background: 'var(--color-primary)' }}>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
            {uploading ? 'Uploading…' : 'Upload Trial Balance'}
          </button>
        </div>
      )}

      {/* T-072: bring the work of an earlier version to the new one */}
      {versionPrompt && (
        <VersionCarryModal
          newTb={versionPrompt.newTb}
          priorVersions={versionPrompt.prior}
          loadAreas={async (tbId) => ((await fsgApi?.workingsSummary(tbId))?.areas || [])}
          onConfirm={confirmVersionCarry}
          onCancel={() => setVersionPrompt(null)}
        />
      )}

      {/* T-044: carry workings over to the new Trial Balance / bring them back from a file */}
      {workingsPrompt && (
        <WorkingsModal
          title={workingsPrompt.mode === 'carry' ? 'Carry your workings over to the new Trial Balance?' : 'Upload workings into this Trial Balance'}
          intro={workingsPrompt.mode === 'carry'
            ? `The earlier Trial Balance of this year (${workingsPrompt.fromTb.filename || `#${workingsPrompt.fromTb.id}`}) holds the work below. Tick what to copy to the new one (${workingsPrompt.toTb.filename || `#${workingsPrompt.toTb.id}`}). The earlier Trial Balance is kept as it is. Categorisation decisions are carried forward by themselves.`
            : `From the file of ${workingsPrompt.source?.entityName || 'this client'}, ${workingsPrompt.source?.yearLabel || ''} (${workingsPrompt.source?.filename || 'Trial Balance'}). Ticked items replace the same items in this Trial Balance.`}
          warning={workingsPrompt.warning || ''}
          areas={workingsPrompt.areas}
          confirmLabel={workingsPrompt.mode === 'carry' ? 'Carry over' : 'Upload'}
          onConfirm={confirmWorkings}
          onClose={() => closeWorkingsPrompt(false)}
        />
      )}

      {/* Format chooser modal */}
      {showFormatChooser && (
        <FormatChooserModal
          onChoose={handleFormatChosen}
          onCancel={() => setShowFormatChooser(false)}
        />
      )}

      {/* Real Books dual-file upload modal */}
      {showRealBooksModal && (
        <RealBooksUploadModal
          entity={entity}
          entityId={entity?.id}
          hasBranches={!!entity?.has_branches}
          onUploaded={handleRealBooksUploaded}
          onCancel={() => setShowRealBooksModal(false)}
        />
      )}

      {/* Zoho Books single-file upload modal */}
      {showZohoModal && (
        <ZohoUploadModal
          entity={entity}
          entityId={entity?.id}
          hasBranches={!!entity?.has_branches}
          onUploaded={handleZohoUploaded}
          onCancel={() => setShowZohoModal(false)}
        />
      )}

      {/* Busy single-file upload modal (same flow as Zoho) */}
      {showBusyModal && (
        <ZohoUploadModal
          flavor="busy"
          entity={entity}
          entityId={entity?.id}
          hasBranches={!!entity?.has_branches}
          onUploaded={handleZohoUploaded}
          onCancel={() => setShowBusyModal(false)}
        />
      )}

      {/* Tally dual-file upload modal */}
      {showTallyModal && (
        <TallyUploadModal
          entity={entity}
          entityId={entity?.id}
          hasBranches={!!entity?.has_branches}
          onUploaded={handleTallyUploaded}
          onCancel={() => setShowTallyModal(false)}
        />
      )}

      {/* Tally Auto-Import modal */}
      {showTallyAutoModal && (
        <TallyAutoModal
          entity={entity}
          entityId={entity?.id}
          hasBranches={!!entity?.has_branches}
          onUploaded={(tb) => { handleTallyUploaded(tb); setShowTallyAutoModal(false) }}
          onCancel={() => setShowTallyAutoModal(false)}
        />
      )}

      {/* T-073: simple Excel format (Trial Balance and Masters in one workbook) */}
      {showSimpleModal && (
        <SimpleTbUploadModal
          entity={entity}
          entityId={entity?.id}
          hasBranches={!!entity?.has_branches}
          confirmVersion={confirmIfPeriodAlreadyHasTB}
          onUploaded={(tb) => { setShowSimpleModal(false); handleTallyUploaded(tb) }}
          onCancel={() => setShowSimpleModal(false)}
        />
      )}

      {/* Delete TB confirmation */}
      {confirmDelete && (
        <div className="modal-backdrop" onClick={() => setConfirmDelete(false)}>
          <div className="modal-box max-w-sm" onClick={e => e.stopPropagation()}>
            <h2 className="text-base font-bold text-red-700 mb-2">Delete Trial Balance?</h2>
            <p className="text-sm text-gray-600 mb-1">
              This will permanently delete:
            </p>
            <ul className="text-sm text-gray-700 list-disc list-inside mb-4 space-y-0.5">
              <li>Trial Balance: <span className="font-semibold">{tbDisplayName(activeTB)}</span></li>
              <li>All {activeTB?.row_count || ''} ledger rows</li>
              <li>All mapping results for this TB</li>
              {deleteAdjCount > 0 && (
                <li className="text-red-700 font-semibold">All {deleteAdjCount} Trial Balance adjustment{deleteAdjCount === 1 ? '' : 's'} (Adjustments Dr / Cr) typed on the Mapped TB</li>
              )}
            </ul>
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 mb-4">
              This action cannot be undone.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmDelete(false)}
                className="flex-1 py-2 border border-gray-300 text-gray-600 rounded text-sm hover:bg-gray-50 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteTB}
                disabled={deleting}
                className="flex-1 py-2 bg-red-600 text-white rounded text-sm font-medium hover:bg-red-700 disabled:opacity-40 transition"
              >
                {deleting ? 'Deleting…' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
