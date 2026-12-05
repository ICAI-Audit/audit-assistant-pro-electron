import { describe, expect, it } from 'vitest';
import { boxCount, boxesDoneText, progressSentence, contextLine, countOf, fileCount, lineItemCount, rowCount, sentenceCaseArea, yearLabel } from './auditExecutionWording';

describe('audit execution wording (T-140 step 3)', () => {
  it('writes counts out, never "(s)" or "(es)"', () => {
    expect(boxCount(0)).toBe('0 boxes');
    expect(boxCount(1)).toBe('1 box');
    expect(boxCount(2)).toBe('2 boxes');
    expect(lineItemCount(1)).toBe('1 line item');
    expect(lineItemCount(24)).toBe('24 line items');
    expect(fileCount(1)).toBe('1 file');
    expect(fileCount(3)).toBe('3 files');
    expect(rowCount(2)).toBe('2 rows');
    expect(countOf(1, 'person', 'people')).toBe('1 person');
    expect(countOf(5, 'person', 'people')).toBe('5 people');
  });

  it('gives the line-item progress as "n of m boxes done"', () => {
    expect(boxesDoneText(3, 5)).toBe('3 of 5 boxes done');
    expect(boxesDoneText(0, 1)).toBe('0 of 1 box done');
    expect(boxesDoneText(0, 0)).toBe('0 of 0 boxes done');
  });

  it('gives the execution progress as one sentence', () => {
    expect(progressSentence(38, 120, 32)).toBe('38 of 120 boxes done · 82 remaining · 32%');
    expect(progressSentence(0, 1, 0)).toBe('0 of 1 box done · 1 remaining · 0%');
    expect(progressSentence(0, 0, 0)).toBe('0 of 0 boxes done · 0 remaining · 0%');
  });

  it('puts the area in sentence case', () => {
    expect(sentenceCaseArea('Statutory Audit')).toBe('Statutory audit');
    expect(sentenceCaseArea('statutory audit')).toBe('Statutory audit');
    expect(sentenceCaseArea('tax')).toBe('Tax');
    expect(sentenceCaseArea('internal_audit')).toBe('Internal audit');
    expect(sentenceCaseArea('TAX AUDIT')).toBe('Tax audit');
    expect(sentenceCaseArea('GST Audit')).toBe('GST audit');
    expect(sentenceCaseArea('  ')).toBe('');
    expect(sentenceCaseArea(null)).toBe('');
  });

  it('shows the year with FY once', () => {
    expect(yearLabel('2026-27')).toBe('FY 2026-27');
    expect(yearLabel('FY 2026-27')).toBe('FY 2026-27');
    expect(yearLabel('N/A')).toBe('');
    expect(yearLabel(undefined)).toBe('');
  });

  it('joins the context line and leaves blanks out', () => {
    expect(contextLine(['IOC', 'FY 2026-27', 'Statutory audit'])).toBe('IOC · FY 2026-27 · Statutory audit');
    expect(contextLine(['IOC', '', null, 'Tax'])).toBe('IOC · Tax');
  });
});
