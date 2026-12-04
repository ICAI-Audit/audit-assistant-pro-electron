// Create Client > "Allow access to Tally": turns the Tally company master read by
// electron/ledger-analysis/tally-xml.cjs (fetchCompanyProfile) into Create Client form values.
// Nothing is written to Tally; the user can edit every pre-filled value before saving.

import { INDIAN_STATES } from '@/data/indianStates';

export interface TallyCompanyProfile {
  name: string;
  formalName: string;
  address: string;
  state: string;
  country: string;
  pin: string;
  email: string;
  phone: string;
  pan: string;
  gstin: string;
  cin: string;
}

export interface ClientFormValues {
  name: string;
  constitution: string;
  contact_person: string;
  contact_email: string;
  contact_phone: string;
  address: string;
  pan: string;
  cin: string;
  state: string;
  pin: string;
}

export type TallyFilledField = keyof ClientFormValues;

const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
const STATE_ALIASES: Record<string, string> = {
  orissa: 'odisha',
  pondicherry: 'puducherry',
  jammuandkashmir: 'jammuandkashmir',
  nctofdelhi: 'delhi',
  newdelhi: 'delhi',
};

/** Matches Tally's state name to the app's state list; falls back to the GSTIN state code. */
export function matchState(tallyState: string, gstin = ''): string {
  const key = STATE_ALIASES[norm(tallyState)] ?? norm(tallyState);
  if (key) {
    const hit = INDIAN_STATES.find((s) => norm(s.name) === key);
    if (hit) return hit.name;
  }
  const code = parseInt(gstin.slice(0, 2), 10);
  if (Number.isFinite(code)) {
    const byCode = INDIAN_STATES.find((s) => s.gstCode === code);
    if (byCode) return byCode.name;
  }
  return '';
}

/**
 * Suggests a constitution from the CIN / LLPIN, else from the PAN's 4th character.
 * Returns '' when nothing reliable is known, so the user's choice is kept.
 */
export function guessConstitution(cin: string, pan: string): string {
  const c = cin.toUpperCase();
  if (/^[A-Z]{3}-\d{4}$/.test(c)) return 'llp';
  if (/^[LU]\d{5}[A-Z]{2}\d{4}(PTC|OPC)\d{6}$/.test(c)) return 'private_limited_company';
  if (/^U\d{5}[A-Z]{2}\d{4}PLC\d{6}$/.test(c)) return 'unlisted_public_company';
  if (/^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/.test(c)) return 'company';
  const p = /^[A-Z]{5}\d{4}[A-Z]$/.test(pan.toUpperCase()) ? pan.toUpperCase()[3] : '';
  // PAN 4th character: C company, F firm/LLP (ambiguous: left to the user), H HUF, A AOP, T trust, P individual.
  return ({ C: 'company', H: 'huf', A: 'aop', T: 'trust', P: 'proprietorship' } as Record<string, string>)[p] || '';
}

/**
 * Applies the Tally profile to the form. Every value found in Tally replaces the form value;
 * values Tally does not hold leave the form as it is. Returns the new form and the fields filled.
 */
export function applyTallyProfile(
  form: ClientFormValues,
  profile: TallyCompanyProfile,
): { form: ClientFormValues; filled: TallyFilledField[] } {
  const next = { ...form };
  const filled: TallyFilledField[] = [];
  const set = (field: TallyFilledField, value: string) => {
    const v = (value || '').trim();
    if (!v) return;
    next[field] = v;
    filled.push(field);
  };
  set('name', profile.formalName || profile.name);
  set('address', profile.address);
  set('state', matchState(profile.state, profile.gstin));
  set('pin', /^\d{6}$/.test(profile.pin) ? profile.pin : '');
  set('contact_email', profile.email);
  set('contact_phone', profile.phone);
  set('pan', /^[A-Z]{5}\d{4}[A-Z]$/.test(profile.pan) ? profile.pan : '');
  set('cin', profile.cin);
  set('constitution', guessConstitution(profile.cin, profile.pan));
  return { form: next, filled };
}

/** Details Create Client can take from Tally; the ones not filled were blank in the Tally company. */
const FROM_TALLY_FIELDS: TallyFilledField[] = ['name', 'address', 'state', 'pin', 'contact_email', 'contact_phone', 'pan', 'cin'];
export function missingTallyFields(filled: TallyFilledField[]): TallyFilledField[] {
  return FROM_TALLY_FIELDS.filter((f) => !filled.includes(f));
}

export const TALLY_FIELD_LABELS: Record<TallyFilledField, string> = {
  name: 'Client name',
  constitution: 'Constitution',
  contact_person: 'Contact person',
  contact_email: 'Email',
  contact_phone: 'Phone',
  address: 'Address',
  pan: 'PAN',
  cin: 'CIN / LLPIN',
  state: 'State',
  pin: 'PIN',
};

// ---- Bridge to the main process ---------------------------------------------------------------

type ClientTallyApi = {
  companies: (o: { host: string; port: string }) => Promise<{ success: boolean; companies?: { name: string }[]; error?: string }>;
  companyProfile: (o: { host: string; port: string; company: string }) => Promise<{ success: boolean; profile?: TallyCompanyProfile; error?: string }>;
};

function api(): ClientTallyApi {
  const a = (window as unknown as { electronAPI?: { clientTally?: ClientTallyApi } }).electronAPI?.clientTally;
  if (!a) throw new Error('Tally access is available in the ICAI VERA desktop app only (restart the app if it was updated).');
  return a;
}

export const clientTallyAvailable = () =>
  Boolean((window as unknown as { electronAPI?: { clientTally?: ClientTallyApi } }).electronAPI?.clientTally);

/**
 * The renderer and preload reload with the window, the main process only when the app restarts.
 * After an update the window can call a channel the running main process does not have yet.
 */
export const RESTART_MESSAGE = 'ICAI VERA was updated while it was open. Close and reopen the app, then try again.';
async function invoke<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/No handler registered for/i.test(msg)) throw new Error(RESTART_MESSAGE);
    throw e;
  }
}

export async function listTallyCompanies(host: string, port: string): Promise<string[]> {
  const res = await invoke(() => api().companies({ host, port }));
  if (!res.success) throw new Error(res.error || 'Could not reach Tally');
  return (res.companies || []).map((c) => c.name);
}

export async function fetchTallyCompanyProfile(host: string, port: string, company: string): Promise<TallyCompanyProfile> {
  const res = await invoke(() => api().companyProfile({ host, port, company }));
  if (!res.success || !res.profile) throw new Error(res.error || 'Could not read the company from Tally');
  return res.profile;
}

const PREF = 'vera-client-tally';
export function readTallyConnPref(): { host: string; port: string } {
  try {
    const v = JSON.parse(localStorage.getItem(PREF) || 'null');
    if (v && typeof v === 'object') return { host: String(v.host || 'localhost'), port: String(v.port || '9000') };
  } catch { /* not remembered */ }
  return { host: 'localhost', port: '9000' };
}
export function writeTallyConnPref(v: { host: string; port: string }) {
  try { localStorage.setItem(PREF, JSON.stringify(v)); } catch { /* not remembered */ }
}
