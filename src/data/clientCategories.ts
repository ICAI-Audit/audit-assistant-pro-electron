/**
 * Client Category (stored in clients.industry, shown as "Category").
 * Several may be ticked; "Others" takes a specified text. Saved as readable
 * text, e.g. "Manufacturer, Trader" or "Trader, Others: Hotel".
 */
export const CLIENT_CATEGORIES = ['Manufacturer', 'Trader', 'Service Provider'] as const;

const OTHERS_PREFIX = 'Others:';

export interface ClientCategorySelection {
  categories: string[];
  others: boolean;
  othersText: string;
}

export const emptyCategorySelection: ClientCategorySelection = { categories: [], others: false, othersText: '' };

/** Reads a saved value. Text that is not a known category (older free-text values) becomes "Others". */
export function parseClientCategory(value: string | null | undefined): ClientCategorySelection {
  const selection: ClientCategorySelection = { categories: [], others: false, othersText: '' };
  const text = (value || '').trim();
  if (!text) return selection;

  const othersAt = text.indexOf(OTHERS_PREFIX);
  const head = othersAt >= 0 ? text.slice(0, othersAt) : text;
  const unknown: string[] = [];
  for (const part of head.split(',').map((p) => p.trim()).filter(Boolean)) {
    const known = CLIENT_CATEGORIES.find((c) => c.toLowerCase() === part.toLowerCase());
    if (known) {
      if (!selection.categories.includes(known)) selection.categories.push(known);
    } else {
      unknown.push(part);
    }
  }
  if (othersAt >= 0) unknown.push(text.slice(othersAt + OTHERS_PREFIX.length).trim());
  const othersText = unknown.filter(Boolean).join(', ');
  if (othersText || othersAt >= 0) {
    selection.others = true;
    selection.othersText = othersText;
  }
  return selection;
}

/** The text saved for a selection, in the list's order; empty when nothing is ticked. */
export function formatClientCategory(selection: ClientCategorySelection): string {
  const parts: string[] = CLIENT_CATEGORIES.filter((c) => selection.categories.includes(c));
  if (selection.others) parts.push(`${OTHERS_PREFIX} ${selection.othersText.trim()}`);
  return parts.join(', ');
}

/** An error message, or null when the selection can be saved. */
export function validateClientCategory(selection: ClientCategorySelection, required: boolean): string | null {
  if (selection.others && !selection.othersText.trim()) return 'Please specify the Others category';
  if (required && selection.categories.length === 0 && !selection.others) return 'Category is required';
  return null;
}
