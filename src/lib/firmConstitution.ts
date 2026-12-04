/** Firm constitutions offered in Settings > Firm details. */
export const FIRM_CONSTITUTIONS = ['Proprietorship', 'Partnership', 'LLP'] as const;

export interface FirmVoice {
  /** True for a proprietorship, false for a partnership / LLP, null while the constitution is not set. */
  sole: boolean | null;
  /** Sentence-start "I" / "We", mid-sentence "I" / "we", "me" / "us", "am" / "are". Unset shows both ("I/We"). */
  i_we: string;
  i_we_lc: string;
  me_us: string;
  am_are: string;
  /** "Proprietor", "Partner", or "Partner / Proprietor" while the constitution is not set. */
  designation: string;
}

/** Wording that follows the firm's constitution, so letters read "I am ... Proprietor" or "We are ... Partner". */
export function firmVoice(constitution: string | null | undefined): FirmVoice {
  const c = (constitution || '').trim().toLowerCase();
  if (c.startsWith('proprietor')) {
    return { sole: true, i_we: 'I', i_we_lc: 'I', me_us: 'me', am_are: 'am', designation: 'Proprietor' };
  }
  if (c === 'partnership' || c === 'llp' || c.includes('partner') || c.includes('limited liability')) {
    return { sole: false, i_we: 'We', i_we_lc: 'we', me_us: 'us', am_are: 'are', designation: 'Partner' };
  }
  return { sole: null, i_we: 'I/We', i_we_lc: 'I/we', me_us: 'me/us', am_are: 'am/are', designation: 'Partner / Proprietor' };
}

/** Matches a stored constitution to one of the three options (case-insensitive); '' when unknown. */
export function normalizeFirmConstitution(value: string | null | undefined): string {
  const c = (value || '').trim().toLowerCase();
  return FIRM_CONSTITUTIONS.find((o) => o.toLowerCase() === c) || '';
}
