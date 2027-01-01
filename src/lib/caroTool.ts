import type { AuditReportSetup } from '@/hooks/useAuditReportSetup';
import type { CaroRow } from '@/data/caro2020Clauses';
import { escapeHtml, type CaroResponse } from '@/lib/caroReport';

/** The CARO Reporting Tool's engagement details that VERA already holds. A blank one stays editable in the tool. */
export interface CaroToolDetails {
  company: string;
  /** Year end as yyyy-mm-dd. */
  fyEnd: string;
  type: 'Standalone' | 'Consolidated';
  firm: string;
  frn: string;
  partner: string;
  mno: string;
  udin: string;
  place: string;
  date: string;
}

/** "2025-26" or "2025-2026" → "2026-03-31"; '' when the year cannot be read. */
export function financialYearEnd(financialYear: string | null | undefined): string {
  const m = /^\s*(?:FY\s*)?(\d{4})\s*[-–/]\s*(\d{4}|\d{2})\s*$/i.exec(financialYear || '');
  if (!m) return '';
  const end = Number(m[1]) + 1;
  return String(end).endsWith(m[2]) ? `${end}-03-31` : '';
}

const isoDay = (value: string | null | undefined) => /^\d{4}-\d{2}-\d{2}/.exec(value || '')?.[0] ?? '';

/** A consolidated report covers clause 3(xxi) only; a standalone one covers every other clause. */
export const isConsolidatedCaro = (setup: { is_standalone?: boolean | null } | null | undefined) => setup?.is_standalone === false;

export function caroToolDetails({ clientName, financialYear, setup, firm, partner }: {
  clientName: string | null | undefined;
  financialYear: string | null | undefined;
  setup: Pick<AuditReportSetup, 'is_standalone' | 'udin' | 'report_city' | 'report_date'> | null;
  firm: { firm_name?: string | null; firm_registration_no?: string | null } | null;
  partner: { name?: string | null; membership_number?: string | null } | null;
}): CaroToolDetails {
  return {
    company: clientName?.trim() || '',
    fyEnd: financialYearEnd(financialYear),
    type: isConsolidatedCaro(setup) ? 'Consolidated' : 'Standalone',
    firm: firm?.firm_name?.trim() || '',
    frn: firm?.firm_registration_no?.trim() || '',
    partner: partner?.name?.trim() || '',
    mno: partner?.membership_number?.trim() || '',
    udin: setup?.udin?.trim() || '',
    place: setup?.report_city?.trim() || '',
    date: isoDay(setup?.report_date),
  };
}

/** The saved workspace. Throws when it is there but unreadable, so it is never replaced by a blank one. */
export function parseCaroToolState(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('The saved CARO workspace cannot be read.');
  return Object.keys(parsed).length ? (parsed as Record<string, unknown>) : null;
}

export type CaroToolAnswer = 'C' | 'NC' | 'PC' | 'NA';
export const CARO_TOOL_ANSWERS: Record<CaroToolAnswer, string> = { C: 'Complied', NC: 'Not complied', PC: 'Partly complied', NA: 'Not applicable' };

/** One clause as public/caro/caro-bridge.js saves it: the finished text, as the tool's own preview shows it. */
export interface CaroToolRow {
  id: string;
  answer: CaroToolAnswer | null;
  text: string;
  /** A blank in the wording is still to be filled. */
  blank: boolean;
  columns: string[];
  cells: string[][];
}
export interface CaroToolReport { paragraph: string; intro: string; rows: CaroToolRow[] }

const record = (value: unknown) => (value && typeof value === 'object' ? value as Record<string, unknown> : {});
const words = (value: unknown) => (value === null || value === undefined ? '' : String(value));
const list = (value: unknown) => (Array.isArray(value) ? value : []);

export const caroToolHasAnswers = (state: Record<string, unknown> | null) =>
  Object.values(record(state?.ans)).some((a) => Boolean(record(a).o));

/** The finished text saved with the answers; null when there is none. */
export function caroToolReport(state: Record<string, unknown> | null): CaroToolReport | null {
  const saved = record(state?.report);
  if (!Array.isArray(saved.rows)) return null;
  return {
    paragraph: words(record(state?.meta).para).trim(),
    intro: words(saved.intro).trim(),
    rows: saved.rows.map(record).map((r) => ({
      id: words(r.id),
      answer: words(r.o) in CARO_TOOL_ANSWERS ? (r.o as CaroToolAnswer) : null,
      text: words(r.text),
      blank: Boolean(r.blank),
      columns: list(r.cols).map(words),
      cells: list(r.rows).map((cells) => list(cells).map(words)),
    })),
  };
}

export const caroToolRowsFor = (report: CaroToolReport, consolidated: boolean) =>
  report.rows.filter((r) => (r.id === '3(xxi)') === consolidated);
export const caroToolRowDone = (r: CaroToolRow) => r.answer !== null && !r.blank;

/** The tool's clauses in the form VERA's annexure is built from. An unanswered clause is marked, never left out. */
export function caroToolAnnexure(rows: CaroToolRow[]): { rows: CaroRow[]; responses: Record<string, CaroResponse> } {
  const paragraph = (text: string) => `<p${/_{4,}/.test(text) ? ' class="highlight"' : ''}>${escapeHtml(text)}</p>`;
  const line = (tag: 'th' | 'td', cells: string[]) => `<tr>${cells.map((v) => `<${tag}>${escapeHtml(v)}</${tag}>`).join('')}</tr>`;
  const remark = (r: CaroToolRow) => {
    if (!r.answer) return `<p class="highlight">[${escapeHtml(r.id)} not yet answered]</p>`;
    const text = r.text.split(/\n+/).map((t) => t.trim()).filter(Boolean).map(paragraph).join('')
      || `<p class="highlight">[${escapeHtml(r.id)} has no wording]</p>`;
    if (!r.cells.length) return text;
    return `${text}<table>${line('th', r.columns)}${r.cells.map((cells) => line('td', r.columns.map((_, i) => cells[i] ?? ''))).join('')}</table>`;
  };
  return {
    rows: rows.map((r) => ({ id: r.id, clause: r.id.replace(/^3(\([ivx]+\)).*$/, '$1'), text: '' })),
    responses: Object.fromEntries(rows.map((r) => [r.id, {
      answer: r.answer === null ? null : r.answer === 'C' ? 'yes' : r.answer === 'NA' ? 'na' : 'no',
      remark: remark(r),
    } satisfies CaroResponse])),
  };
}

/** Readable rows for the audit file. */
export function caroToolSheetRows(state: Record<string, unknown> | null) {
  const report = caroToolReport(state);
  const answers = record(state?.ans);
  return report ? caroToolRowsFor(report, record(state?.meta).type === 'Consolidated').map((r) => ({
    clause: r.id,
    answer: r.answer ? CARO_TOOL_ANSWERS[r.answer] : 'Not answered',
    wording: r.text,
    table: r.cells.length ? [r.columns, ...r.cells].map((cells) => cells.join(' | ')).join('\n') : '',
    working_note: words(record(answers[r.id]).notes),
  })) : null;
}

export type CaroSource = 'tool' | 'questionnaire';
/**
 * Which CARO answers the audit report uses. The Reporting Tool, unless only the Questionnaire has been worked on:
 * assignments answered there before the tool was added keep their report.
 */
export const caroSource = (toolAnswered: boolean, questionnaireStarted: boolean): CaroSource =>
  !toolAnswered && questionnaireStarted ? 'questionnaire' : 'tool';
