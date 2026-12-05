// Audit Execution: the Excel columns of the whole-screen export and the import (T-140 step 2, findings 9 and I1).
// Pure, so the round trip is tested without a window. Every box of a line item has its own column: the standard
// boxes first, then custom ones; a second box with the same name in one line item is "<name> (2)", a third "(3)",
// counted in the boxes' order (then id), so the import finds the same box again.

export interface ColumnBox {
  id: string;
  header: string;
  order: number;
}

const key = (text: string) => text.trim().toLowerCase();

/** The column label of each box of one line item, in the boxes' order (then id). */
export function labelBoxes<T extends ColumnBox>(
  boxes: readonly T[],
  standardHeaders: readonly string[],
  normalize: (header: string) => string
): { box: T; label: string }[] {
  const standard = new Map(standardHeaders.map((header) => [key(header), header]));
  const seen = new Map<string, number>();
  return [...boxes]
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((box) => {
      const normalized = normalize(box.header).trim();
      const base = standard.get(key(normalized)) ?? normalized;
      const count = (seen.get(key(base)) ?? 0) + 1;
      seen.set(key(base), count);
      return { box, label: count === 1 ? base : `${base} (${count})` };
    });
}

/**
 * The export's box columns and each line item's values. `sections` are the exported line items in screen order,
 * each with the boxes to export and the text of each box.
 */
export function exportLayout<T extends ColumnBox>(
  standardHeaders: readonly string[],
  sections: readonly { id: string; boxes: readonly T[] }[],
  text: (box: T) => string,
  normalize: (header: string) => string
): { headers: string[]; rows: Map<string, string[]> } {
  const headers = [...standardHeaders];
  const known = new Set(standardHeaders.map(key));
  const labelled = sections.map((section) => ({ id: section.id, labels: labelBoxes(section.boxes, standardHeaders, normalize) }));
  labelled.forEach(({ labels }) =>
    labels.forEach(({ label }) => {
      if (!label || known.has(key(label))) return;
      known.add(key(label));
      headers.push(label);
    })
  );
  const rows = new Map<string, string[]>();
  labelled.forEach(({ id, labels }) => {
    const byLabel = new Map(labels.map(({ box, label }) => [key(label), text(box)]));
    rows.set(id, headers.map((header) => byLabel.get(key(header)) ?? ''));
  });
  return { headers, rows };
}

/**
 * The import's columns from the header row: the first "Section" column names the line item (a later one is
 * ignored); every other column is a box. A standard header is read by its template name. Columns that differ only
 * in case are one column: the first is read.
 */
export function importColumns(
  headerCells: readonly { text: string; col: number }[],
  standardHeaders: readonly string[],
  normalize: (header: string) => string
): { sectionCol: number | null; boxColumns: { label: string; col: number }[] } {
  const standard = new Map(standardHeaders.map((header) => [key(header), header]));
  let sectionCol: number | null = null;
  const boxColumns: { label: string; col: number }[] = [];
  const seen = new Set<string>();
  headerCells.forEach(({ text, col }) => {
    const original = text.trim();
    if (!original) return;
    if (key(original) === 'section') {
      if (sectionCol === null) sectionCol = col;
      return;
    }
    // "<name> (2)" keeps its number; the name itself is read as the export wrote it. Only 2 or more is a number the
    // export added: a box really named "Notes (1)" (or "(0)") keeps its whole name (T-140 step 2 re-review).
    const numbered = /^(.*\S)\s+\((\d+)\)$/.exec(original);
    const suffix = numbered && Number(numbered[2]) >= 2 ? numbered : null;
    const baseRaw = suffix ? suffix[1] : original;
    const normalized = normalize(baseRaw).trim();
    const base = standard.get(key(normalized)) ?? normalized;
    const label = suffix ? `${base} (${suffix[2]})` : base;
    if (seen.has(key(label))) return;
    seen.add(key(label));
    boxColumns.push({ label, col });
  });
  return { sectionCol, boxColumns };
}

/** The existing box an import column writes into, by the same labels the export gives; undefined for a new box. */
export function boxForColumn<T extends ColumnBox>(
  label: string,
  boxes: readonly T[],
  standardHeaders: readonly string[],
  normalize: (header: string) => string
): T | undefined {
  return labelBoxes(boxes, standardHeaders, normalize).find((item) => key(item.label) === key(label))?.box;
}

export const BOX_NAME_TAKEN = 'This line item already has a box with this name.';

/**
 * Why a box name cannot be used in a line item, or null: it matches another box of that line item (after the
 * legacy names are read as their template names, case ignored), or it is "Section", the import's line-item column.
 */
export function boxNameProblem(
  name: string,
  otherHeaders: readonly string[],
  normalize: (header: string) => string
): string | null {
  const wanted = key(normalize(name));
  if (!wanted) return null;
  if (wanted === 'section') return BOX_NAME_TAKEN;
  return otherHeaders.some((header) => key(normalize(header)) === wanted) ? BOX_NAME_TAKEN : null;
}
