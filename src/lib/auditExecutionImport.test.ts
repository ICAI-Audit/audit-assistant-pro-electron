import { describe, expect, it } from 'vitest';
import {
  ambiguousRowsMessage,
  importTargetFor,
  assignNewOrders,
  cellText,
  classifyImportWrite,
  exportText,
  holdsContent,
  htmlToPlainText,
  importResultMessage,
  isBlankHtml,
  isXlsxFileName,
  numberText,
  plainTextToHtml,
  replaceQuestion,
  sameText,
} from './auditExecutionImport';
import { sameAsSaved } from './auditExecutionDrafts';

describe('isXlsxFileName', () => {
  it('accepts only .xlsx', () => {
    expect(isXlsxFileName('Execution import.xlsx')).toBe(true);
    expect(isXlsxFileName('OLD.XLSX')).toBe(true);
    expect(isXlsxFileName('old.xls')).toBe(false);
    expect(isXlsxFileName('notes.csv')).toBe(false);
  });
});

describe('cellText', () => {
  it('gives plain values as text', () => {
    expect(cellText(null)).toBe('');
    expect(cellText(undefined)).toBe('');
    expect(cellText('Stock count')).toBe('Stock count');
    expect(cellText(1250.5)).toBe('1250.5');
    expect(cellText(true)).toBe('true');
    expect(cellText(new Date(Date.UTC(2025, 2, 31)))).toBe('31/03/2025');
  });

  it('gives the text of rich text, hyperlink and formula cells, never [object Object]', () => {
    expect(cellText({ richText: [{ text: 'Bold ' , font: { bold: true } }, { text: 'and plain' }] })).toBe('Bold and plain');
    expect(cellText({ text: 'Vault link', hyperlink: 'https://example.invalid' })).toBe('Vault link');
    expect(cellText({ text: { richText: [{ text: 'Rich link' }] }, hyperlink: 'x' })).toBe('Rich link');
    expect(cellText({ formula: 'A1+B1', result: 42 })).toBe('42');
    expect(cellText({ sharedFormula: 'A1', result: 'Done' })).toBe('Done');
    expect(cellText({ formula: 'A1' })).toBe('');
    expect(cellText({ error: '#N/A' })).toBe('#N/A');
    expect(cellText({ something: 'else' })).toBe('');
  });
});

describe('plainTextToHtml', () => {
  it('escapes text that looks like HTML', () => {
    expect(plainTextToHtml('<b> x </b> & <img src=x onerror=alert(1)>')).toBe(
      '<div>&lt;b&gt; x &lt;/b&gt; &amp; &lt;img src=x onerror=alert(1)&gt;</div>'
    );
  });

  it('keeps lines, including blank ones', () => {
    expect(plainTextToHtml('Line one\r\n\nLine two')).toBe('<div>Line one</div><div><br></div><div>Line two</div>');
  });
});

