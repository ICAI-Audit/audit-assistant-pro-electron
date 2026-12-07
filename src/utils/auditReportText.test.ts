import { describe, expect, it } from 'vitest';
import { AuditReportGenerator, type ReportBlock } from '@/services/auditReportGenerator';
import { buildCaroPreviewHtml, buildIfcPreviewHtml } from '@/utils/auditReportPreviewHtml';
import { buildLegalRegulatorySection } from '@/data/legalRegulatoryWordings';
import { CARO_ROWS } from '@/data/caro2020Clauses';
import { EMPTY_CARO_RESPONSE } from '@/lib/caroReport';

// Invented data only. Snapshots live in __snapshots__/auditReportText.test.ts.snap.
const setupWith = (over: Record<string, unknown> = {}) =>
  ({
    cash_flow_required: true,
    ifc_applicable: true,
    has_branch_auditors: false,
    has_predecessor_auditor: false,
    caro_applicable_status: 'applicable',
    caro_annexure_letter: null,
    ifc_annexure_letter: null,
    predecessor_auditor_name: null,
    predecessor_report_date: null,
    report_city: 'Pune',
    report_date: '2026-09-01',
    udin: '26000000AAAAAA0000',
    ...over,
  }) as never;

const contentWith = (over: Record<string, unknown> = {}) =>
  ({
    opinion_type: 'unqualified',
    has_other_matter: false,
    other_matter_items: [],
    rule_11_g_funds_advanced_status: 'yes',
    ...over,
  }) as never;

const blocksFor = (setupOver: Record<string, unknown> = {}, contentOver: Record<string, unknown> = {}): ReportBlock[] =>
  new AuditReportGenerator({
    setup: setupWith(setupOver),
    content: contentWith(contentOver),
    kams: [],
    clientName: 'Invented Textiles Private Limited',
    financialYearLabel: '31st March 2026',
    firmSettings: { firm_name: 'Invented & Co', firm_registration_no: '000000X' } as never,
    signingPartner: { name: 'A. Invented', membership_number: '000000' } as never,
  }).generateBlocks();

const ifcHtml = (setupOver: Record<string, unknown> = {}) =>
  buildIfcPreviewHtml({
    content: null,
    setup: setupWith(setupOver),
    firmSettings: null,
    signingPartner: null,
    clientName: 'Invented Textiles Private Limited',
    financialYear: '2025-26',
  });

const caroHtml = (extra: Record<string, unknown> = {}) =>
  buildCaroPreviewHtml({
    responses: {} as Record<string, typeof EMPTY_CARO_RESPONSE>,
    rows: CARO_ROWS,
    clientName: 'Invented Textiles Private Limited',
    financialYear: '2025-26',
    signature: ['For Invented & Co', 'Date: 2026-09-01'],
    ...extra,
  });

const textOf = (blocks: ReportBlock[]) =>
  blocks.filter((b): b is Extract<ReportBlock, { kind: 'paragraph' }> => b.kind === 'paragraph');

describe('default-letter documents are unchanged (the "before" proof)', () => {
  it('IFC annexure HTML', () => expect(ifcHtml()).toMatchSnapshot());
  it('CARO annexure HTML', () => expect(caroHtml()).toMatchSnapshot());
  it('main report blocks, no predecessor auditor', () => expect(blocksFor()).toMatchSnapshot());
  it('main report blocks, funds routing modified without details', () =>
    expect(blocksFor({}, { rule_11_g_funds_advanced_status: 'no' })).toMatchSnapshot());
  it('main report blocks, CARO not applicable (before: sentence not highlighted)', () =>
    expect(blocksFor({ caro_applicable_status: 'not_applicable' })).toMatchSnapshot());
  it('main report blocks, other matter chosen with no text', () =>
    expect(blocksFor({}, { has_other_matter: true })).toMatchSnapshot());
});

