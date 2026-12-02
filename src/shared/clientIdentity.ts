// Client identity numbers (T-116): PAN, CIN and LLPIN. One place for the formats, the rule by entity type, the
// messages and the input formatting, used by the client forms, the "Complete client details" pop-up, the Excel
// import and the database client (src/integrations/sqlite/client.ts).
//
// Storage: the clients table has one column, `cin`, labelled "CIN / LLPIN" since before this change. A company's
// CIN and an LLP's LLPIN are both kept there; the entity type says which it is.

/** Owner switches. All off by default. */
export const REQUIRE_CIN_FOR_COMPANIES: boolean = false;
export const REQUIRE_LLPIN_FOR_LLPS: boolean = false;
export const BLOCK_UNTIL_PAN_ENTERED: boolean = false;

export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const CIN_PATTERN = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;
export const LLPIN_PATTERN = /^[A-Z]{3}-[0-9]{4}$/;
export const PAN_LENGTH = 10;
export const CIN_LENGTH = 21;

export const IDENTITY_MESSAGES = {
  panRequired: 'PAN is required to create a client.',
  panInvalid: 'Enter a valid PAN (for example ABCDE1234F).',
  cinInvalid: 'Enter a valid 21-character CIN.',
  llpinInvalid: 'Enter a valid LLPIN (for example AAA-1234).',
  cinRequired: 'CIN is required for companies.',
  llpinRequired: 'LLPIN is required for LLPs.',
} as const;

export type EntityKind = 'company' | 'llp' | 'other' | 'unknown';

/** The kind of a client's constitution value (src/data/constitutionTypes.ts, or free text saved earlier). */
export function entityKind(entityType: string | null | undefined): EntityKind {
  const key = String(entityType ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!key) return 'unknown';
  if (/\bllp\b|limited liability partnership/.test(key)) return 'llp';
  if (/co ?operative|society/.test(key)) return 'other';
  if (/\bcompany\b|\bopc\b|one person|section 8|private limited|public limited|\bpvt\b/.test(key)) return 'company';
  if (/partnership|proprietor|trust|\baop\b|association of persons|\bhuf\b|hindu undivided|individual|\bboi\b|body of individuals|local authority|government|juridical/.test(key)) return 'other';
  return 'unknown';
}

/** The fourth character a PAN normally carries for an entity type. Used for a warning only. */
function expectedPanHolder(entityType: string | null | undefined): { letters: string; name: string } | null {
  const key = String(entityType ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const kind = entityKind(entityType);
  if (kind === 'company') return { letters: 'C', name: 'a company' };
  if (kind === 'llp') return { letters: 'F', name: 'an LLP' };
  if (/proprietor|individual/.test(key)) return { letters: 'P', name: 'an individual or proprietorship' };
  if (/\bhuf\b|hindu undivided/.test(key)) return { letters: 'H', name: 'a Hindu Undivided Family' };
  if (/co ?operative/.test(key)) return { letters: 'AJ', name: 'a co-operative society' };
  if (/society/.test(key)) return { letters: 'AJT', name: 'a society' };
  if (/partnership/.test(key)) return { letters: 'F', name: 'a partnership firm' };
  if (/trust/.test(key)) return { letters: 'T', name: 'a trust' };
  if (/\baop\b|association of persons/.test(key)) return { letters: 'AB', name: 'an association of persons' };
  if (/\bboi\b|body of individuals/.test(key)) return { letters: 'B', name: 'a body of individuals' };
  if (/local authority/.test(key)) return { letters: 'L', name: 'a local authority' };
  if (/government/.test(key)) return { letters: 'G', name: 'a government body' };
  if (/juridical/.test(key)) return { letters: 'J', name: 'an artificial juridical person' };
  return null;
}

const compact = (value: string | null | undefined) => String(value ?? '').replace(/\s+/g, '').toUpperCase();

/** PAN as typed and saved: capitals, no spaces. */
export const normalisePan = (value: string | null | undefined) => compact(value);
/** CIN as typed and saved: capitals, no spaces. */
export const normaliseCin = (value: string | null | undefined) => compact(value);

/**
 * An LLPIN in its saved form. Spaces and typed hyphens are dropped; three letters come first, then digits, and the
 * hyphen is placed after the third letter ("AAA" gives "AAA-").
 */
export function formatLlpin(value: string | null | undefined): string {
  return shapeLlpin(String(value ?? ''), false).value;
}

/** For stored or imported text: reformatted only when it is a complete LLPIN, otherwise kept (in capitals). */
export function normaliseLlpin(value: string | null | undefined): string {
  const text = compact(value);
  const bare = text.replace(/-/g, '');
  return /^[A-Z]{3}[0-9]{4}$/.test(bare) ? `${bare.slice(0, 3)}-${bare.slice(3)}` : text;
}

function shapeLlpin(raw: string, deleting: boolean): { value: string; used: number[] } {
  const text = raw.toUpperCase();
  const hyphen = text.indexOf('-');
  let letters = '';
  let digits = '';
  const used: number[] = []; // source positions of the characters kept
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    // While an existing hyphen separates the parts, digits after it are kept even if a letter was just removed.
    const digitPlace = letters.length === 3 || (hyphen >= 0 && i > hyphen);
    if (/[A-Z]/.test(c) && !digitPlace && letters.length < 3) { letters += c; used.push(i); }
    else if (/[0-9]/.test(c) && digitPlace && digits.length < 4) { digits += c; used.push(i); }
  }
  const dash = digits.length > 0 || (letters.length === 3 && (!deleting || hyphen >= 0));
  return { value: dash ? `${letters}-${digits}` : letters, used };
}

