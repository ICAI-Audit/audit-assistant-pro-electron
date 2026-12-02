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
