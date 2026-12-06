import { formatFinancialYearAsReportDate } from '@/utils/dateFormatting';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** '2025-03-01' -> '1 March 2025'. No Date parsing, so no time-zone drift. Null when empty or malformed. */
export function longDateFromIso(iso: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** '2025-26' (or 'FY 2025-26') -> '31st March 2025', the end of the year before. */
export function previousYearEndLabel(financialYear: string): string {
  const cleaned = (financialYear ?? '').replace(/^\s*FY\s*/i, '').trim();
  const match = /^(\d{4})-(\d{2}|\d{4})$/.exec(cleaned);
  if (!match) return '';
  const start = Number(match[1]);
  const previous = `${start - 1}-${String(start).slice(2)}`;
  return formatFinancialYearAsReportDate(previous);
}
