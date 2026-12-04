import { describe, expect, it } from 'vitest';
import { pagesNoteText } from './pagesNote';

describe('the line shown where the page panel was', () => {
  it('says why no pages are shown when two or more files are ticked', () => {
    // Both parts of a split ticked, or any two files: the page panel is for one PDF.
    expect(pagesNoteText(2)).toBe('2 files are selected. Tick one PDF on its own to see its pages here.');
    expect(pagesNoteText(14)).toBe('14 files are selected. Tick one PDF on its own to see its pages here.');
  });

  it('says nothing when one file or none is ticked', () => {
    expect(pagesNoteText(1)).toBe(''); // the page panel itself (or the row's own View button for an image)
    expect(pagesNoteText(0)).toBe(''); // the line under the toolbar already says to tick files
  });
});
