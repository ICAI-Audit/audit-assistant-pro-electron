import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { constitutionForImport, findImportDuplicates, reviewImportRows } from './clientImport';
import { IDENTITY_MESSAGES as M } from '@/shared/clientIdentity';

const row = (name: string, pan: string | null, cin: string | null = null, llpin: string | null = null) => ({ name, pan, cin, llpin });

describe('reviewImportRows', () => {
  const rows = [
    row('Good company', 'abcce1234f', 'u12345mh2020plc123456'),
    row('Good LLP', 'ABCFE1234F', null, 'aaa1234'),
    row('Combined column', 'ABCFE1235F', 'AAB 4321'),
    row('No PAN', null, 'U12345MH2020PLC123456'),
    row('Bad PAN', 'ABC123'),
    row('Bad CIN', 'ABCCE1236F', 'U123'),
    row('Bad LLPIN', 'ABCFE1237F', null, 'AAA-12'),
  ];
  const review = reviewImportRows(rows);

  it('imports every row with a valid PAN, numbers in their saved form', () => {
    expect(review.accepted.map((r) => [r.name, r.pan, r.cin])).toEqual([
      ['Good company', 'ABCCE1234F', 'U12345MH2020PLC123456'],
      ['Good LLP', 'ABCFE1234F', 'AAA-1234'],
      ['Combined column', 'ABCFE1235F', 'AAB-4321'],
      ['Bad CIN', 'ABCCE1236F', 'U123'],
      ['Bad LLPIN', 'ABCFE1237F', 'AAA-12'],
    ]);
  });
  it('rejects rows without a valid PAN, each with its reason and sheet row', () => {
    expect(review.rejected.map((r) => [r.row, r.name, r.reason])).toEqual([[5, 'No PAN', M.panRequired], [6, 'Bad PAN', M.panInvalid]]);
  });
  it('reports a doubtful CIN or LLPIN without blocking', () => {
    expect(review.notes.map((n) => [n.name, n.reason, n.llpin])).toEqual([['Bad CIN', M.cinInvalid, false], ['Bad LLPIN', M.llpinInvalid, true]]);
  });
  it('keeps the sheet row numbers of a real workbook', () => {
    const sheet = XLSX.utils.json_to_sheet([{ PAN: '' }, { PAN: 'ABCCE1234F' }]);
    const parsed = XLSX.utils.sheet_to_json<Record<string, unknown> & { __rowNum__: number }>(sheet);
    expect(parsed.at(-1)?.__rowNum__).toBe(2);
  });
});

describe('constitutionForImport (T-146)', () => {
  it('reads the sheet column first', () => {
    expect(constitutionForImport({ constitution: 'Partnership Firm', pan: 'ABCCE1234F' })).toEqual({ value: 'partnership', source: 'sheet' });
    expect(constitutionForImport({ constitution: 'Private Limited Company' }).value).toBe('private_limited_company');
    expect(constitutionForImport({ constitution: 'LLP' }).value).toBe('llp');
  });
  it('works it out from the LLPIN, the CIN or the PAN when the column is blank', () => {
    expect(constitutionForImport({ cin: 'AAA-1234', pan: 'ABCFE1234F' })).toEqual({ value: 'llp', source: 'worked out' });
    expect(constitutionForImport({ cin: 'U12345MH2020PLC123456' }).value).toBe('company');
    expect(constitutionForImport({ pan: 'ABCFE1234F' }).value).toBe('partnership');
    expect(constitutionForImport({ pan: 'ABCPE1234F' }).value).toBe('proprietorship');
    expect(constitutionForImport({ pan: 'ABCHE1234F' }).value).toBe('huf');
  });
  it('falls back to Company as a guess', () => {
    expect(constitutionForImport({ pan: 'ABCXE1234F' })).toEqual({ value: 'company', source: 'guess' });
  });
});

describe('findImportDuplicates (T-146)', () => {
  const existing = [
    { id: '1', name: 'Alpha Private Limited', pan: 'AAACA1111A', cin: null, status: 'active' },
    { id: '2', name: 'Old Client', pan: 'AAACO2222B', cin: 'U12345MH2020PLC123456', status: 'inactive' },
  ];
  it('skips rows that are already clients, inactive ones included', () => {
    const rows = [
      { name: 'Alpha Pvt Ltd', pan: 'AAACZ9999Z', cin: null },
      { name: 'Renamed', pan: 'AAACO2222B', cin: null },
      { name: 'New One', pan: 'AAACN3333C', cin: null },
    ];
    const d = findImportDuplicates(rows, existing);
    expect(d.map((x) => x.index)).toEqual([0, 1]);
    expect(d[0].reason).toContain('same name');
    expect(d[1].reason).toContain('inactive');
  });
  it('skips a row that repeats an earlier row of the same sheet', () => {
    const rows = [
      { row: 2, name: 'New One', pan: 'AAACN3333C', cin: null },
      { row: 3, name: 'New One Again', pan: 'AAACN3333C', cin: null },
    ];
    expect(findImportDuplicates(rows, [])).toEqual([{ index: 1, row: 3, name: 'New One Again', reason: 'repeats row 2 of this sheet' }]);
  });
});
