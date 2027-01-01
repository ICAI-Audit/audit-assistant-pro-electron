import ExcelJS from 'exceljs';
import { CARO_ROWS } from '@/data/caro2020Clauses';
import { EMPTY_CARO_DEFAULT, remarkText, remarkHtml, type CaroAnswer, type CaroDefaults } from '@/lib/caroReport';

// T-132: the Excel file in which a CA writes their own default answers. Answer cells are blank unless the CA has saved some.

export const CARO_SHEET = 'CARO answers';
const HEADERS = ['Clause', 'Text of the Order', 'My usual answer', 'Remark if Yes', 'Remark if No', 'Remark if NA'];
const BLUE = 'FF1E40AF';
const line = { style: 'thin' as const, color: { argb: 'FFCBD5E1' } };
const border = { top: line, left: line, bottom: line, right: line };

export async function buildCaroDefaultsWorkbook(saved: CaroDefaults = {}): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ICAI VERA';
  const guide = wb.addWorksheet('How to Fill');
  guide.columns = [{ width: 110 }];
  [
    'CARO: my default answers',
    '1. Open the sheet "CARO answers". Fill only the yellow cells.',
    '2. My usual answer: choose Yes, No or NA from the list. Leave it blank if it changes from client to client.',
    '3. Remark if Yes / No / NA: write the words you normally use. In VERA, clicking that answer fills them in an empty remark.',
    '4. Press Alt+Enter inside a cell for a new line. A blank line starts a new paragraph.',
    '5. Do not change the Clause column: VERA uses it to match the rows.',
    '6. Save the file. In VERA open Audit Report > CARO > Questionnaire > My defaults, choose "For me" or "For this auditee", and upload it.',
    'Blank cells do not remove anything already saved. VERA does not supply any answer; every answer is yours.',
  ].forEach((text, i) => {
    const cell = guide.getCell(i + 1, 1);
    cell.value = text;
    cell.alignment = { wrapText: true, vertical: 'top' };
    cell.font = i === 0 ? { bold: true, size: 16, color: { argb: BLUE } } : { size: 11 };
  });
  const ws = wb.addWorksheet(CARO_SHEET, { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  ws.columns = [{ width: 16 }, { width: 70 }, { width: 16 }, { width: 55 }, { width: 55 }, { width: 55 }];
  HEADERS.forEach((h, i) => {
    const cell = ws.getCell(1, i + 1);
    cell.value = h;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
    cell.border = border;
  });
  CARO_ROWS.forEach((row, i) => {
    const d = saved[row.id] ?? EMPTY_CARO_DEFAULT;
    const n = i + 2;
    const plain = (html: string) => remarkText(remarkHtml(html));
    [row.id, row.text, d.usual === 'na' ? 'NA' : d.usual === 'yes' ? 'Yes' : d.usual === 'no' ? 'No' : '', plain(d.yes), plain(d.no), plain(d.na)].forEach((value, c) => {
      const cell = ws.getCell(n, c + 1);
      cell.value = value || null;
      cell.alignment = { wrapText: true, vertical: 'top' };
      cell.border = border;
      cell.numFmt = '@';
      if (c >= 2) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF9DB' } };
    });
    ws.getCell(n, 3).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"Yes,No,NA"'], showErrorMessage: true, errorTitle: 'My usual answer', error: 'Choose Yes, No or NA.',
    };
  });
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

const cellText = (value: ExcelJS.CellValue): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((t) => t.text).join('');
    if ('text' in value) return String(value.text ?? '');
    if ('result' in value) return String(value.result ?? '');
    return '';
  }
  return String(value);
};

export interface ParsedCaroDefaults { defaults: CaroDefaults; errors: string[] }

/** Rows with at least one filled answer cell. Nothing is saved here. */
export async function parseCaroDefaultsWorkbook(file: ArrayBuffer): Promise<ParsedCaroDefaults> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(file);
  const ws = wb.getWorksheet(CARO_SHEET);
  if (!ws) return { defaults: {}, errors: [`The sheet "${CARO_SHEET}" was not found. Use the template downloaded from VERA.`] };
  const column = new Map<string, number>();
  ws.getRow(1).eachCell((cell, n) => column.set(cellText(cell.value).trim().toLowerCase(), n));
  const missing = HEADERS.filter((h) => h !== 'Text of the Order' && !column.has(h.toLowerCase()));
  if (missing.length) return { defaults: {}, errors: [`These columns are missing: ${missing.join(', ')}.`] };
  const known = new Map(CARO_ROWS.map((r) => [r.id.toLowerCase(), r.id]));
  const defaults: CaroDefaults = {};
  const errors: string[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const get = (h: string) => cellText(row.getCell(column.get(h.toLowerCase()) as number).value).trim();
    const [key, usual, yes, no, na] = ['Clause', 'My usual answer', 'Remark if Yes', 'Remark if No', 'Remark if NA'].map(get);
    if (!usual && !yes && !no && !na) return;
    const id = known.get(key.replace(/\s+/g, '').toLowerCase());
    if (!id) { errors.push(`Row ${n}: the clause "${key}" is not known.`); return; }
    if (defaults[id]) { errors.push(`Row ${n}: the clause ${id} is repeated.`); return; }
    const u = usual.toLowerCase().replace(/[^a-z]/g, '');
    if (usual && !['yes', 'no', 'na'].includes(u)) { errors.push(`Row ${n}: "${usual}" is not Yes, No or NA.`); return; }
    defaults[id] = { usual: usual ? (u as CaroAnswer) : null, yes, no, na };
  });
  if (!errors.length && !Object.keys(defaults).length) errors.push('No answers were found in the yellow cells.');
  return { defaults, errors };
}
