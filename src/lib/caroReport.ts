import DOMPurify from 'dompurify';
import { CARO_ROWS, type CaroRow } from '@/data/caro2020Clauses';

// T-132: CARO report answers. VERA supplies the Order's text only; every answer and remark is the CA's.

export type CaroAnswer = 'yes' | 'no' | 'na';
export const CARO_ANSWERS: { value: CaroAnswer; label: string }[] = [
  { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'na', label: 'NA' },
];
export const caroAnswerLabel = (answer: CaroAnswer) => CARO_ANSWERS.find((a) => a.value === answer)?.label ?? '';

export interface CaroResponse {
  answer: CaroAnswer | null;
  /** The remark as rich text (HTML). */
  remark: string;
}
export const EMPTY_CARO_RESPONSE: CaroResponse = { answer: null, remark: '' };

/**
 * T-141: a row's working papers are Evidence Vault files linked to its saved answer (caro_clause_responses.id)
 * through the evidence-links service, kind 'caro-clause'. The old JSON list `wp_refs` is no longer read or written.
 */
export const CARO_EVIDENCE_KIND = 'caro-clause';
export const caroEvidencePlace = (responseId: string | null | undefined) =>
  responseId ? { kind: CARO_EVIDENCE_KIND, id: responseId } : null;
/** The Vault reference given to a file uploaded from a row, as before: "CARO 3(i)(a)(A)". */
export const caroWorkpaperRef = (rowId: string) => `CARO ${rowId}`;
/** clause_id → row id of saved caro_clause_responses rows; rows without both are skipped. */
export const caroResponseIds = (rows: readonly { id?: unknown; clause_id?: unknown }[] | null | undefined): Record<string, string> =>
  Object.fromEntries((rows || []).filter((r) => r && r.id && r.clause_id).map((r) => [String(r.clause_id), String(r.id)]));

export interface CaroDefault {
  usual: CaroAnswer | null;
  yes: string;
  no: string;
  na: string;
}
export const EMPTY_CARO_DEFAULT: CaroDefault = { usual: null, yes: '', no: '', na: '' };
export type CaroDefaults = Record<string, CaroDefault>;

export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const isHtml = (text: string) => /<(p|ul|ol|table|h[1-6]|div|br)\b/i.test(text);

/** Plain text (an Excel cell, or a remark saved by the earlier screen) as paragraphs. */
export const remarkHtml = (text: string) =>
  !text.trim() ? '' : isHtml(text) ? text
    : text.trim().split(/\r?\n\s*\r?\n/).map((p) => `<p>${escapeHtml(p.trim()).replace(/\r?\n/g, '<br>')}</p>`).join('');

export const cleanRemark = (html: string) =>
  // Outside a browser (unit tests) DOMPurify has no DOM; the app always runs in one.
  !DOMPurify.isSupported ? remarkHtml(html) : DOMPurify.sanitize(remarkHtml(html), { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'img'] });

