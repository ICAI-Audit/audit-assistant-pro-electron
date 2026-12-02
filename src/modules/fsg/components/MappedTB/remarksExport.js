import * as XLSX from 'xlsx-js-style'
import { fsgApi } from '../../api.js'

/**
 * Mapped Trial Balance with remarks, as an Excel file (the Export menu of Mapped Trial Balance).
 *
 * This is the export of the former "Mapped TB (Remarks)" screen, unchanged: one row per ledger with the remarks of every
 * scope (TB, BS, P&L, Notes, Annexure). `rows` are the rows of remarks:consolidated.
 */
export const REMARKS_HEADER = ['Branch', 'Code', 'Ledger Name', 'ALIE', 'Mapping 1', 'Mapping 2', 'Mapping 3', 'Closing Bal. (Revised)', 'PY Closing Bal.', 'Adjustments (Debit)', 'Adjustments (Credit)', 'TB Remark', 'BS Remark', 'PL Remark', 'Notes Remark', 'Annexure Remark']

const num = (v) => (v != null ? Number(v) : null)

/** The rows of the sheet, header first. Every row belongs to the same Trial Balance, so Branch repeats on purpose: it tells branch files apart. */
export function remarksSheetRows(rows, branchName = '') {
  return [REMARKS_HEADER, ...rows.map(r => [
    branchName,
    r.ledger_code || '', r.ledger_name || '', r.alie || '',
    r.mapping1_resultant || '', r.mapping2_resultant || '', r.mapping3_resultant || '',
    num(r.closing_balance),
    num(r.py_closing_balance),
    num(r.adj_debit),
    num(r.adj_credit),
    r.tb_remark || '', r.bs_remark || '', r.pl_remark || '', r.notes_remark || '', r.annexure_remark || '',
  ])]
}

/** Builds the workbook and asks where to save it. Returns true when a file was written. */
export async function exportMappedRemarksExcel(rows, activeTB) {
  if (!rows?.length) return false
  const branchName = activeTB?.branch_name || ''
  const ws = XLSX.utils.aoa_to_sheet(remarksSheetRows(rows, branchName))
  ws['!cols'] = [{ wch: 16 }, { wch: 12 }, { wch: 32 }, { wch: 20 }, { wch: 22 }, { wch: 24 }, { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 28 }]
  for (let c = 0; c < REMARKS_HEADER.length; c++) {
    const addr = XLSX.utils.encode_cell({ c, r: 0 })
    if (ws[addr]) ws[addr].s = { font: { bold: true }, border: { bottom: { style: 'thin', color: { rgb: '000000' } } } }
  }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Mapped TB Remarks')
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  const branchTag = branchName ? `_${branchName.replace(/[\\/:*?"<>|]/g, '')}` : ''
  const result = await fsgApi?.saveFileDialog({
    defaultPath: `MappedTB_Remarks${branchTag}_${activeTB?.period || 'export'}.xlsx`,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
  })
  if (!result?.filePath || !buf) return false
  await fsgApi?.writeFile(result.filePath, new Uint8Array(buf))
  return true
}
