import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { AUDIT_FILE_SECTIONS, buildAuditFile, uniqueName, wordDocument, type AuditFileSource } from './buildAuditFile';

const engagement = { id: 'e1', name: 'Synthetic audit', client_name: 'Synthetic / Client', financial_year: '2025-26' };
const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 1, 2, 255]);

const tables: Record<string, Array<Record<string, unknown>>> = {
  evidence_files: [
    { id: 'f1', engagement_id: 'e1', name: 'Bank confirmation', file_path: 'e1/a.pdf', uploaded_by: 'u1', created_at: '2026-04-02T10:15:00Z', locked: 1, file_size: 8 },
    { id: 'f2', engagement_id: 'e1', name: 'Missing.xlsx', file_path: 'e1/gone.xlsx', uploaded_by: 'u1', created_at: '2026-04-03T10:15:00Z', locked: 0, file_size: 1 },
  ],
  materiality_risk_assessment: [{ id: 'm1', engagement_id: 'e1', materiality_state: '{"omAmount":1234567.5,"benchmark":"Revenue","date":"2026-03-31"}', risk_state: '{}' }],
  audit_report_documents: [{ id: 'd1', engagement_id: 'e1', section_name: 'audit_report_main_preview', section_title: 'Main report', content_html: '<p><strong>Opinion</strong></p>' }],
};

const source: AuditFileSource = {
  rows: async (table, column, values) => (tables[table] || []).filter((row) => values.includes(String(row[column]))),
  file: async (path) => {
    if (path === 'e1/gone.xlsx') throw new Error('File not found');
    return bytes;
  },
};

const build = (sections: string[]) => buildAuditFile(
  { engagement, sections, names: { u1: 'Asha Sample' }, exportedBy: 'Asha Sample', now: new Date('2026-04-30T09:00:00Z') },
  source,
);

const sheetOf = async (zip: JSZip, path: string, sheet: string) => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await zip.file(path)!.async('arraybuffer'));
  return book.getWorksheet(sheet)!;
};

