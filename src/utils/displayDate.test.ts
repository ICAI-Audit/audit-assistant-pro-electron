import { describe, expect, it } from 'vitest';
import { formatDisplayDate, formatDisplayDateRange } from './displayDate.js';
import { tbPeriodLabel } from '../modules/fsg/utils/tbPeriod.js';
import { noteColumnLabels, statementDates } from '../modules/fsg/utils/statementDates.js';
import { tbDisplayName } from '../modules/fsg/utils/tbVersions.js';

describe('screen dates and Trial Balance periods', () => {
  it('formats calendar dates without shifting them or changing source strings', () => {
    expect(formatDisplayDate('2025-04-01')).toBe('01-Apr-25');
    expect(formatDisplayDate('31-03-2026')).toBe('31-Mar-26');
    expect(formatDisplayDateRange('2025-04-01 To 2026-03-31')).toBe('01-Apr-25 to 31-Mar-26');
    expect(formatDisplayDate('2025-02-29')).toBe('2025-02-29');
    expect(formatDisplayDate('not a date')).toBe('not a date');
    expect(formatDisplayDate('2025')).toBe('2025');
    expect(formatDisplayDate(null)).toBe('');
  });

  it('shows SQLite UTC timestamps in local time and retains time where requested', () => {
    const stamp = new Date('2026-12-01T10:30:00Z');
    expect(formatDisplayDate('2026-12-01 10:30:00', { time: true })).toBe(formatDisplayDate(stamp, { time: true }));
    expect(formatDisplayDate(stamp, { time: true })).toMatch(/^\d{2}-Dec-26, \d{2}:\d{2}$/);
  });

  it('keeps export headings and source metadata unchanged while formatting screen labels', () => {
    const tb = { id: 7, period: '2025-04-01 To 2026-03-31', tb_version: 2, branch_name: 'West', filename: 'original.xlsx' };
    const original = JSON.stringify(tb);
    expect(tbDisplayName(tb)).toBe('01-Apr-25 to 31-Mar-26_v2 [West]');
    expect(statementDates(tb).cy).toBe('31 March 2026');
    expect(statementDates(tb, null, { short: true }).cy).toBe('31-Mar-26');
    expect(noteColumnLabels(tb, null, { isPL: true }).cy).toBe('For the year ended 31 March 2026');
    expect(noteColumnLabels(tb, null, { isPL: true }, { short: true }).cy).toBe('For the year ended 31-Mar-26');
    expect(JSON.stringify(tb)).toBe(original);
  });

  it.each([
    ['2024-04-01 To 2025-03-31', '24-25'],
    ['FY 2025-26', '25-26'],
    ['2025-04-01 To 2025-04-30', 'Apr 25'],
    ['April 2025', 'Apr 25'],
    ['2025-04', 'Apr 25'],
    ['01-04-2025 To 30-04-2025', 'Apr 25'],
    ['2024-02-01 To 2024-02-29', 'Feb 24'],
    ['2025-04-01 To 2025-06-30', 'Q1-2526'],
    ['2025-07-01 To 2025-09-30', 'Q2-2526'],
    ['2025-10-01 To 2025-12-31', 'Q3-2526'],
    ['2026-01-01 To 2026-03-31', 'Q4-2526'],
    ['Q1 2025-26', 'Q1-2526'],
    ['2025-04-15 To 2025-06-30', '15-Apr-25 to 30-Jun-25'],
    ['2025-04-01 To 2025-05-31', '01-Apr-25 to 31-May-25'],
    ['2025-06-30 To 2025-04-01', '30-Jun-25 to 01-Apr-25'],
    ['custom period', 'custom period'],
    ['Martian 2025', 'Martian 2025'],
    ['', ''],
  ])('labels %s as %s without guessing partial periods', (input, expected) => {
    expect(tbPeriodLabel(input)).toBe(expected);
  });
});
