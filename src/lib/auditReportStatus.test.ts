import { describe, expect, it } from 'vitest';
import { caroChipLabel, reportStatusMeta } from './auditReportStatus';

describe('reportStatusMeta', () => {
  it('maps every status', () => {
    expect(reportStatusMeta(null, false)).toEqual({ label: 'Not started', tone: 'neutral', locked: false });
    expect(reportStatusMeta(undefined, false).label).toBe('Not started');
    expect(reportStatusMeta('draft', false).label).toBe('Draft');
    expect(reportStatusMeta('in_progress', false)).toEqual({ label: 'In progress', tone: 'info', locked: false });
    expect(reportStatusMeta('review', false)).toEqual({ label: 'Under review', tone: 'warning', locked: false });
    expect(reportStatusMeta('finalized', true)).toEqual({ label: 'Finalised', tone: 'neutral', locked: true });
    expect(reportStatusMeta('locked', true).label).toBe('Finalised');
    expect(reportStatusMeta('in_progress', true).label).toBe('Finalised');
    expect(reportStatusMeta('something', false)).toEqual({ label: 'Unknown', tone: 'neutral', locked: false });
  });
});

describe('caroChipLabel', () => {
  it('words each CARO state', () => {
    expect(caroChipLabel('applicable')).toBe('CARO applies');
    expect(caroChipLabel('cfs_only_xxi')).toBe('CARO: clause (xxi) only');
    expect(caroChipLabel('not_applicable')).toBe('CARO does not apply');
    expect(caroChipLabel('pending')).toBeNull();
  });
});
