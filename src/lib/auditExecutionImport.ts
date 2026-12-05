// Audit Execution: Excel import and export text decisions (T-140, audit finding 11). Pure, so they are tested
// without a window.

import { boxCount, countOf, rowCount } from './auditExecutionWording';

/** Only the Excel workbook format ExcelJS reads; the old .xls format fails to load. */
export function isXlsxFileName(name: string): boolean {
  return /\.xlsx$/i.test(name.trim());
}

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * A number as a person would type it. Whole numbers are kept exactly; other numbers lose the floating-point noise
 * of a formula result (0.1 + 0.2 gives "0.3"), at most 10 significant digits.
 */
export function numberText(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(10)));
}

/**
 * The text of an ExcelJS cell value. Rich text, hyperlink and formula cells are objects in ExcelJS; they give their
 * text (or the formula's result), never "[object Object]". ExcelJS keeps no displayed (formatted) text for a
 * formula, so a numeric result is rounded by numberText.
 */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return numberText(value);
  if (typeof value === 'boolean') return String(value);
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? ''
      : `${pad(value.getUTCDate())}/${pad(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`;
  }
  if (typeof value === 'object') {
    const cell = value as Record<string, unknown>;
    if (Array.isArray(cell.richText)) {
      return cell.richText.map((run) => cellText((run as { text?: unknown })?.text)).join('');
    }
    if ('text' in cell) return cellText(cell.text);
    if ('result' in cell) return cellText(cell.result);
    if ('formula' in cell || 'sharedFormula' in cell) return '';
    if ('error' in cell) return cellText(cell.error);
  }
  return '';
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Imported plain text as the box editor's HTML: escaped, one <div> per line, so text that looks like a tag
 * ("<b> x </b>") is shown as typed and never run as HTML.
 */
export function plainTextToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => `<div>${line ? escapeHtml(line) : '<br>'}</div>`)
    .join('');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const BLOCK = '(?:div|p|li|ul|ol|h[1-6]|blockquote|pre|table|tr)';

/**
 * The readable text of a box's saved HTML (or plain text): one line per editor line, entities decoded. Used by the
 * exports, the search and the import's comparison, so exported text imports back unchanged. Nested opening tags
 * (a pasted list: <ul><li>) start one line, not two, and a leading tag such as <meta> or <span> before the first
 * block does not make a blank first line.
 */
export function htmlToPlainText(html: string): string {
  const startsWithBlock = new RegExp(`^\\s*(?:<(?!/?${BLOCK}\\b)[^>]*>\\s*)*<${BLOCK}\\b`, 'i').test(html);
  const text = html
    // The <br> the editor puts in an empty line is a placeholder, not a second line break.
    .replace(new RegExp(`<br\\s*/?>\\s*(?=</${BLOCK}>)`, 'gi'), '')
    .replace(new RegExp(`<${BLOCK}\\b[^>]*>(?:\\s*<${BLOCK}\\b[^>]*>)*`, 'gi'), '\n')
    .replace(new RegExp(`</${BLOCK}>(?=[^<\\n])`, 'gi'), '\n')
    .replace(new RegExp(`</${BLOCK}>`, 'gi'), '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
      if (entity[0] === '#') {
        const code = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return ENTITIES[entity.toLowerCase()] ?? match;
    });
  return startsWithBlock && text.startsWith('\n') ? text.slice(1) : text;
}

/** The text of a box as exported: lines kept, entities decoded, no trailing blank lines. */
export function exportText(html: string): string {
  return htmlToPlainText(html).replace(/[ \t]+$/gm, '').replace(/\s+$/, '');
}

/** True when the editor's HTML holds nothing a person would see (only tags such as <br>, or spaces). */
export function isBlankHtml(html: string | null | undefined): boolean {
  if (!html) return true;
  if (/<img\b/i.test(html)) return false;
  return htmlToPlainText(html).trim() === '';
}

const comparable = (text: string) => text.replace(/\s+/g, ' ').trim();

export function sameText(savedHtml: string, importedText: string): boolean {
  return comparable(htmlToPlainText(savedHtml)) === comparable(importedText);
}

/**
 * Whether a box's saved content counts as text an import would replace. An image counts; a blank editor line does
 * not; nor does the legacy value "0", which the box shows as empty.
 */
