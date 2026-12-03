import { describe, expect, it } from 'vitest';
import { suggestEngagementName, toSentenceCase } from './engagementOptions';

describe('suggested engagement name', () => {
  it('combines the type and financial year', () => {
    expect(suggestEngagementName('statutory', 'FY 2025-26')).toBe('Statutory Audit FY 2025-26');
    expect(suggestEngagementName('tax', 'FY 2024-25')).toBe('Tax Audit FY 2024-25');
  });

  it('is empty until a financial year is chosen', () => {
    expect(suggestEngagementName('statutory', undefined)).toBe('');
  });
});

describe('engagement name in sentence form', () => {
  it('capitalises the first letter and tidies spaces', () => {
    expect(toSentenceCase('ahcs hcsaihj')).toBe('Ahcs hcsaihj');
    expect(toSentenceCase('  annual   audit  ')).toBe('Annual audit');
  });

  it('lowercases a name typed entirely in capitals', () => {
    expect(toSentenceCase('ANNUAL AUDIT OF ALPHA')).toBe('Annual audit of alpha');
  });

  it('keeps the capitals of a mixed name, such as the suggested one', () => {
    expect(toSentenceCase('Statutory Audit FY 2025-26')).toBe('Statutory Audit FY 2025-26');
    expect(toSentenceCase('audit of ABC Ltd')).toBe('Audit of ABC Ltd');
  });

  it('is empty for an empty name', () => {
    expect(toSentenceCase('   ')).toBe('');
  });
});