/** The words of a remark; '' for an empty editor. */
export const remarkText = (html: string) =>
  html.replace(/<\/p>\s*<p/gi, '\n\n<p').replace(/<\/(p|li|tr|h[1-6])>|<br\s*\/?>/gi, '\n').replace(/<\/t[dh]>/gi, '\t').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .split('\n').map((l) => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

export const hasRemark = (html: string) => remarkText(html) !== '' || /<table/i.test(html);

export type CaroStatus = 'not_started' | 'in_progress' | 'completed';
export const caroStatus = (r: CaroResponse | undefined): CaroStatus =>
  !r || (!r.answer && !hasRemark(r.remark)) ? 'not_started' : r.answer && hasRemark(r.remark) ? 'completed' : 'in_progress';

/** Blank unless the CA has a default for this answer: the auditee's first, then the user's own. */
export const defaultRemark = (rowId: string, answer: CaroAnswer, client: CaroDefaults, user: CaroDefaults) =>
  client[rowId]?.[answer] || user[rowId]?.[answer] || '';

export const usualAnswer = (rowId: string, client: CaroDefaults, user: CaroDefaults): CaroAnswer | null =>
  client[rowId]?.usual || user[rowId]?.usual || null;

/**
 * The response after Yes / No / NA is clicked. The default remark is put in only when the remark is empty or is still
 * the untouched default of the earlier answer; a remark the user typed is never replaced.
 */
export function withAnswer(current: CaroResponse, rowId: string, answer: CaroAnswer, client: CaroDefaults, user: CaroDefaults): CaroResponse {
  const same = (a: string, b: string) => remarkText(remarkHtml(a)) === remarkText(remarkHtml(b));
  const untouched = !hasRemark(current.remark)
    || (current.answer !== null && same(current.remark, defaultRemark(rowId, current.answer, client, user)));
  return { ...current, answer, remark: untouched ? remarkHtml(defaultRemark(rowId, answer, client, user)) : current.remark };
}

export const applicableCaroRows = (status: string | null | undefined): CaroRow[] =>
  status === 'not_applicable' ? [] : status === 'cfs_only_xxi' ? CARO_ROWS.filter((r) => r.id === '3(xxi)') : CARO_ROWS;

/** A saved row of caro_clause_responses. */
export function caroResponseFromRow(row: { answers?: unknown; conclusion_text?: string | null; is_applicable?: unknown }): CaroResponse {
  let answers: Record<string, unknown> = {};
  try {
    answers = (typeof row.answers === 'string' ? JSON.parse(row.answers || '{}') : row.answers) as Record<string, unknown> || {};
  } catch { /* unreadable: no answer */ }
  const answer = ['yes', 'no', 'na'].includes(String(answers.answer)) ? (answers.answer as CaroAnswer) : null;
  // A leftover `wp_refs` from an earlier build is ignored (T-141: working papers are links now).
  return { answer, remark: row.conclusion_text || '' };
}

export const caroRowForSave = (r: CaroResponse) => ({
  is_applicable: r.answer === 'na' ? 0 : 1,
  conclusion_text: cleanRemark(r.remark),
  answers: JSON.stringify({ answer: r.answer }),
  status: caroStatus(r),
});

// Tables keep their lines and stay inside the page in the preview, Word and PDF.
const CELL = 'border:1px solid #444;padding:3pt 4pt;vertical-align:top;white-space:normal;overflow-wrap:break-word';
const printableTables = (html: string) => html
  .replace(/<table\b[\s\S]*?<\/table>/gi, (t) => t.replace(/<p\b[^>]*>/gi, '<p style="margin:0;text-align:left;font-size:9pt">'))
  .replace(/<colgroup>[\s\S]*?<\/colgroup>/gi, '')
  .replace(/<table\b[^>]*>/gi, '<table style="width:100%;border-collapse:collapse;table-layout:fixed;margin:4pt 0 8pt">')
  .replace(/<(t[hd])\b([^>]*)>/gi, (_, tag: string, rest: string) => `<${tag}${rest.replace(/\sstyle="[^"]*"/i, '')} style="${CELL}">`);

/** The Annexure: each answered row's remark, numbered, in the Order's sequence. */
export function caroAnnexureBody(rows: CaroRow[], responses: Record<string, CaroResponse>, withOrderText = false): string {
  const out: string[] = [];
  for (const row of rows) {
    const r = responses[row.id];
    if (caroStatus(r) === 'not_started') continue;
    const no = row.id.slice(1);
    if (withOrderText) out.push(`<p class="heading">${escapeHtml(no)}</p><p><em>${escapeHtml(row.text)}</em></p>`);
    const label = withOrderText ? '' : `<strong>${escapeHtml(no)}</strong>&nbsp;&nbsp;`;
    const body = hasRemark(r.remark) ? printableTables(cleanRemark(r.remark)) : '<p class="highlight">[Remark not entered]</p>';
    // The number runs into the first paragraph, as in a signed annexure; a remark that opens with a list or table gets its own line.
    out.push(!label ? body : /^\s*<p\b/i.test(body) ? body.replace(/^(\s*<p\b[^>]*>)/i, `$1${label}`) : `<p>${label}</p>${body}`);
  }
  return out.join('');
}
