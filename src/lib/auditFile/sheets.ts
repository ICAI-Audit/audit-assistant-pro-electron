// Turns saved rows into spreadsheet sheets that keep their types: numbers stay numbers, dates stay dates,
// saved structures are opened out into labelled rows. Used by the Export Audit File button on Completion.
import ExcelJS from 'exceljs';

export type Row = Record<string, unknown>;

/** A value too long for one cell, written in full to its own file. */
export type SaveLong = (name: string, text: string) => string;

const CELL_LIMIT = 32000;
const AMOUNT_FORMAT = '[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;##,##0.00';
const AMOUNT_NAME = /amount|balance|debit|credit|turnover|capital|reserves|borrowings|materiality|revenue|assets|worth|profit/i;
const FLAG_NAME = /^(is_|has_)|^(locked|adjusted|setup_completed|cash_flow_required|ifc_applicable)$/;
const PERSON_NAME = /(_by|^user_id|^assigned_to|^owner_id|^partner_id|^manager_id|By)$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

const words = (key: string) => key
  .replace(/([a-z])([A-Z])/g, '$1 $2')
  .replace(/[_.]+/g, ' ')
  .trim()
  .replace(/^./, (first) => first.toUpperCase());

const asStructure = (value: unknown): unknown => {
  if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

/** Rows of [label, value]; nested objects and lists get one line for each value inside them. */
export function openOut(value: unknown, label: string): Array<[string, unknown]> {
  const parsed = asStructure(value);
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) return [[label, '']];
    return parsed.flatMap((item, index) => openOut(item, `${label} ${index + 1}`));
  }
  if (parsed && typeof parsed === 'object') {
    const entries = Object.entries(parsed);
    if (entries.length === 0) return [[label, '']];
    return entries.flatMap(([key, item]) => openOut(item, label ? `${label} › ${words(key)}` : words(key)));
  }
  return [[label, parsed]];
}

export function setCell(cell: ExcelJS.Cell, key: string, value: unknown, names: Record<string, string>, saveLong: SaveLong) {
  cell.alignment = { vertical: 'top', wrapText: true };
  const column = key.split(' › ').pop()!.replace(/ /g, '_');
  const raw = key.includes(' ') ? column.toLowerCase() : key;
  if (value === null || value === undefined) return;
  if (typeof value === 'boolean' || (FLAG_NAME.test(raw) && (value === 0 || value === 1))) {
    cell.value = value ? 'Yes' : 'No';
    return;
  }
  if (typeof value === 'number') {
    cell.value = value;
    if (AMOUNT_NAME.test(raw) && !/percent|score|count|version|order/i.test(raw)) cell.numFmt = AMOUNT_FORMAT;
    return;
  }
  const text = String(value);
  if (PERSON_NAME.test(raw) && names[text]) {
    cell.value = names[text];
    return;
  }
  if (DATE_ONLY.test(text)) {
    cell.value = new Date(`${text}T00:00:00Z`);
    cell.numFmt = 'dd-mm-yyyy';
    return;
  }
  if (DATE_TIME.test(text)) {
    const at = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
    if (!Number.isNaN(at.getTime())) {
      // Excel has no time zones: write the local clock time.
      cell.value = new Date(at.getTime() - at.getTimezoneOffset() * 60000);
      cell.numFmt = 'dd-mm-yyyy hh:mm';
      return;
    }
  }
  cell.value = text.length > CELL_LIMIT ? `Too long for a cell. Saved in full as ${saveLong(key, text)}` : text;
}

const sheetName = (book: ExcelJS.Workbook, title: string) => {
  const clean = title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
  let name = clean;
  for (let n = 2; book.worksheets.some((sheet) => sheet.name.toLowerCase() === name.toLowerCase()); n += 1) {
    name = `${clean.slice(0, 27)} (${n})`;
  }
  return name;
};

/**
 * One sheet for one kind of record. Plain rows become a table; a single record, or records holding saved
 * structures, become Field / Value blocks so that nothing is left as unreadable code in a cell.
 */
export function addSheet(book: ExcelJS.Workbook, title: string, rows: Row[], names: Record<string, string>, saveLong: SaveLong) {
  const sheet = book.addWorksheet(sheetName(book, title));
  if (rows.length === 0) {
    sheet.addRow(['Nothing recorded.']);
    sheet.getColumn(1).width = 40;
    return;
  }
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter((key) => key !== 'password_hash');
  const structured = rows.some((row) => keys.some((key) => typeof asStructure(row[key]) === 'object' && asStructure(row[key]) !== null));

  // One wide record reads better downwards; a checklist or a list stays a table even with one line.
  if ((rows.length === 1 && keys.length > 8) || structured) {
    sheet.columns = [{ width: 48 }, { width: 90 }];
    rows.forEach((row, index) => {
      sheet.addRow([`Record ${index + 1} of ${rows.length}`]).font = { bold: true };
      keys.flatMap((key) => {
        const parsed = asStructure(row[key]);
        return parsed && typeof parsed === 'object' ? openOut(parsed, words(key)) : [[key, row[key]] as [string, unknown]];
      }).forEach(([key, value]) => {
        const added = sheet.addRow([words(key)]);
        setCell(added.getCell(2), key, value, names, saveLong);
        added.getCell(1).alignment = { vertical: 'top', wrapText: true };
      });
      sheet.addRow([]);
    });
    return;
  }

  sheet.addRow(keys.map(words)).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  rows.forEach((row) => {
    const added = sheet.addRow([]);
    keys.forEach((key, index) => setCell(added.getCell(index + 1), key, row[key], names, saveLong));
  });
  keys.forEach((key, index) => {
    const longest = Math.max(words(key).length, ...rows.map((row) => String(row[key] ?? '').length));
    sheet.getColumn(index + 1).width = Math.min(60, Math.max(12, longest + 2));
  });
}