describe('htmlToPlainText and sameText', () => {
  it('reads saved HTML as text', () => {
    expect(htmlToPlainText('<div>R&amp;D</div><div>a&lt;b&nbsp;c</div>')).toBe('R&D\na<b c');
    expect(htmlToPlainText('x&#65;&#x42;')).toBe('xAB');
  });

  it('reads the editor\'s own line formats', () => {
    // Chrome's contentEditable: first line bare, later lines in <div>, an empty line as <div><br></div>.
    expect(htmlToPlainText('Line one<div>Line two</div><div><br></div><div>Line four</div>')).toBe('Line one\nLine two\n\nLine four');
    expect(htmlToPlainText('a<br>b')).toBe('a\nb');
    expect(htmlToPlainText('<p>x</p><p>y</p>')).toBe('x\ny');
    expect(htmlToPlainText('<div>a</div>tail')).toBe('a\ntail');
  });

  it('says how many line items and boxes an import added', () => {
    expect(importResultMessage({ written: 2, failed: 0, sectionsAdded: 1, boxesAdded: 3 }).text).toBe(
      'Import finished. Text written in 2 boxes. 1 new line item added. 3 new boxes added.'
    );
    expect(importResultMessage({ written: 0, failed: 0, boxesAdded: 1 }).text).toBe('Import finished. 1 new box added.');
    expect(importResultMessage({ written: 0, failed: 0 }).text).toBe('Import finished. No box needed changing.');
  });

  it('skips a row whose name two line items share (round 2, A)', () => {
    const sections = [
      { id: 'a', name: 'Inventories' },
      { id: 'b', name: 'inventories' },
      { id: 'c', name: 'Cash' },
      { id: 'd', name: 'Old cash name' },
    ];
    const normalizeName = (name: string) => (name.trim() === 'Old cash name' ? 'Cash' : name.trim());
    expect(importTargetFor('Inventories', sections, normalizeName)).toEqual({ kind: 'ambiguous', count: 2 });
    expect(importTargetFor('Cash', sections, normalizeName)).toEqual({ kind: 'ambiguous', count: 2 });
    expect(importTargetFor('Grants', sections, normalizeName)).toEqual({ kind: 'new' });
    expect(importTargetFor('cash', [{ id: 'c', name: 'Cash' }], normalizeName)).toEqual({ kind: 'existing', sectionId: 'c' });
    expect(ambiguousRowsMessage([{ name: 'Inventories', rows: 2, count: 2 }])).toBe(
      '2 rows skipped: two line items are named Inventories. Rename one, then import again.'
    );
  });

  it('exports a pasted list without a blank first line (T-140 step 2)', () => {
    expect(exportText('<ul><li>Cash</li><li>Bank</li></ul>')).toBe('Cash\nBank');
    expect(exportText('<meta charset="utf-8"><ol><li>One</li><li>Two</li></ol>')).toBe('One\nTwo');
    expect(exportText('<span></span><div>First</div><div>Second</div>')).toBe('First\nSecond');
    expect(exportText('Intro<ul><li>Item</li></ul>')).toBe('Intro\nItem');
  });

  it('compares imported text with saved text, ignoring spacing and markup', () => {
    expect(sameText(plainTextToHtml('Line one\nLine two'), 'Line one\nLine two')).toBe(true);
    expect(sameText('<b>Checked</b> stock', 'Checked stock')).toBe(true);
    expect(sameText('Checked stock', 'Checked cash')).toBe(false);
  });
});

describe('classifyImportWrite', () => {
  it('never lets a blank cell overwrite text', () => {
    expect(classifyImportWrite({ savedContent: 'Existing work', importedText: '   ', hasDraft: false })).toBe('skip-blank');
    expect(classifyImportWrite({ savedContent: 'Existing work', importedText: '', hasDraft: true })).toBe('skip-blank');
  });

  it('writes into an empty box without asking', () => {
    expect(classifyImportWrite({ savedContent: '', importedText: 'New', hasDraft: false })).toBe('write');
    expect(classifyImportWrite({ savedContent: null, importedText: 'New', hasDraft: false })).toBe('write');
    expect(classifyImportWrite({ savedContent: '<div><br></div>', importedText: 'New', hasDraft: false })).toBe('write');
  });

  it('treats the legacy "0" and a blank editor as empty, and an image as content', () => {
    expect(classifyImportWrite({ savedContent: '0', importedText: 'New', hasDraft: false })).toBe('write');
    expect(classifyImportWrite({ savedContent: ' 0 ', importedText: 'New', hasDraft: false })).toBe('write');
    expect(classifyImportWrite({ savedContent: '<br>', importedText: 'New', hasDraft: false })).toBe('write');
    expect(classifyImportWrite({ savedContent: '<div><img src="data:image/png;base64,AAAA"></div>', importedText: 'New', hasDraft: false })).toBe('replace');
    expect(holdsContent('<img src="x.png">')).toBe(true);
    expect(holdsContent('0')).toBe(false);
  });

  it('skips a box that already holds the same text', () => {
    expect(classifyImportWrite({ savedContent: '<div>Same</div>', importedText: 'Same', hasDraft: false })).toBe('same');
  });

  it('asks before replacing other text or unsaved typed text', () => {
    expect(classifyImportWrite({ savedContent: 'Old', importedText: 'New', hasDraft: false })).toBe('replace');
    expect(classifyImportWrite({ savedContent: '', importedText: 'New', hasDraft: true })).toBe('replace');
    expect(classifyImportWrite({ savedContent: 'Same', importedText: 'Same', hasDraft: true })).toBe('replace');
  });
});

