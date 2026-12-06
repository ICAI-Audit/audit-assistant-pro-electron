import { describe, expect, it } from 'vitest';
import { CARRIED_REPORT_SETTINGS, findPreviousEngagement, pickReportSettings } from './engagementCarryForwardRules';

const e = (id: string, client_id: string, financial_year: string, engagement_type = 'statutory', deleted_at: string | null = null) =>
  ({ id, client_id, financial_year, engagement_type, name: id, deleted_at });

describe('findPreviousEngagement (T-146)', () => {
  const list = [
    e('a23', 'c1', '2023-24'),
    e('a24', 'c1', '2024-25'),
    e('t24', 'c1', '2024-25', 'tax'),
    e('a25', 'c1', '2025-26'),
    e('x24', 'c2', '2024-25'),
    e('gone', 'c1', '2024-25', 'internal', '2025-01-01'),
  ];
  it('takes the latest earlier year of the same client and type', () => {
    expect(findPreviousEngagement(list, 'c1', '2025-26', 'statutory')?.id).toBe('a24');
    expect(findPreviousEngagement(list, 'c1', '2026-27', 'statutory')?.id).toBe('a25');
    expect(findPreviousEngagement(list, 'c1', '2025-26', 'tax')?.id).toBe('t24');
  });
  it('falls back to another type, never a later year, an archived one or another client', () => {
    expect(findPreviousEngagement(list, 'c1', '2025-26', 'special')?.financial_year).toBe('2024-25');
    expect(findPreviousEngagement(list, 'c1', '2023-24', 'statutory')).toBeNull();
    expect(findPreviousEngagement(list, 'c3', '2025-26', 'statutory')).toBeNull();
    expect(findPreviousEngagement(list, 'c1', '2025-26', 'internal')?.id).not.toBe('gone');
  });
});

describe('pickReportSettings (T-146)', () => {
  it('copies settings that stay the same, never figures, dates, UDIN, status, locks or the predecessor', () => {
    const row = {
      id: 'r1', engagement_id: 'old', company_type: 'private_company', accounting_framework: 'AS', has_branch_auditors: 1,
      branch_locations: 'Delhi', signing_partner_id: 'p1', paid_up_capital: 100, report_date: '2025-09-01', udin: 'X',
      report_status: 'final', locked: 1, predecessor_auditor_name: 'Old & Co', has_predecessor_auditor: 1, created_by: 'u1',
    };
    const out = pickReportSettings(row);
    expect(out).toEqual({ company_type: 'private_company', accounting_framework: 'AS', has_branch_auditors: 1, branch_locations: 'Delhi', signing_partner_id: 'p1' });
    for (const key of Object.keys(out)) expect(CARRIED_REPORT_SETTINGS as readonly string[]).toContain(key);
  });
});