describe('R6 annexure letters', () => {
  it('IFC title follows ifc_annexure_letter', () => {
    expect(ifcHtml({ ifc_annexure_letter: 'C' })).toContain("ANNEXURE C TO THE INDEPENDENT AUDITOR&#39;S REPORT");
    expect(ifcHtml()).toContain("ANNEXURE B TO THE INDEPENDENT AUDITOR&#39;S REPORT");
  });
  it('CARO title follows annexureLetter', () => {
    expect(caroHtml({ annexureLetter: 'C' })).toContain('Annexure - C to the Auditors&#39; Report');
    expect(caroHtml()).toContain('Annexure - A to the Auditors&#39; Report');
  });
});

describe('R7 predecessor auditor paragraph', () => {
  const find = (blocks: ReportBlock[]) =>
    textOf(blocks).find((b) => b.text.startsWith('The comparative financial information'));
  it('uses the name, the long date and the previous year end', () => {
    const p = find(
      blocksFor({
        has_predecessor_auditor: true,
        predecessor_auditor_name: 'Invented Rao & Co',
        predecessor_report_date: '2025-09-01',
      })
    );
    expect(p?.text).toBe(
      'The comparative financial information of the Company included in these standalone financial statements, are based on the previously issued standalone financial statements for the year ended 31st March 2025, which were audited by Invented Rao & Co, the predecessor auditors, who, vide their report dated 1 September 2025, expressed an unmodified opinion.'
    );
    expect(p?.highlight).toBe('yellow');
  });
  it('keeps the blank line and today\'s words when name and date are missing', () => {
    const p = find(blocksFor({ has_predecessor_auditor: true }));
    expect(p?.text).toBe(
      'The comparative financial information of the Company included in these standalone financial statements, are based on the previously issued standalone financial statements for the year ended 31st March 2025, which were audited by the predecessor auditors who, vide their report dated ______________, expressed an unmodified opinion.'
    );
    expect(p?.highlight).toBe('yellow');
  });
  it('prints the blank line for a malformed date', () => {
    const p = find(blocksFor({ has_predecessor_auditor: true, predecessor_report_date: '01/09/2025' }));
    expect(p?.text).toContain('dated ______________,');
  });
});

describe('R10 wording', () => {
  const legal = (setupOver: Record<string, unknown>, contentOver: Record<string, unknown>) =>
    buildLegalRegulatorySection(setupWith(setupOver), contentWith(contentOver), '31st March 2026', 'unqualified');
  it('numbers the modified funds paragraph iv.', () => {
    const paras = legal({}, { rule_11_g_funds_advanced_status: 'no', rule_11_g_funds_advanced_details: 'Invented details.' });
    expect(paras.some((p) => p.text === '\tiv.\tInvented details.')).toBe(true);
    expect(paras.some((p) => p.text.startsWith('\tv.\tInvented details'))).toBe(false);
  });
  it('spells kindly', () => {
    const t = textOf(blocksFor({}, { has_other_matter: true })).map((b) => b.text).join('\n');
    expect(t).toContain('kindly');
    expect(t).not.toContain('kinldy');
  });
  it('highlights the CARO not-applicable statement and leaves the applicable one plain', () => {
    const na = legal({ caro_applicable_status: 'not_applicable' }, {})[0];
    expect(na.text.startsWith('1.\tAs the Company falls within the class')).toBe(true);
    expect(na.highlight).toBe('yellow');
    const ok = legal({}, {})[0];
    expect(ok.highlight).toBeUndefined();
    expect(Object.keys(ok)).toEqual(['text']);
  });
});

describe('R7 with a bare financial year label', () => {
  it('also reads "2025-26" as the current year', () => {
    const blocks = new AuditReportGenerator({
      setup: setupWith({ has_predecessor_auditor: true }),
      content: contentWith(),
      kams: [],
      clientName: 'Invented Textiles Private Limited',
      financialYearLabel: '2025-26',
    }).generateBlocks();
    expect(textOf(blocks).some((b) => b.text.includes('for the year ended 31st March 2025, which'))).toBe(true);
  });
});
