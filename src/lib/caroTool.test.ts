import { describe, expect, it } from 'vitest';
import { buildCaroPreviewHtml } from '@/utils/auditReportPreviewHtml';
import { caroSource, caroToolAnnexure, caroToolDetails, caroToolHasAnswers, caroToolReport, caroToolRowDone, caroToolRowsFor, caroToolSheetRows, financialYearEnd, parseCaroToolState } from './caroTool';

describe('CARO Reporting Tool details', () => {
  it('reads the year end from the assignment', () => {
    expect(financialYearEnd('2025-26')).toBe('2026-03-31');
    expect(financialYearEnd('FY 2025-2026')).toBe('2026-03-31');
    expect(financialYearEnd('1999-00')).toBe('2000-03-31');
    for (const bad of ['', null, '2025', '2025-27', 'next year']) expect(financialYearEnd(bad)).toBe('');
  });
  it('links the assignment, setup, firm and signing partner', () => {
    expect(caroToolDetails({
      clientName: ' ABC Ltd ', financialYear: '2025-26',
      setup: { is_standalone: false, udin: null, report_city: 'Pune', report_date: '2026-06-01T00:00:00Z' },
      firm: { firm_name: 'X & Co', firm_registration_no: '000000W' }, partner: null,
    })).toEqual({ company: 'ABC Ltd', fyEnd: '2026-03-31', type: 'Consolidated', firm: 'X & Co', frn: '000000W', partner: '', mno: '', udin: '', place: 'Pune', date: '2026-06-01' });
  });
  it('never treats an unreadable workspace as an empty one', () => {
    expect(parseCaroToolState(null)).toBeNull();
    expect(parseCaroToolState('{}')).toBeNull();
    expect(parseCaroToolState('{"ans":{}}')).toEqual({ ans: {} });
    expect(() => parseCaroToolState('{broken')).toThrow();
    expect(() => parseCaroToolState('[]')).toThrow();
  });
});

describe('CARO Reporting Tool in the audit report', () => {
  const state = {
    meta: { para: '3', type: 'Standalone' },
    ans: { '3(i)(b)': { o: 'NC', notes: 'See WP 4' } },
    report: {
      intro: 'We state that:',
      rows: [
        { id: '3(i)(a)(A)', o: null },
        { id: '3(i)(b)', o: 'NC', text: 'Not verified & <open>.\nDetails are below:', blank: false, cols: ['Asset', 'Rs.'], rows: [['Plant', '5'], ['Land']] },
        { id: '3(i)(c)', o: 'PC', text: 'Title of ________ is disputed.', blank: true, cols: [], rows: [] },
        { id: '3(xxi)', o: 'NA', text: 'Not applicable.', blank: false, cols: [], rows: [] },
      ],
    },
  };
  const report = caroToolReport(state)!;
  const rows = caroToolRowsFor(report, false);

  it('takes 3(xxi) for a consolidated report and the others for a standalone one', () => {
    expect(rows.map((r) => r.id)).toEqual(['3(i)(a)(A)', '3(i)(b)', '3(i)(c)']);
    expect(caroToolRowsFor(report, true).map((r) => r.id)).toEqual(['3(xxi)']);
  });
  it('counts a clause as done only when answered with no blank left', () => {
    expect(rows.map(caroToolRowDone)).toEqual([false, true, false]);
  });
  it('builds the annexure: wording, table, and unanswered clauses marked', () => {
    const html = buildCaroPreviewHtml({ ...caroToolAnnexure(rows), paragraph: report.paragraph, intro: report.intro, annexureLetter: 'C' });
    expect(html).toContain('Annexure - C to');
    expect(html).toContain('Referred to in paragraph 3 under');
    expect(html).toContain('We state that:');
    expect(html).toContain('[3(i)(a)(A) not yet answered]');
    expect(html).toContain('Not verified &amp; &lt;open&gt;.');
    expect(html).toMatch(/<td[^>]*>Land<\/td><td[^>]*><\/td>/);
    expect(html).toMatch(/class="highlight"><strong>\(i\)\(c\)<\/strong>&nbsp;&nbsp;Title of ________/);
  });
  it('has no finished text for a workspace saved without it', () => {
    expect(caroToolReport({ ans: {} })).toBeNull();
    expect(caroToolReport(null)).toBeNull();
    expect(caroToolSheetRows({ ans: {} })).toBeNull();
  });
  it('gives the audit file readable rows with the working note', () => {
    expect(caroToolSheetRows(state)![1]).toEqual({ clause: '3(i)(b)', answer: 'Not complied', wording: 'Not verified & <open>.\nDetails are below:', table: 'Asset | Rs.\nPlant | 5\nLand', working_note: 'See WP 4' });
  });
  it('uses the tool, but keeps the Questionnaire for an assignment answered only there', () => {
    expect(caroToolHasAnswers(state)).toBe(true);
    expect(caroToolHasAnswers({ ans: { '3(v)': { o: null } } })).toBe(false);
    expect(caroSource(false, false)).toBe('tool');
    expect(caroSource(true, true)).toBe('tool');
    expect(caroSource(false, true)).toBe('questionnaire');
  });
});
