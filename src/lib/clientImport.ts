// The identity-number rules of the Excel client import (T-116). A row needs a valid PAN; a CIN or LLPIN that does
// not fit its format is reported and imported as written.
import {
  CIN_PATTERN, IDENTITY_MESSAGES, LLPIN_PATTERN, normaliseCin, normaliseLlpin, validateClientIdentity,
} from '@/shared/clientIdentity';

export interface ImportRow {
  row?: number;
  name: string;
  pan: string | null;
  cin: string | null;
  llpin?: string | null;
}

export interface ImportNote {
  /** Position in the rows given. */
  index: number;
  row: number;
  name: string;
  reason: string;
  /** The doubtful number looks like an LLPIN, so it can be corrected in the preview. */
  llpin?: boolean;
}

export interface ImportReview<T> {
  /** Rows to import, with the PAN and the CIN / LLPIN in their saved form. */
  accepted: T[];
  rejected: ImportNote[];
  notes: ImportNote[];
}

export function reviewImportRows<T extends ImportRow>(rows: readonly T[]): ImportReview<T> {
  const review: ImportReview<T> = { accepted: [], rejected: [], notes: [] };
  rows.forEach((client, index) => {
    const at = { index, row: client.row ?? index + 2, name: client.name };
    const { values, errors } = validateClientIdentity({ pan: client.pan });
    if (errors.pan) {
      review.rejected.push({ ...at, reason: errors.pan });
      return;
    }
    // The clients table keeps one registration number: the CIN column (or "CIN / LLPIN"), else the LLPIN column.
    const fromLlpin = !client.cin && Boolean(client.llpin);
    const written = client.cin || client.llpin || '';
    const asLlpin = normaliseLlpin(written);
    const number = LLPIN_PATTERN.test(asLlpin) ? asLlpin : normaliseCin(written);
    if (number && !CIN_PATTERN.test(number) && !LLPIN_PATTERN.test(number)) {
      const llpin = fromLlpin || /^[A-Z]{3}-?[0-9]/.test(number);
      review.notes.push({ ...at, llpin, reason: llpin ? IDENTITY_MESSAGES.llpinInvalid : IDENTITY_MESSAGES.cinInvalid });
    }
    review.accepted.push({ ...client, pan: values.pan, cin: number || null });
  });
  return review;
}

// ---------------------------------------------------------------------------------------------------------------
// T-146: constitution and duplicate checks for the Excel import.

/** The constitution values the clients table accepts (src/data/constitutionTypes.ts). */
const CONSTITUTION_WORDS: Array<[RegExp, string]> = [
  [/\bllp\b|limited liability partnership/, 'llp'],
  [/private limited|\bpvt\b/, 'private_limited_company'],
  [/unlisted public/, 'unlisted_public_company'],
  [/co ?operative/, 'cooperative'],
  [/society/, 'society'],
  [/partnership|\bfirm\b/, 'partnership'],
  [/proprietor|individual/, 'proprietorship'],
  [/\bhuf\b|hindu undivided/, 'huf'],
  [/trust/, 'trust'],
  [/\baop\b|association of persons/, 'aop'],
  [/company|limited|\bltd\b/, 'company'],
];

/** The PAN's 4th letter, when the sheet gives no constitution. F is read as an LLP only when an LLPIN is given. */
const PAN_HOLDER: Record<string, string> = { C: 'company', F: 'partnership', P: 'proprietorship', H: 'huf', T: 'trust', A: 'aop' };

export interface ImportConstitution {
  value: string;
  /** How it was found: from the sheet, worked out from the PAN or LLPIN, or a guess the user should check. */
  source: 'sheet' | 'worked out' | 'guess';
}

export function constitutionForImport(row: { constitution?: string | null; pan?: string | null; cin?: string | null; llpin?: string | null }): ImportConstitution {
  const written = String(row.constitution ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (written) {
    for (const [pattern, value] of CONSTITUTION_WORDS) if (pattern.test(written)) return { value, source: 'sheet' };
  }
  const number = normaliseLlpin(row.llpin || row.cin || '');
  if (LLPIN_PATTERN.test(number)) return { value: 'llp', source: 'worked out' };
  if (CIN_PATTERN.test(normaliseCin(row.cin || ''))) return { value: 'company', source: 'worked out' };
  const letter = String(row.pan ?? '').trim().toUpperCase()[3] || '';
  if (PAN_HOLDER[letter]) return { value: PAN_HOLDER[letter], source: 'worked out' };
  return { value: 'company', source: 'guess' };
}

export interface ExistingClient {
  id: string;
  name: string;
  pan?: string | null;
  cin?: string | null;
  status?: string | null;
}

export interface ImportDuplicate {
  /** Position in the rows given. */
  index: number;
  row: number;
  name: string;
  reason: string;
}

const looseName = (name: string) => (name || '').toLowerCase().replace(/\bprivate\b/g, 'pvt').replace(/\blimited\b/g, 'ltd').replace(/[^a-z0-9]/g, '');
const looseId = (value: string | null | undefined) => (value || '').toUpperCase().replace(/\s/g, '');

/**
 * Rows that are already clients (same name, PAN or CIN / LLPIN, inactive clients included), or that repeat an earlier
 * row of the same sheet. These rows are skipped by the import.
 */
export function findImportDuplicates<T extends ImportRow>(rows: readonly T[], existing: readonly ExistingClient[]): ImportDuplicate[] {
  const out: ImportDuplicate[] = [];
  const seen: Array<{ name: string; pan: string; cin: string; row: number }> = [];
  rows.forEach((client, index) => {
    const at = { index, row: client.row ?? index + 2, name: client.name };
    const name = looseName(client.name);
    const pan = looseId(client.pan);
    const cin = looseId(client.cin || client.llpin);
    const match = existing.find((c) => (name && looseName(c.name) === name) || (pan && looseId(c.pan) === pan) || (cin && looseId(c.cin) === cin));
    if (match) {
      const why = name && looseName(match.name) === name ? 'same name' : pan && looseId(match.pan) === pan ? `same PAN ${pan}` : `same CIN / LLPIN ${cin}`;
      const inactive = match.status && match.status !== 'active' ? ' (an inactive client)' : '';
      out.push({ ...at, reason: `already a client: ${match.name}${inactive}, ${why}` });
      return;
    }
    const earlier = seen.find((s) => (name && s.name === name) || (pan && s.pan === pan) || (cin && s.cin === cin));
    if (earlier) {
      out.push({ ...at, reason: `repeats row ${earlier.row} of this sheet` });
      return;
    }
    seen.push({ name, pan, cin, row: at.row });
  });
  return out;
}
