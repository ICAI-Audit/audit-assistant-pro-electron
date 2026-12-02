import { describe, expect, it } from 'vitest';
import { statusNameHint } from './taxAuditStatusHint';

describe('statusNameHint', () => {
  it('hints when a company status sits beside a firm-style name', () => {
    expect(statusNameHint('company', 'Sample Enterprises')).toContain('looks like a firm');
    expect(statusNameHint('Company', 'Anand Traders')).not.toBe('');
  });
  it('is quiet when they agree or either is empty', () => {
    expect(statusNameHint('company', 'Sample Traders Pvt Ltd')).toBe('');
    expect(statusNameHint('Proprietorship', 'Sample Enterprises')).toBe('');
    expect(statusNameHint('', 'Sample Enterprises')).toBe('');
    expect(statusNameHint('company', '')).toBe('');
  });
  it('hints the other way round', () => {
    expect(statusNameHint('Proprietorship', 'Sample Foods Private Limited')).toContain('looks like a company');
  });
});
