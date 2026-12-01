import { formatDisplayDateRange } from '../../../utils/displayDate.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const yy = year => String(year).slice(-2)

function isoDate(text) {
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text)
  if (dmy) text = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? { year, month, day, time: date.getTime() } : null
}

export function tbPeriodLabel(value) {
  const text = String(value || '').trim()
  const fy = /^(?:FY\s*)?(\d{4}|\d{2})[-/](\d{4}|\d{2})$/i.exec(text)
  if (fy && (Number(fy[2]) % 100 === (Number(fy[1]) + 1) % 100)) return `${yy(fy[1])}-${yy(fy[2])}`
  const month = /^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[ -](\d{4}|\d{2})$/i.exec(text)
  const monthIndex = month ? MONTHS.findIndex(m => m.toLowerCase() === month[1].slice(0, 3).toLowerCase()) : -1
  if (monthIndex >= 0) return `${MONTHS[monthIndex]} ${yy(month[2])}`
  const yearMonth = /^(\d{4})-(\d{2})$/.exec(text)
  if (yearMonth && Number(yearMonth[2]) >= 1 && Number(yearMonth[2]) <= 12) return `${MONTHS[Number(yearMonth[2]) - 1]} ${yy(yearMonth[1])}`
  const quarter = /^Q([1-4])[ -](\d{4}|\d{2})[-/](\d{4}|\d{2})$/i.exec(text)
  if (quarter && Number(quarter[3]) % 100 === (Number(quarter[2]) + 1) % 100) return `Q${quarter[1]}-${yy(quarter[2])}${yy(quarter[3])}`
  const range = text.split(/\s+to\s+/i)
  if (range.length !== 2) return formatDisplayDateRange(text)
  const from = isoDate(range[0]), to = isoDate(range[1])
  if (!from || !to || from.time > to.time) return formatDisplayDateRange(text)
  const lastDay = new Date(Date.UTC(to.year, to.month, 0)).getUTCDate()
  if (from.day === 1 && to.day === lastDay) {
    if (from.month === 4 && to.month === 3 && to.year === from.year + 1) return `${yy(from.year)}-${yy(to.year)}`
    if (from.year === to.year && from.month === to.month) return `${MONTHS[from.month - 1]} ${yy(from.year)}`
    if ([1, 4, 7, 10].includes(from.month) && to.year === from.year && to.month === from.month + 2) {
      const startYear = from.month < 4 ? from.year - 1 : from.year
      const quarter = from.month === 1 ? 4 : (from.month - 4) / 3 + 1
      return `Q${quarter}-${yy(startYear)}${yy(startYear + 1)}`
    }
  }
  return formatDisplayDateRange(text)
}
