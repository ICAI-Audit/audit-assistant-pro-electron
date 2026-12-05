/**
 * T-140 step 3: one wording for Audit Execution. Counts are written out ("1 box", "2 boxes"), never "box(es)".
 * On-screen text only; code identifiers and stored values keep their names.
 */

/** "1 box", "2 boxes", "0 boxes". */
export function countOf(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export const boxCount = (count: number) => countOf(count, 'box', 'boxes');
export const lineItemCount = (count: number) => countOf(count, 'line item');
export const fileCount = (count: number) => countOf(count, 'file');
export const rowCount = (count: number) => countOf(count, 'row');

/** The line-item row's progress: "3 of 5 boxes done", "0 of 1 box done". */
export function boxesDoneText(complete: number, total: number): string {
  return `${complete} of ${total} ${total === 1 ? 'box' : 'boxes'} done`;
}

/**
 * The execution's progress as one sentence: "38 of 120 boxes done · 82 remaining · 32%" (fix round 1). Line items marked
 * not applicable are already left out of the totals.
 */
export function progressSentence(complete: number, total: number, percentage: number): string {
  const remaining = Math.max(total - complete, 0);
  return `${complete} of ${boxCount(total)} done · ${remaining} remaining · ${percentage}%`;
}

const isAcronym = (word: string) => /^[A-Z0-9&]{2,}$/.test(word) && /[A-Z]/.test(word);

/**
 * An engagement area in sentence case: "Statutory Audit" -> "Statutory audit", "tax" -> "Tax",
 * "internal_audit" -> "Internal audit". Acronyms in a mixed-case name stay ("GST Audit" -> "GST audit"); a name
 * written wholly in capitals is lowercased first ("TAX AUDIT" -> "Tax audit").
 */
export function sentenceCaseArea(value: string | null | undefined): string {
  const text = String(value ?? '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const letters = text.replace(/[^A-Za-z]/g, '');
  const allCaps = letters.length > 0 && letters === letters.toUpperCase() && text.includes(' ');
  const words = text.split(' ').map((word) => (!allCaps && isAcronym(word) ? word : word.toLowerCase()));
  const first = words[0];
  words[0] = first.charAt(0).toUpperCase() + first.slice(1);
  return words.join(' ');
}

/** "FY 2026-27" for a year shown as "2026-27" or already as "FY 2026-27". */
export function yearLabel(value: string | null | undefined): string {
  const text = String(value ?? '').trim();
  if (!text || text === 'N/A') return '';
  return /^fy\b/i.test(text) ? text : `FY ${text}`;
}

/** The one muted line under the header: "IOC · FY 2026-27 · Statutory audit" (blank parts left out). */
export function contextLine(parts: readonly (string | null | undefined)[]): string {
  return parts.map((part) => String(part ?? '').trim()).filter(Boolean).join(' · ');
}
