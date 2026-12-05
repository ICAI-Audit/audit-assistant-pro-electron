import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_ACCEPT,
  attachButtonText,
  attachDialogTitle,
  fileSizeText,
  fileTypeLabel,
  percentDone,
  rowProgress,
} from './auditExecutionView';
import { completionTotals, statusTotals, type SectionMetrics } from './auditExecutionRules';

const metrics = (statusCounts: Record<string, number>): SectionMetrics => {
  const total = Object.values(statusCounts).reduce((sum, n) => sum + n, 0);
  return { total, complete: statusCounts.complete ?? 0, statusCounts, filteredCount: total };
};

describe('audit execution summary strip', () => {
  it('counts boxes per status over the line items that apply', () => {
    const map = {
      ppe: metrics({ 'not-commenced': 2, 'in-progress': 1, review: 1, complete: 1 }),
      cwip: metrics({ 'not-commenced': 5 }),
      inv: metrics({ complete: 4, 'not-commenced': 1 }),
    };
    const sections = [
      { id: 'ppe', is_applicable: 1 },
      { id: 'cwip', is_applicable: 0 },
      { id: 'inv', is_applicable: true },
    ];
    const totals = statusTotals(map, sections);
    expect(totals).toEqual({ 'not-commenced': 3, 'in-progress': 1, review: 1, complete: 5 });
    // The four counts add up to the progress total.
    const sum = Object.values(totals).reduce((a, b) => a + b, 0);
    expect(sum).toBe(completionTotals(map, sections).total);
  });

  it('counts an unknown status as not commenced and leaves out N/A given as false or "0"', () => {
    const map = { a: metrics({ draft: 2, complete: 1 }), b: metrics({ complete: 3 }), c: metrics({ review: 2 }) };
    expect(statusTotals(map, [{ id: 'a' }, { id: 'b', is_applicable: false }, { id: 'c', is_applicable: '0' }])).toEqual({
      'not-commenced': 2,
      'in-progress': 0,
      review: 0,
      complete: 1,
    });
    expect(statusTotals({}, [])).toEqual({ 'not-commenced': 0, 'in-progress': 0, review: 0, complete: 0 });
  });

  it('gives a whole per cent, 0 with no boxes', () => {
    expect(percentDone(12, 115)).toBe(10);
    expect(percentDone(0, 0)).toBe(0);
    expect(percentDone(5, 5)).toBe(100);
    expect(percentDone(7, 5)).toBe(100);
  });
});

describe('audit execution line-item row', () => {
  it('shows "Not applicable" without a count', () => {
    expect(rowProgress({ complete: 0, total: 5 }, false)).toEqual({ kind: 'not-applicable' });
    expect(rowProgress(undefined, false)).toEqual({ kind: 'not-applicable' });
  });

  it('shows "Done" when every box is complete', () => {
    expect(rowProgress({ complete: 5, total: 5 }, true)).toEqual({ kind: 'done' });
  });

  it('shows "n of m" with a bar otherwise, and nothing before the counts are known', () => {
    expect(rowProgress({ complete: 2, total: 5 }, true)).toEqual({ kind: 'count', text: '2 of 5', percent: 40 });
    expect(rowProgress({ complete: 0, total: 0 }, true)).toEqual({ kind: 'count', text: '0 of 0', percent: 0 });
    expect(rowProgress(undefined, true)).toBeNull();
  });
});

describe('audit execution attach dialog', () => {
  it('writes sizes in KB and MB with one decimal', () => {
    expect(fileSizeText(0)).toBe('0 B');
    expect(fileSizeText(512)).toBe('512 B');
    expect(fileSizeText(45056)).toBe('44 KB');
    expect(fileSizeText(1203405)).toBe('1.1 MB');
    expect(fileSizeText(230809)).toBe('225.4 KB');
    expect(fileSizeText(1048575)).toBe('1 MB');
    expect(fileSizeText(5 * 1024 * 1024 * 1024)).toBe('5 GB');
    expect(fileSizeText(undefined)).toBe('');
    expect(fileSizeText(-1)).toBe('');
  });

  it('names the file type plainly', () => {
    expect(fileTypeLabel('Fixed asset register FY 2025-26.xlsx')).toBe('Excel');
    expect(fileTypeLabel('Board resolution.PDF')).toBe('PDF');
    expect(fileTypeLabel('Note.docx')).toBe('Word');
    expect(fileTypeLabel('Stock photo.jpeg')).toBe('Picture');
    expect(fileTypeLabel('archive.zip')).toBe('ZIP');
    expect(fileTypeLabel('README')).toBe('File');
    expect(fileTypeLabel('Debtors ageing', 'evidence/abc/Debtors ageing 31-03-2026.xlsx')).toBe('Excel');
    expect(fileTypeLabel(undefined, null)).toBe('File');
    expect(fileTypeLabel('Ageing 31.03.2026', 'vault/ageing.pdf')).toBe('PDF');
  });

  it('suggests the usual kinds in the file picker (nothing is refused: review I-1)', () => {
    expect(EVIDENCE_ACCEPT).toBe('.pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg');
  });

  it('names the target in the title and the count on the button', () => {
    expect(attachDialogTitle('Procedure')).toBe('Attach evidence to “Procedure”');
    expect(attachDialogTitle('  ')).toBe('Attach evidence');
    expect(attachDialogTitle(null)).toBe('Attach evidence');
    expect(attachButtonText(0)).toBe('Attach');
    expect(attachButtonText(1)).toBe('Attach 1 file');
    expect(attachButtonText(2)).toBe('Attach 2 files');
  });
});
