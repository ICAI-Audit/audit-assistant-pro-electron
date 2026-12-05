import { describe, expect, it } from 'vitest';
import { evidenceFileKind, evidenceSources, evidenceTypeLabel } from '@/lib/evidenceSource';

describe('Evidence Vault source columns', () => {
  it('links an Appointment upload to the tab it was uploaded on', () => {
    expect(evidenceSources('eligibility_certificate')).toEqual([{ module: 'Appointment & Engagement', href: '/appointment?tab=eligibility' }]);
    expect(evidenceSources('engagement_acceptance_checklist_signed')[0].href).toBe('/appointment?tab=decision');
  });

  it('puts the Audit Execution / Tax Audit link first and keeps the upload screen too', () => {
    const sources = evidenceSources('document', ['Audit Execution', 'Tax Audit']);
    expect(sources.map((s) => s.module)).toEqual(['Audit Execution', 'Tax Audit']);
  });

  it('a file uploaded in the vault has no link', () => {
    expect(evidenceSources('document')).toEqual([{ module: 'Evidence Vault', href: null }]);
  });

  it('names the type and the kind of file', () => {
    expect(evidenceTypeLabel('adt1')).toBe('ADT-1');
    expect(evidenceTypeLabel('some_new_type')).toBe('Some New Type');
    expect(evidenceFileKind('Balance Sheet.XLSX')).toBe('Excel');
    expect(evidenceFileKind('scan.jpeg')).toBe('JPEG');
    expect(evidenceFileKind('noext', 'application/pdf')).toBe('PDF');
  });
});
