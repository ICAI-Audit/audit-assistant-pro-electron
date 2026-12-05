import { describe, expect, it } from 'vitest';
import { BOX_NAME_TAKEN, boxForColumn, boxNameProblem, exportLayout, importColumns, labelBoxes } from './auditExecutionColumns';

const STANDARD = ['Purpose', 'Source of Working', 'Procedure', 'Test of Details', 'Conclusion'];
const LEGACY: Record<string, string> = { 'Substantive Analytical Procedures': 'Procedure', Source: 'Source of Working' };
const normalize = (header: string) => LEGACY[header.trim()] ?? header.trim();

type Box = { id: string; header: string; order: number; text: string };
const box = (id: string, header: string, order: number, text = ''): Box => ({ id, header, order, text });

/** Export, then read the header row and each row back as an import would, and find the box of each cell. */
function roundTrip(sections: { id: string; boxes: Box[] }[]) {
  const layout = exportLayout(STANDARD, sections, (item) => item.text, normalize);
  const headerCells = [{ text: 'Section', col: 1 }, ...layout.headers.map((text, index) => ({ text, col: index + 2 }))];
  const { sectionCol, boxColumns } = importColumns(headerCells, STANDARD, normalize);
  expect(sectionCol).toBe(1);
  const written = new Map<string, string>();
  sections.forEach((section) => {
    const row = layout.rows.get(section.id) ?? [];
    boxColumns.forEach(({ label, col }) => {
      const text = row[col - 2] ?? '';
      if (!text) return;
      const target = boxForColumn(label, section.boxes, STANDARD, normalize);
      written.set(target ? target.id : `new:${label}`, text);
    });
  });
  return { layout, written };
}

describe('labelBoxes', () => {
  it('numbers a second and third box of the same name by order, then id', () => {
    const labels = labelBoxes([box('b', 'Note', 1), box('a', 'note', 1), box('c', 'Note', 0)], STANDARD, normalize);
    expect(labels.map((item) => [item.box.id, item.label])).toEqual([
      ['c', 'Note'],
      ['a', 'note (2)'],
      ['b', 'Note (3)'],
    ]);
  });

  it('reads legacy and differently-cased standard names as the template name', () => {
    const labels = labelBoxes([box('a', 'procedure', 0), box('b', 'Substantive Analytical Procedures', 1)], STANDARD, normalize);
    expect(labels.map((item) => item.label)).toEqual(['Procedure', 'Procedure (2)']);
  });
});

describe('export and import round trip', () => {
  it('gives every box back its own text, duplicates included', () => {
    const sections = [
      {
        id: 's1',
        boxes: [
          box('p', 'Purpose', 0, 'why'),
          box('q', 'Procedure', 2, 'standard procedure'),
          box('q2', 'Procedure', 5, 'custom box named Procedure'),
          box('n1', 'Site visit', 6, 'first visit'),
          box('n2', 'Site visit', 7, 'second visit'),
        ],
      },
      { id: 's2', boxes: [box('x', 'Conclusion', 4, 'fine'), box('y', 'Bank letters', 5, 'sent')] },
    ];
    const { layout, written } = roundTrip(sections);
    expect(layout.headers).toEqual([...STANDARD, 'Procedure (2)', 'Site visit', 'Site visit (2)', 'Bank letters']);
    expect(Object.fromEntries(written)).toEqual({
      p: 'why',
      q: 'standard procedure',
      q2: 'custom box named Procedure',
      n1: 'first visit',
      n2: 'second visit',
      x: 'fine',
      y: 'sent',
    });
  });

  it('keeps a box really named "Notes (1)" on import (only (2) and up is an added number)', () => {
    const sections = [{ id: 's1', boxes: [box('p', 'Purpose', 0, 'why'), box('n', 'Notes (1)', 5, 'kept note')] }];
    const { layout, written } = roundTrip(sections);
    expect(layout.headers).toEqual([...STANDARD, 'Notes (1)']);
    expect(Object.fromEntries(written)).toEqual({ p: 'why', n: 'kept note' });
  });

  it('reads an old file with only the standard columns', () => {
    const headerCells = ['Section', ...STANDARD].map((text, index) => ({ text, col: index + 1 }));
    const { sectionCol, boxColumns } = importColumns(headerCells, STANDARD, normalize);
    expect(sectionCol).toBe(1);
    expect(boxColumns.map((column) => column.label)).toEqual(STANDARD);
    const target = boxForColumn('Procedure', [box('q', 'Substantive Analytical Procedures', 2)], STANDARD, normalize);
    expect(target?.id).toBe('q');
  });

  it('uses the first Section column only, and reads columns differing in case once', () => {
    const { sectionCol, boxColumns } = importColumns(
      [
        { text: 'Section', col: 1 },
        { text: 'Purpose', col: 2 },
        { text: 'SECTION', col: 3 },
        { text: 'purpose', col: 4 },
        { text: 'Extra', col: 5 },
      ],
      STANDARD,
      normalize
    );
    expect(sectionCol).toBe(1);
    expect(boxColumns).toEqual([
      { label: 'Purpose', col: 2 },
      { label: 'Extra', col: 5 },
    ]);
  });

  it('names a new box after its column when no box matches', () => {
    expect(boxForColumn('Site visit (2)', [box('n1', 'Site visit', 0)], STANDARD, normalize)).toBeUndefined();
  });
});

describe('boxNameProblem', () => {
  it('refuses a name another box of the line item has, legacy names and case included', () => {
    expect(boxNameProblem('procedure', ['Purpose', 'Procedure'], normalize)).toBe(BOX_NAME_TAKEN);
    expect(boxNameProblem('Procedure', ['Substantive Analytical Procedures'], normalize)).toBe(BOX_NAME_TAKEN);
    expect(boxNameProblem(' Site visit ', ['site visit'], normalize)).toBe(BOX_NAME_TAKEN);
  });

  it('refuses "Section", the import\'s line-item column', () => {
    expect(boxNameProblem('section', [], normalize)).toBe(BOX_NAME_TAKEN);
  });

  it('accepts a new name', () => {
    expect(boxNameProblem('Bank letters', ['Purpose', 'Procedure'], normalize)).toBeNull();
  });
});
