import * as XLSX from 'xlsx-js-style'
import { fsgApi } from '../../api.js'
import { tallyGroupPath, groupDepth, groupTotalsSheetRows } from '../../../../../electron/fsg/shared/tallyGroups.js'

/**
 * Mapped Trial Balance with remarks, as an Excel file (the Export menu of Mapped Trial Balance).
 *
 * This is the export of the former "Mapped TB (Remarks)" screen: one row per ledger with the remarks of every scope
 * (TB, BS, P&L, Notes, Annexure). `rows` are the rows of remarks:consolidated.
 * T-122: the Tally groups come from the top down (Tally Group 1 = the main group under Primary) and the closing balance
 * as imported (what Tally shows), so any Tally group total can be checked with one filter; a second sheet totals each group.
 */
const num = (v) => (v != null ? Number(v) : null)

/** The header row for `depth` Tally group columns. */
export function remarksHeader(depth) {
  const groupHeads = Array.from({ length: depth }, (_, i) => `Tally Group ${i + 1}`)
  return ['Branch', 'Code', 'Ledger Name', ...groupHeads, 'ALIE', 'Mapping 1', 'Mapping 2', 'Mapping 3', 'Closing Bal. (as imported)', 'Closing Bal. (Revised)', 'PY Closing Bal.', 'Adjustments (Debit)', 'Adjustments (Credit)', 'TB Remark', 'BS Remark', 'PL Remark', 'Notes Remark', 'Annexure Remark']
}

/** The rows of the sheet, header first. Every row belongs to the same Trial Balance, so Branch repeats on purpose: it tells branch files apart. */
export function remarksSheetRows(rows, branchName = '') {
  const paths = rows.map(tallyGroupPath)
  const depth = groupDepth(paths)
  return {
    depth, paths,
    aoa: [remarksHeader(depth), ...rows.map((r, i) => [
      branchName,
      r.ledger_code || '', r.ledger_name || '',
      ...Array.from({ length: depth }, (_, k) => paths[i][k] || ''),
      r.alie || '',
      r.mapping1_resultant || '', r.mapping2_resultant || '', r.mapping3_resultant || '',
      num(r.imported_closing_balance),
      num(r.closing_balance),
      num(r.py_closing_balance),
      num(r.adj_debit),
      num(r.adj_credit),
      r.tb_remark || '', r.bs_remark || '', r.pl_remark || '', r.notes_remark || '', r.annexure_remark || '',
    ])],
  }
}

/** Builds the workbook and asks where to save it. Returns true when a file was written. */
export async function exportMappedRemarksExcel(rows, activeTB) {
  if (!rows?.length) return false
  const branchName = activeTB?.branch_name || ''
  const { aoa, depth, paths } = remarksSheetRows(rows, branchName)
  const header = aoa[0]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 16 }, { wch: 12 }, { wch: 32 }, ...Array.from({ length: depth }, () => ({ wch: 22 })), { wch: 20 }, { wch: 22 }, { wch: 24 }, { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 28 }]
  if (ws['!ref']) ws['!autofilter'] = { ref: ws['!ref'] }
  for (let c = 0; c < header.length; c++) {
    const addr = XLSX.utils.encode_cell({ c, r: 0 })
    if (ws[addr]) ws[addr].s = { font: { bold: true }, border: { bottom: { style: 'thin', color: { rgb: '000000' } } } }
  }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Mapped TB Remarks')
  const totals = groupTotalsSheetRows(rows.map((r, i) => ({
    path: paths[i], opening: r.opening_balance, debit: r.debit, credit: r.credit, closing: r.imported_closing_balance,
  })), depth)
  const wt = XLSX.utils.json_to_sheet(totals)
  wt['!cols'] = Object.keys(totals[0] || {}).map(k => ({ wch: k === 'Level' || k === 'Ledgers' ? 8 : k === 'Tally Group' ? 44 : 20 }))
  if (wt['!ref']) wt['!autofilter'] = { ref: wt['!ref'] }
  XLSX.utils.book_append_sheet(wb, wt, 'Tally Group Totals')
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  const branchTag = branchName ? `_${branchName.replace(/[\/:*?"<>|]/g, '')}` : ''
  const result = await fsgApi?.saveFileDialog({
    defaultPath: `MappedTB_Remarks${branchTag}_${activeTB?.period || 'export'}.xlsx`,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
  })
  if (!result?.filePath || !buf) return false
  await fsgApi?.writeFile(result.filePath, new Uint8Array(buf))
  return true
}
