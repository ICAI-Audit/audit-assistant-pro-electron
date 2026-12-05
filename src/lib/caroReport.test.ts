import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { CARO_CLAUSES, CARO_ROWS } from '@/data/caro2020Clauses';
import { buildCaroDefaultsWorkbook, CARO_SHEET, parseCaroDefaultsWorkbook } from '@/lib/caroDefaultsWorkbook';
import { amountFromText, inUnit } from '@/lib/fsgFigures';
import { latestVersion } from '@/modules/fsg/utils/engagementFigurePick.js';
import {
  applicableCaroRows, caroAnnexureBody, caroEvidencePlace, caroResponseFromRow, caroResponseIds, caroRowForSave, caroStatus, caroWorkpaperRef,
  EMPTY_CARO_DEFAULT, EMPTY_CARO_RESPONSE, withAnswer,
} from '@/lib/caroReport';

const d = (over: object) => ({ ...EMPTY_CARO_DEFAULT, ...over });
const buffer = async (edit: (ws: ExcelJS.Worksheet) => void) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await buildCaroDefaultsWorkbook());
  edit(wb.getWorksheet(CARO_SHEET) as ExcelJS.Worksheet);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
};

describe('CARO 2020 rows', () => {
  it('has the 21 clauses in 51 rows with unique keys', () => {
    expect(CARO_CLAUSES).toHaveLength(21);
    expect(CARO_ROWS).toHaveLength(51);
    expect(new Set(CARO_ROWS.map((r) => r.id)).size).toBe(51);
  });
  it('shows only clause (xxi) for consolidated statements and none when not applicable', () => {
    expect(applicableCaroRows('cfs_only_xxi').map((r) => r.id)).toEqual(['3(xxi)']);
    expect(applicableCaroRows('not_applicable')).toEqual([]);
  });
});

describe('CARO answers', () => {
  it('never supplies wording of its own', () => {
    expect(withAnswer(EMPTY_CARO_RESPONSE, '3(iv)', 'yes', {}, {}).remark).toBe('');
  });
  it("uses the auditee's default before the user's", () => {
    const user = { '3(iv)': d({ yes: 'mine' }) };
    expect(withAnswer(EMPTY_CARO_RESPONSE, '3(iv)', 'yes', {}, user).remark).toBe('<p>mine</p>');
    expect(withAnswer(EMPTY_CARO_RESPONSE, '3(iv)', 'yes', { '3(iv)': d({ yes: 'theirs' }) }, user).remark).toBe('<p>theirs</p>');
  });
  it('swaps an untouched default but keeps typed words', () => {
    const user = { '3(iv)': d({ yes: 'y text', no: 'n text' }) };
    const first = withAnswer(EMPTY_CARO_RESPONSE, '3(iv)', 'yes', {}, user);
    expect(withAnswer(first, '3(iv)', 'no', {}, user).remark).toBe('<p>n text</p>');
    expect(withAnswer({ ...first, remark: '<p>typed</p>' }, '3(iv)', 'no', {}, user).remark).toBe('<p>typed</p>');
  });
  it('saves and reads back, unchanged', () => {
    const r = { answer: 'na' as const, remark: '<p>ok</p>' };
    const row = caroRowForSave(r);
    expect(row.is_applicable).toBe(0);
    expect(row.status).toBe('completed');
    expect(row.conclusion_text).toBe('<p>ok</p>');
    expect(JSON.parse(row.answers)).toEqual({ answer: 'na' });
    expect(caroResponseFromRow(row)).toEqual({ answer: 'na', remark: '<p>ok</p>' });
  });
  it('reads a row saved by an earlier build with a working-paper list, and does not write the list again', () => {
    const old = { answers: '{"answer":"yes","wp_refs":["f1","f2"]}', conclusion_text: '<p>Kept.</p>' };
    const read = caroResponseFromRow(old);
    expect(read).toEqual({ answer: 'yes', remark: '<p>Kept.</p>' });
    expect(caroRowForSave(read).answers).not.toContain('wp_refs');
    expect(caroResponseFromRow({ answers: '{not json', conclusion_text: null })).toEqual(EMPTY_CARO_RESPONSE);
    expect(caroResponseFromRow({ answers: null })).toEqual(EMPTY_CARO_RESPONSE);
  });
  it('is done only with both an answer and a remark', () => {
    expect(caroStatus({ ...EMPTY_CARO_RESPONSE, answer: 'yes' })).toBe('in_progress');
    expect(caroStatus({ ...EMPTY_CARO_RESPONSE, remark: '<p></p>' })).toBe('not_started');
  });
  it('prints answered rows in the order of the Order', () => {
    const html = caroAnnexureBody(CARO_ROWS, {
      '3(ii)(a)': { answer: 'yes', remark: '<p>second</p>' },
      '3(i)(a)(A)': { answer: 'yes', remark: '<p>first</p>' },
    });
    expect(html).toBe('<p><strong>(i)(a)(A)</strong>&nbsp;&nbsp;first</p><p><strong>(ii)(a)</strong>&nbsp;&nbsp;second</p>');
  });
});

