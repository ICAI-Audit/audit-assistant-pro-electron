import { describe, expect, it } from 'vitest';
import { longDateFromIso, previousYearEndLabel } from './auditReportDates';

describe('longDateFromIso', () => {
  it('prints a long date', () => {
    expect(longDateFromIso('2025-09-01')).toBe('1 September 2025');
    expect(longDateFromIso('2025-03-01')).toBe('1 March 2025');
  });
  it('returns null for empty or malformed text', () => {
    expect(longDateFromIso('')).toBeNull();
    expect(longDateFromIso(null)).toBeNull();
    expect(longDateFromIso('01/09/2025')).toBeNull();
    expect(longDateFromIso('2025-13-40')).toBeNull();
    expect(longDateFromIso('2025-02-30')).toBeNull();
    expect(longDateFromIso('0099-01-01')).toBeNull();
  });
  it('gives the same text in every time zone', () => {
    const saved = process.env.TZ;
    try {
      for (const tz of ['Pacific/Auckland', 'America/Los_Angeles', 'Asia/Kolkata']) {
        process.env.TZ = tz;
        expect(longDateFromIso('2025-03-01')).toBe('1 March 2025');
      }
    } finally {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    }
  });
});

describe('previousYearEndLabel', () => {
  it('gives the end of the year before', () => {
    expect(previousYearEndLabel('2025-26')).toBe('31st March 2025');
    expect(previousYearEndLabel('FY 2025-26')).toBe('31st March 2025');
    expect(previousYearEndLabel('2000-01')).toBe('31st March 2000');
    expect(previousYearEndLabel('nonsense')).toBe('');
  });
});
