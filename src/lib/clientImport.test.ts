import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { reviewImportRows } from './clientImport';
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