describe('assignNewOrders', () => {
  it('gives distinct, increasing places after the existing line items', () => {
    expect(assignNewOrders([0, 1, 5, 2], 3)).toEqual([6, 7, 8]);
    expect(assignNewOrders([], 2)).toEqual([0, 1]);
    expect(assignNewOrders([3], 0)).toEqual([]);
  });
});

describe('messages', () => {
  it('asks once with the count', () => {
    expect(replaceQuestion(3)).toBe('This will replace the text in 3 boxes. Continue?');
  });

  it('never reports a failure as success', () => {
    expect(importResultMessage({ written: 4, failed: 0 })).toEqual({ ok: true, text: 'Import finished. Text written in 4 boxes.' });
    expect(importResultMessage({ written: 0, failed: 0 })).toEqual({ ok: true, text: 'Import finished. No box needed changing.' });
    const partial = importResultMessage({ written: 3, failed: 2, sectionsFailed: 1 });
    expect(partial.ok).toBe(false);
    expect(partial.text).toBe('Import incomplete. Text written in 3 boxes; 2 boxes could not be saved. 1 new line item could not be added.');
    expect(partial.text).not.toMatch(/success/i);
  });

  it('does not mention failed boxes when only line items failed', () => {
    const onlySections = importResultMessage({ written: 5, failed: 0, sectionsFailed: 2 });
    expect(onlySections).toEqual({ ok: false, text: 'Import incomplete. Text written in 5 boxes. 2 new line items could not be added.' });
    expect(onlySections.text).not.toMatch(/0 box\(es\) could not/);
  });
});

describe('numberText', () => {
  it('rounds formula noise but keeps whole numbers exactly', () => {
    expect(numberText(0.1 + 0.2)).toBe('0.3');
    expect(numberText(1234567.891234567)).toBe('1234567.891');
    expect(numberText(123456789012345)).toBe('123456789012345');
    expect(numberText(-2.5)).toBe('-2.5');
    expect(numberText(Number.NaN)).toBe('');
    expect(cellText({ formula: 'A1*1.1', result: 3.3000000000000003 })).toBe('3.3');
  });
});

describe('isBlankHtml and sameAsSaved', () => {
  it('treats a cleared editor as empty', () => {
    expect(isBlankHtml('<br>')).toBe(true);
    expect(isBlankHtml('<div><br></div>')).toBe(true);
    expect(isBlankHtml('&nbsp;')).toBe(true);
    expect(isBlankHtml('<img src="x.png">')).toBe(false);
    expect(sameAsSaved('<br>', '', isBlankHtml)).toBe(true);
    expect(sameAsSaved('<br>', 'Kept text', isBlankHtml)).toBe(false);
  });
});

describe('import, store and export round trip', () => {
  const samples = [
    'R&D costs\nLine two',
    'First\n\nThird after a blank line',
    '<b> x </b> stays as typed',
    'a < b & c > d "quoted" \'single\'',
    'One line',
  ];

  it.each(samples)('exports exactly what was imported: %j', (text) => {
    expect(exportText(plainTextToHtml(text))).toBe(text);
  });

  it.each(samples)('re-importing the export asks nothing and writes nothing: %j', (text) => {
    const stored = plainTextToHtml(text);
    expect(classifyImportWrite({ savedContent: stored, importedText: exportText(stored), hasDraft: false })).toBe('same');
  });
});
