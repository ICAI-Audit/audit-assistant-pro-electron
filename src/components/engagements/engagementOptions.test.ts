import { describe, expect, it } from 'vitest';
import { suggestEngagementName } from './engagementOptions';

describe('suggested engagement name', () => {
  it('combines the type and financial year', () => {
    expect(suggestEngagementName('statutory', 'FY 2025-26')).toBe('Statutory Audit FY 2025-26');
    expect(suggestEngagementName('tax', 'FY 2024-25')).toBe('Tax Audit FY 2024-25');
  });

  it('is empty until a financial year is chosen', () => {
    expect(suggestEngagementName('statutory', undefined)).toBe('');
  });
});
