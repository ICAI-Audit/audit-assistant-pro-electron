// A soft hint (never a block) when the Status of the assessee and its name do not look alike (T-117), for
// example Status "company" for "Sample Traders" (a proprietorship-style name with no Pvt / Ltd / Limited).
const COMPANY_WORDS = /\b(pvt|private|ltd|limited|llp|opc|inc|corporation|corp|company|co)\b\.?/i;
const FIRM_WORDS = /\b(enterprises?|traders?|trading|stores?|agency|agencies|brothers|bros|sons|associates|& co|and co)\b/i;

export function statusNameHint(status: string | null | undefined, name: string | null | undefined): string {
  const s = String(status ?? '').trim().toLowerCase();
  const n = String(name ?? '').trim();
  if (!s || !n) return '';
  if (/^(company|domestic company|private limited company|public company)$/.test(s) && FIRM_WORDS.test(n) && !COMPANY_WORDS.test(n)) {
    return 'Status says company, but the name looks like a firm or proprietorship. Check the Status (and the client master) before you go on.';
  }
  if (/proprietor|individual|firm|partnership|llp/.test(s) && /\b(pvt|private)\b.*\b(ltd|limited)\b|\blimited\b$/i.test(n)) {
    return 'The name looks like a company, but the Status says otherwise. Check the Status (and the client master) before you go on.';
  }
  return '';
}
