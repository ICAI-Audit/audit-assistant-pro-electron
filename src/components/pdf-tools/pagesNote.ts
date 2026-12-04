// The page panel under the list shows the pages of one PDF. With two or more files ticked it is not
// shown, and this line stands in its place so the area is not left blank without a reason
// (reviewer report, December 2026: both parts of a split ticked and "nothing is coming"). No React here.

/** The line's text for a selection of `selectedCount` files; '' when one file or none is ticked. */
export function pagesNoteText(selectedCount: number): string {
  if (selectedCount < 2) return '';
  return `${selectedCount} files are selected. Tick one PDF on its own to see its pages here.`;
}