/**
 * One edit of the LLPIN box: the browser's new text and caret, giving the formatted text and where the caret goes.
 * A single typed character that has no place (a digit among the letters, a letter among the digits, or one too many)
 * leaves the box as it was.
 */
export function editLlpin(previous: string, raw: string, caret: number, deleting: boolean, typed: boolean): { value: string; caret: number } {
  const { value, used } = shapeLlpin(raw, deleting);
  const alnum = (s: string) => s.replace(/[^a-z0-9]/gi, '').length;
  if (typed && !deleting && alnum(raw) > alnum(previous) && used.length < alnum(raw)) {
    return { value: previous, caret: Math.max(0, caret - (raw.length - previous.length)) };
  }
  const before = used.filter((i) => i < caret).length;
  const letters = value.split('-')[0].length;
  let next = before;
  if (value.includes('-') && (before > letters || (before === letters && before === 3 && !deleting))) next = before + 1;
  // The caret was just after the hyphen and nothing was removed before it.
  else if (value.includes('-') && before === letters && raw[caret - 1] === '-') next = before + 1;
  return { value, caret: Math.min(next, value.length) };
}

export interface IdentityInput {
  pan?: string | null;
  cin?: string | null;
  llpin?: string | null;
  entityType?: string | null;
}
export interface IdentityFlags {
  requireCin?: boolean;
  requireLlpin?: boolean;
}
export type IdentityField = 'pan' | 'cin' | 'llpin';
export interface IdentityResult {
  kind: EntityKind;
  values: { pan: string; cin: string; llpin: string };
  errors: Partial<Record<IdentityField, string>>;
  warnings: Partial<Record<IdentityField, string>>;
  valid: boolean;
}

/**
 * PAN is required for every entity type. A CIN is checked for companies and an LLPIN for LLPs when entered (and
 * demanded only when the matching switch is on). With an unknown entity type both are optional but checked if given.
 */
export function validateClientIdentity(input: IdentityInput, flags: IdentityFlags = {}): IdentityResult {
  const { requireCin = REQUIRE_CIN_FOR_COMPANIES, requireLlpin = REQUIRE_LLPIN_FOR_LLPS } = flags;
  const kind = entityKind(input.entityType);
  const values = { pan: normalisePan(input.pan), cin: normaliseCin(input.cin), llpin: normaliseLlpin(input.llpin) };
  const errors: IdentityResult['errors'] = {};
  const warnings: IdentityResult['warnings'] = {};

  if (!values.pan) errors.pan = IDENTITY_MESSAGES.panRequired;
  else if (!PAN_PATTERN.test(values.pan)) errors.pan = IDENTITY_MESSAGES.panInvalid;
  else {
    const expected = expectedPanHolder(input.entityType);
    if (expected && !expected.letters.includes(values.pan[3])) {
      warnings.pan = `The 4th character of this PAN is "${values.pan[3]}"; for ${expected.name} it is usually "${expected.letters.split('').join('" or "')}". Please check.`;
    }
  }

  if (kind === 'company' || kind === 'unknown') {
    if (values.cin) { if (!CIN_PATTERN.test(values.cin)) errors.cin = IDENTITY_MESSAGES.cinInvalid; }
    else if (kind === 'company' && requireCin) errors.cin = IDENTITY_MESSAGES.cinRequired;
  }
  if (kind === 'llp' || kind === 'unknown') {
    if (values.llpin) { if (!LLPIN_PATTERN.test(values.llpin)) errors.llpin = IDENTITY_MESSAGES.llpinInvalid; }
    else if (kind === 'llp' && requireLlpin) errors.llpin = IDENTITY_MESSAGES.llpinRequired;
  }
  return { kind, values, errors, warnings, valid: Object.keys(errors).length === 0 };
}

/** The identity numbers of a saved client, reading the shared `cin` column according to its entity type. */
export function identityFromClient(client: { pan?: string | null; cin?: string | null; constitution?: string | null }): Required<IdentityInput> {
  const kind = entityKind(client.constitution);
  const stored = String(client.cin ?? '');
  const isLlpin = LLPIN_PATTERN.test(normaliseLlpin(stored));
  const asLlpin = kind === 'llp' || (kind === 'unknown' && isLlpin);
  return {
    pan: String(client.pan ?? ''),
    cin: asLlpin ? '' : stored,
    llpin: asLlpin ? (isLlpin ? normaliseLlpin(stored) : stored) : '',
    entityType: client.constitution ?? '',
  };
}

/** What the `cin` column should hold for these values; `previous` is kept where the entity type shows neither box. */
export function registrationColumn(kind: EntityKind, cin: string, llpin: string, previous: string | null = null): string | null {
  if (kind === 'company') return normaliseCin(cin) || null;
  if (kind === 'llp') return normaliseLlpin(llpin) || null;
  if (kind === 'unknown') return normaliseCin(cin) || normaliseLlpin(llpin) || null;
  return previous || null;
}

/** What a saved client is still missing: a valid PAN, and for companies and LLPs a valid CIN or LLPIN. */
export function missingIdentity(client: { pan?: string | null; cin?: string | null; constitution?: string | null }): { pan: boolean; cin: boolean; llpin: boolean } {
  const kind = entityKind(client.constitution);
  const { pan, cin, llpin } = identityFromClient(client);
  return {
    pan: !PAN_PATTERN.test(normalisePan(pan)),
    cin: kind === 'company' && !CIN_PATTERN.test(normaliseCin(cin)),
    llpin: kind === 'llp' && !LLPIN_PATTERN.test(normaliseLlpin(llpin)),
  };
}
