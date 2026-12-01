import { format, isValid, parseISO } from 'date-fns'

const SQLITE_UTC = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/

/**
 * Display only: date inputs, stored values and export formats stay unchanged.
 * @param {string | Date | null | undefined} value
 */
export function formatDisplayDate(value, { time = false } = {}) {
  if (value == null || value === '') return ''
  let date = value
  if (!(value instanceof Date)) {
    let text = String(value).trim()
    const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text)
    if (dmy) text = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
    if (!/^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(text)) return String(value)
    date = parseISO(SQLITE_UTC.test(text) ? `${text.replace(' ', 'T')}Z` : text)
  }
  return isValid(date) ? format(date, time ? 'dd-MMM-yy, HH:mm' : 'dd-MMM-yy') : String(value)
}

export function formatDisplayDateRange(value) {
  return String(value || '').split(/\s+to\s+/i).map(part => formatDisplayDate(part)).join(' to ')
}