export function holdsContent(savedContent: string | null | undefined): boolean {
  const saved = savedContent ?? '';
  if (saved.trim() === '0') return false;
  return !isBlankHtml(saved);
}

/**
 * What an import does to one existing box:
 * - 'skip-blank': the cell is blank; existing text is never overwritten by nothing.
 * - 'same': the box already holds this text and has no draft; nothing to write.
 * - 'write': the box is empty (and has no draft); written without asking.
 * - 'replace': the box holds other content, or unsaved typed text; written only after the user agrees.
 */
export type ImportWrite = 'skip-blank' | 'same' | 'write' | 'replace';

export function classifyImportWrite(args: { savedContent: string | null | undefined; importedText: string; hasDraft: boolean }): ImportWrite {
  if (!args.importedText.trim()) return 'skip-blank';
  if (args.hasDraft) return 'replace';
  const saved = args.savedContent ?? '';
  if (!holdsContent(saved)) return 'write';
  if (!/<img\b/i.test(saved) && sameText(saved, args.importedText)) return 'same';
  return 'replace';
}

export function replaceQuestion(count: number): string {
  return `This will replace the text in ${boxCount(count)}. Continue?`;
}

/**
 * Which line item an import row writes into, by name (legacy names read as template names, case ignored): one
 * line item, a new one, or none because two or more line items have that name (the row is skipped).
 */
export type ImportTarget = { kind: 'existing'; sectionId: string } | { kind: 'new' } | { kind: 'ambiguous'; count: number };

export function importTargetFor(
  rowName: string,
  sections: readonly { id: string; name: string }[],
  normalizeName: (name: string) => string
): ImportTarget {
  const wanted = normalizeName(rowName).trim().toLowerCase();
  const matches = sections.filter((section) => normalizeName(section.name).trim().toLowerCase() === wanted);
  if (matches.length === 0) return { kind: 'new' };
  if (matches.length === 1) return { kind: 'existing', sectionId: matches[0].id };
  return { kind: 'ambiguous', count: matches.length };
}

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** What the import says about rows it skipped because their name matches more than one line item. */
export function ambiguousRowsMessage(skipped: readonly { name: string; rows: number; count: number }[]): string {
  return skipped
    .map(({ name, rows, count }) => {
      const many = NUMBER_WORDS[count] ?? String(count);
      return `${rowCount(rows)} skipped: ${many} line items are named ${name}. Rename one, then import again.`;
    })
    .join(' ');
}

/** Distinct, increasing `order` values for `count` new line items, after the existing ones. */
export function assignNewOrders(existingOrders: readonly number[], count: number): number[] {
  const finite = existingOrders.filter((order) => Number.isFinite(order));
  const start = finite.length > 0 ? Math.max(...finite) + 1 : 0;
  return Array.from({ length: count }, (_, index) => start + index);
}

/** The message after an import. A failure is never reported as success. */
export function importResultMessage(result: {
  written: number;
  failed: number;
  sectionsFailed?: number;
  /** New boxes created from extra columns. */
  boxesAdded?: number;
  /** New line items created from rows not on the screen. */
  sectionsAdded?: number;
}): { ok: boolean; text: string } {
  const failedSections = result.sectionsFailed ?? 0;
  const added: string[] = [];
  if ((result.sectionsAdded ?? 0) > 0) added.push(`${countOf(result.sectionsAdded ?? 0, 'new line item')} added.`);
  if ((result.boxesAdded ?? 0) > 0) added.push(`${countOf(result.boxesAdded ?? 0, 'new box', 'new boxes')} added.`);
  const addedText = added.length > 0 ? ` ${added.join(' ')}` : '';
  if (result.failed === 0 && failedSections === 0) {
    if (result.written === 0) {
      return { ok: true, text: added.length > 0 ? `Import finished.${addedText}` : 'Import finished. No box needed changing.' };
    }
    return { ok: true, text: `Import finished. Text written in ${boxCount(result.written)}.${addedText}` };
  }
  const parts = [
    result.failed > 0
      ? `Text written in ${boxCount(result.written)}; ${boxCount(result.failed)} could not be saved.`
      : `Text written in ${boxCount(result.written)}.`,
  ];
  if (failedSections > 0) parts.push(`${countOf(failedSections, 'new line item')} could not be added.`);
  return { ok: false, text: `Import incomplete. ${parts.join(' ')}${addedText}` };
}