describe('audit file export', () => {
  it('holds only the chosen sections, with original files unchanged and unreadable ones listed', async () => {
    const result = await build(['evidence']);
    const zip = await JSZip.loadAsync(result.zip);
    const folder = '01 Evidence files and their sign-off trail';
    expect(Object.keys(zip.files).filter((name) => /^\d\d /.test(name)).every((name) => name.startsWith(folder) || name === '00 Index.xlsx')).toBe(true);
    expect([...await zip.file(`${folder}/Files/Bank confirmation.pdf`)!.async('uint8array')]).toEqual([...bytes]);
    expect(result.missing).toHaveLength(1);
    expect(result.missing[0]).toMatch(/Missing\.xlsx/);
    expect(result.filename).toBe('Audit file - Synthetic _ Client - 2025-26 - 2026-04-30.zip');

    const register = await sheetOf(zip, `${folder}/Evidence files and their sign-off trail.xlsx`, 'Evidence register');
    const header = register.getRow(1).values as string[];
    const cell = (name: string) => register.getRow(2).getCell(header.indexOf(name));
    expect(cell('Uploaded by').value).toBe('Asha Sample');
    expect(cell('Created at').value).toBeInstanceOf(Date);
    expect(cell('Locked').value).toBe('Yes');
    expect(cell('File size').value).toBe(8);
  });

  it('opens saved structures into rows, keeping numbers as numbers and dates as dates', async () => {
    const zip = await JSZip.loadAsync((await build(['planning'])).zip);
    const label = 'Compliance applicability, materiality and risk assessment';
    const sheet = await sheetOf(zip, `01 ${label}/${label}.xlsx`, 'Materiality and risk');
    const found: Record<string, unknown> = {};
    sheet.eachRow((row) => { found[String(row.getCell(1).value)] = row.getCell(2).value; });
    expect(found['Materiality state › Om Amount']).toBe(1234567.5);
    expect(found['Materiality state › Date']).toBeInstanceOf(Date);
  });

  it('writes misstatements and the checklist as tables like the screens', async () => {
    tables.engagement_records = [
      { id: 'r1', engagement_id: 'e1', record_type: 'misstatement', record_key: 'k1', content_json: '{"description":"Cut-off","fsArea":"Revenue","type":"factual","amount":125000,"adjusted":false}', updated_by: 'u1' },
      { id: 'r2', engagement_id: 'e1', record_type: 'completion_item', record_key: 'eqr', content_json: '{"status":"na"}', updated_by: 'u1' },
    ];
    const zip = await JSZip.loadAsync((await build(['completion'])).zip);
    const label = 'Misstatements and completion checklist';
    const misstatements = await sheetOf(zip, `01 ${label}/${label}.xlsx`, 'Misstatements');
    expect(misstatements.getRow(1).values).toEqual(expect.arrayContaining(['Description', 'Amount', 'Status']));
    expect(misstatements.getRow(2).getCell(4).value).toBe(125000);
    const checklist = await sheetOf(zip, `01 ${label}/${label}.xlsx`, 'Completion checklist');
    expect(checklist.rowCount).toBe(12);
    expect(checklist.getRow(12).getCell(3).value).toBe('Not applicable');
    delete tables.engagement_records;
  });

  it('keeps formatted documents as Word files and drops scripts', async () => {
    const zip = await JSZip.loadAsync((await build(['report'])).zip);
    const doc = await zip.file('01 Audit report, key audit matters, CARO and IFC/Documents/Main report.doc')!.async('string');
    expect(doc).toContain('<strong>Opinion</strong>');
    expect(wordDocument('x', '<p onclick="a()">y</p><script>b()</script>')).not.toMatch(/onclick|<script/);
  });

  it('builds every section even when nothing is recorded', async () => {
    const result = await build(AUDIT_FILE_SECTIONS.map((section) => section.id));
    const zip = await JSZip.loadAsync(result.zip);
    expect(Object.keys(zip.files).filter((name) => name.endsWith('.xlsx') && name.includes('/'))).toHaveLength(AUDIT_FILE_SECTIONS.length);
  });

  it('lists where each file is attached, every module and store, in words from the service (T-141, fix round 6)', async () => {
    const folder = '01 Evidence files and their sign-off trail';
    const placesOf = async (withUses: AuditFileSource) => {
      const zip = await JSZip.loadAsync((await buildAuditFile(
        { engagement, sections: ['evidence'], names: { u1: 'Asha Sample' }, exportedBy: 'Asha Sample', now: new Date('2026-04-30T09:00:00Z') },
        withUses,
      )).zip);
      const sheet = await sheetOf(zip, `${folder}/Evidence files and their sign-off trail.xlsx`, 'Where files are attached');
      const header = sheet.getRow(1).values as string[];
      expect(header).not.toContain('Place kind');
      expect(header).not.toContain('Place id');
      const rows: string[][] = [];
      for (let n = 2; n <= sheet.rowCount; n += 1) {
        rows.push(['File name', 'Module', 'Place'].map((name) => String(sheet.getRow(n).getCell(header.indexOf(name)).value ?? '')));
      }
      return rows;
    };
    // Every kind the service names, Tax Audit's and a kind this export has never heard of included; a file of another
    // assignment (fx) is never listed.
    const uses = async (engagementId: string) => (engagementId === 'e1'
      ? {
        f1: [
          { kind: 'caro-clause', id: 'cr1', module: 'Audit Report', label: 'CARO 2020 · Clause 3(i)(a)(A)' },
          { kind: 'tax-clause', id: 'r21', module: 'Tax Audit', label: 'Clause 21' },
          { kind: 'some-new-kind', id: 'x1', module: 'Misstatements', label: 'Cut-off error' },
        ],
        f2: [{ kind: 'ae-box', id: 'b1', module: 'Audit Execution', label: 'Trade receivables · Test of details' }],
        fx: [{ kind: 'caro-clause', id: 'cr9', module: 'Audit Report', label: 'Another' }],
      }
      : {});
    expect(await placesOf({ ...source, uses })).toEqual([
      ['Bank confirmation', 'Audit Report', 'CARO 2020 · Clause 3(i)(a)(A)'],
      ['Bank confirmation', 'Tax Audit', 'Clause 21'],
      ['Bank confirmation', 'Misstatements', 'Cut-off error'],
      ['Missing.xlsx', 'Audit Execution', 'Trade receivables · Test of details'],
    ]);
    // When the uses could not be read, the sheet says so in words, never a raw kind or id.
    expect(await placesOf({ ...source, uses: async () => null })).toEqual([
      ['Where the files are attached could not be read. Export again to include it.', '', ''],
    ]);
  });

  it('names the tax audit clause and the file of each clause evidence link, not their ids (fix round 6)', async () => {
    tables.tax_audit_engagements = [{ id: 'ta1', engagement_id: 'e1' }];
    tables.tax_audit_clause_responses = [{ id: 'r21', tax_audit_id: 'ta1', clause_no: '21', clause_key: 'clause_21' }];
    tables.tax_audit_clause_evidence = [
      { id: 'k1', tax_audit_id: 'ta1', clause_response_id: 'r21', clause_key: 'clause_21', evidence_file_id: 'f1', workpaper_ref: 'TA-3CD-21', linked_by: 'u1' },
    ];
    try {
      const zip = await JSZip.loadAsync((await buildAuditFile(
        { engagement, sections: ['tax'], names: { u1: 'Asha Sample' }, exportedBy: 'Asha Sample', now: new Date('2026-04-30T09:00:00Z') },
        { ...source, uses: async () => null },
      )).zip);
      const sheet = await sheetOf(zip, '01 Tax audit/Tax audit.xlsx', 'Clause evidence links');
      const header = sheet.getRow(1).values as string[];
      const cell = (name: string) => sheet.getRow(2).getCell(header.indexOf(name)).value;
      expect(header).not.toContain('Clause response id');
      expect(header).not.toContain('Evidence file id');
      expect([cell('Clause'), cell('File name'), cell('Workpaper ref'), cell('Linked by')]).toEqual(['Clause 21', 'Bank confirmation', 'TA-3CD-21', 'Asha Sample']);
    } finally {
      delete tables.tax_audit_engagements;
      delete tables.tax_audit_clause_responses;
      delete tables.tax_audit_clause_evidence;
    }
  });

  it('never overwrites a file of the same name', () => {
    const used = new Set<string>();
    expect([uniqueName(used, 'a.pdf'), uniqueName(used, 'A.pdf'), uniqueName(used, 'a.pdf')]).toEqual(['a.pdf', 'A (2).pdf', 'a (3).pdf']);
  });
});
