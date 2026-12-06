import { describe, expect, it } from 'vitest';
import { reportWillInclude } from './auditReportProfile';

describe('reportWillInclude', () => {
  it('lists what the report will contain', () => {
    expect(
      reportWillInclude({ company_profit_or_loss: 'profit', cash_flow_required: 1, ifc_applicable: 1, ifc_annexure_letter: '', caro_applicable_status: 'applicable', caro_annexure_letter: 'A', has_predecessor_auditor: 1, has_branch_auditors: 0 }),
    ).toEqual(['Profit wording', 'Cash flow statement', 'IFC report · Annexure B', 'CARO 2020 · Annexure A', 'Other Matter · predecessor auditor']);
  });
  it('is empty when nothing applies', () => {
    expect(reportWillInclude({ company_profit_or_loss: null, caro_applicable_status: 'not_applicable' })).toEqual([]);
  });
});
