import { describe, expect, it } from 'vitest';
import { companyTypeLabel, pageBody, reportContextParts } from './auditReportPage';

describe('pageBody', () => {
  it('shows the skeleton only while the setup loads for the first time', () => {
    expect(pageBody(true, false)).toBe('skeleton');
  });

  it('keeps the content (and so any open draft) during a refetch of a setup already on screen', () => {
    expect(pageBody(true, true)).toBe('content');
  });

  it('shows the content once loading has ended, with or without a setup', () => {
    expect(pageBody(false, false)).toBe('content');
    expect(pageBody(false, true)).toBe('content');
  });
});

describe('companyTypeLabel', () => {
  it('uses the label the Setup tab shows for each stored value', () => {
    expect(companyTypeLabel('public_company')).toBe('Public Company');
    expect(companyTypeLabel('private_company')).toBe('Private Company');
    expect(companyTypeLabel('opc')).toBe('One Person Company (OPC)');
    expect(companyTypeLabel('small_company')).toBe('Small Company');
    expect(companyTypeLabel('section_8')).toBe('Section 8 Company');
    expect(companyTypeLabel('banking')).toBe('Banking Company');
    expect(companyTypeLabel('insurance')).toBe('Insurance Company');
  });

  it('turns an unknown stored value into plain words', () => {
    expect(companyTypeLabel('nidhi_company')).toBe('Nidhi company');
  });

  it('gives nothing for a missing value', () => {
    expect(companyTypeLabel(null)).toBe('');
    expect(companyTypeLabel(undefined)).toBe('');
    expect(companyTypeLabel('  ')).toBe('');
  });
});

describe('reportContextParts', () => {
  it('lists client, year, company type and statements', () => {
    expect(
      reportContextParts({
        clientName: 'Invented Traders Pvt Ltd',
        financialYear: '2025-26',
        companyType: 'private_company',
        isStandalone: true,
      }),
    ).toEqual(['Invented Traders Pvt Ltd', 'FY 2025-26', 'Private Company', 'Standalone']);
  });

  it('omits what is missing and never prints "undefined"', () => {
    const parts = reportContextParts({ clientName: 'Invented Co', financialYear: undefined, companyType: null, isStandalone: null });
    expect(parts).toEqual(['Invented Co']);
    expect(parts.join(' · ')).not.toContain('undefined');
    expect(reportContextParts({})).toEqual([]);
  });

  it('does not double the FY prefix', () => {
    expect(reportContextParts({ financialYear: 'FY 2025-26' })).toEqual(['FY 2025-26']);
  });

  it('names consolidated statements on legacy rows', () => {
    expect(reportContextParts({ isStandalone: false })).toEqual(['Consolidated']);
  });
});