describe('CARO working papers (Evidence Vault links)', () => {
  it('links to the saved row of the answer, and to nothing before it is saved', () => {
    expect(caroEvidencePlace('a1b2')).toEqual({ kind: 'caro-clause', id: 'a1b2' });
    expect(caroEvidencePlace(undefined)).toBeNull();
    expect(caroEvidencePlace('')).toBeNull();
  });
  it('keeps the reference files uploaded from a row had before', () => {
    expect(caroWorkpaperRef('3(i)(a)(A)')).toBe('CARO 3(i)(a)(A)');
  });
  it('maps each clause to its saved row id, skipping rows without both', () => {
    expect(caroResponseIds([
      { id: 'r1', clause_id: '3(i)(a)(A)' }, { id: 'r2', clause_id: '3(xxi)' }, { id: '', clause_id: '3(iv)' }, { clause_id: '3(v)' },
    ])).toEqual({ '3(i)(a)(A)': 'r1', '3(xxi)': 'r2' });
    expect(caroResponseIds(null)).toEqual({});
    expect(caroResponseIds([null as unknown as { id: string }])).toEqual({});
  });
});

describe('CARO tables', () => {
  it('prints a table with lines, inside the page', () => {
    const html = caroAnnexureBody(CARO_ROWS, {
      '3(iv)': { answer: 'no', remark: '<table style="min-width:9px"><colgroup><col></colgroup><tbody><tr><td><p>x</p></td></tr></tbody></table><p>y</p>' },
    });
    expect(html).toContain('table-layout:fixed');
    expect(html).toContain('border:1px solid');
    expect(html).toContain('font-size:9pt">x</p>');
    expect(html).toContain('<p>y</p>');
    expect(html).not.toContain('colgroup');
  });
});

describe('CARO defaults Excel', () => {
  it('is blank and refuses an empty upload', async () => {
    expect((await parseCaroDefaultsWorkbook(await buildCaroDefaultsWorkbook())).errors).toHaveLength(1);
  });
  it('round-trips the saved answers', async () => {
    const saved = { '3(i)(a)(A)': d({ usual: 'yes', yes: 'Line 1\n\nLine 2' }), '3(xxi)': d({ na: 'Not a group' }) };
    const parsed = await parseCaroDefaultsWorkbook(await buildCaroDefaultsWorkbook(saved));
    expect(parsed).toEqual({ defaults: saved, errors: [] });
  });
  it('reports a wrong answer and an unknown clause', async () => {
    const parsed = await parseCaroDefaultsWorkbook(await buffer((ws) => {
      ws.getCell('C2').value = 'Maybe';
      ws.getCell('A3').value = '3(zz)';
      ws.getCell('D3').value = 'x';
    }));
    expect(parsed.errors).toHaveLength(2);
  });
});

describe('FSG figures', () => {
  it('reads Indian commas and a loss', () => {
    expect(amountFromText('12,34,567')).toBe(1234567);
    expect(amountFromText('-5,000.50')).toBe(-5000.5);
    expect(inUnit(1234567, 100000)).toBe(12.35);
  });
  it('takes the highest version, not the order of the list', () => {
    expect(latestVersion([{ id: 9, tb_version: 1 }, { id: 4, tb_version: 3 }, { id: 8, tb_version: 2 }]).id).toBe(4);
  });
});
