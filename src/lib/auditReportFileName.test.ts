import { describe, expect, it } from 'vitest';
import { reportFileName } from './auditReportFileName';

describe('reportFileName', () => {
  it('builds safe names', () => {
    expect(reportFileName('pack', 'Aurum Textiles Limited', '2025-26', 'pdf')).toBe('Audit_Report_Aurum_Textiles_Limited_FY2025-26.pdf');
    expect(reportFileName('pack', 'Aurum Textiles Limited', 'FY 2025-26', 'docx')).toBe('Audit_Report_Aurum_Textiles_Limited_FY2025-26.docx');
    expect(reportFileName('main', 'A/B: Co?', '2025-26', 'pdf')).toBe('Main_Report_A_B_Co_FY2025-26.pdf');
    expect(reportFileName('caro', 'Pebble Crafts Private Limited', '2025-26', 'pdf')).toBe('CARO_2020_Pebble_Crafts_Private_Limited_FY2025-26.pdf');
    expect(reportFileName('main', 'Acme', '2025/26', 'pdf')).toBe('Main_Report_Acme_FY202526.pdf');
    expect(reportFileName('main', '???', '2025-26', 'pdf')).toBe('Main_Report_Client_FY2025-26.pdf');
  });
});
