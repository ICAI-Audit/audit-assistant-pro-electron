// The one list of Indian States and Union Territories (T-115). The stored value of a State field stays a plain
// string; this module only supplies the choices and recognises values saved earlier. GST codes are not defined
// here: they come from the existing map in src/data/indianStates.ts.
import { INDIAN_STATES } from '@/data/indianStates';

export type RegionGroup = 'States' | 'Union Territories';
export interface Region {
  name: string;
  group: RegionGroup;
  /** From the existing GST map; absent where that map has no single code for the name. */
  gstCode?: number;
}

const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];
const UNION_TERRITORIES = [
  'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi',
  'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];

/** Comparison key: case, extra spaces, full stops and "&" versus "and" do not matter. */
function keyOf(value: string): string {
  return value.toLowerCase().replace(/&/g, ' and ').replace(/\./g, '').replace(/\s+/g, ' ').trim();
}

const ALIASES: Record<string, readonly string[]> = {
  'Andaman and Nicobar Islands': ['Andaman and Nicobar', 'AN'],
  'Andhra Pradesh': ['Andhra Pradesh (Old)', 'Andhra Pradesh (New)', 'AP'],
  'Arunachal Pradesh': ['AR'],
  'Assam': ['AS'],
  'Bihar': ['BR'],
  'Chandigarh': ['CH'],
  'Chhattisgarh': ['CG', 'CT'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Dadra and Nagar Haveli', 'Daman and Diu', 'DN', 'DD', 'DH'],
  'Delhi': ['NCT of Delhi', 'New Delhi', 'Delhi NCR', 'DL'],
  'Goa': ['GA'],
  'Gujarat': ['GJ'],
  'Haryana': ['HR'],
  'Himachal Pradesh': ['HP'],
  'Jammu and Kashmir': ['J and K', 'JK'],
  'Jharkhand': ['JH'],
  'Karnataka': ['KA'],
  'Kerala': ['KL'],
  'Ladakh': ['LA'],
  'Lakshadweep': ['LD'],
  'Madhya Pradesh': ['MP'],
  'Maharashtra': ['MH'],
  'Manipur': ['MN'],
  'Meghalaya': ['ML'],
  'Mizoram': ['MZ'],
  'Nagaland': ['NL'],
  'Odisha': ['Orissa', 'OD', 'OR'],
  'Puducherry': ['Pondicherry', 'PY'],
  'Punjab': ['PB'],
  'Rajasthan': ['RJ'],
  'Sikkim': ['SK'],
  'Tamil Nadu': ['TN'],
  'Telangana': ['TS', 'TG'],
  'Tripura': ['TR'],
  'Uttar Pradesh': ['UP'],
  'Uttarakhand': ['Uttaranchal', 'UK', 'UA'],
  'West Bengal': ['WB'],
};

function gstCodeOf(name: string): number | undefined {
  const matches = INDIAN_STATES.filter((s) => keyOf(s.name) === keyOf(name));
  if (matches.length === 1) return matches[0].gstCode;
  // The existing map spells this one "Andaman & Nicobar Islands" (matched above) and has no single entry for
  // Andhra Pradesh or the merged Dadra and Nagar Haveli and Daman and Diu: no code is shown for those.
  return undefined;
}

export const STATES_AND_UTS: readonly Region[] = [
  ...STATES.map((name): Region => ({ name, group: 'States', gstCode: gstCodeOf(name) })),
  ...UNION_TERRITORIES.map((name): Region => ({ name, group: 'Union Territories', gstCode: gstCodeOf(name) })),
];

const CANONICAL = new Map<string, string>();
for (const { name } of STATES_AND_UTS) {
  CANONICAL.set(keyOf(name), name);
  for (const alias of ALIASES[name] ?? []) CANONICAL.set(keyOf(alias), name);
}

/** The canonical name of a recognised value; an unrecognised value is returned trimmed, never blanked. */
export function normalise(value: string | null | undefined): string {
  const text = String(value ?? '').trim();
  return CANONICAL.get(keyOf(text)) ?? text;
}

export function isKnownState(value: string | null | undefined): boolean {
  return CANONICAL.has(keyOf(String(value ?? '')));
}

/** A country that is empty or India: the State is chosen from the list. Otherwise it stays free text. */
export function isIndia(country: string | null | undefined): boolean {
  const key = keyOf(String(country ?? ''));
  return key === '' || ['india', 'in', 'ind', '91', 'bharat'].includes(key);
}
