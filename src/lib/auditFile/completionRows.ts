// Misstatements and the completion checklist as one table each, with the same columns the screens show.
import { COMPLETION_CHECKLIST } from '../completionChecklist';
import type { Row } from './sheets';

const content = (row: Row | undefined): Row => {
  const stored = row?.content_json;
  if (stored && typeof stored === 'object') return stored as Row;
  try {
    return JSON.parse(String(stored || '{}')) as Row;
  } catch {
    return {};
  }
};

const capital = (text: unknown) => String(text || '').replace(/^./, (first) => first.toUpperCase());

export function misstatementRows(records: Row[]): Row[] {
  return records.map((record) => {
    const value = content(record);
    return {
      description: value.description,
      fs_area: value.fsArea,
      type: capital(value.type),
      amount: Number(value.amount) || 0,
      status: value.adjusted ? 'Adjusted' : 'Unadjusted',
      reason_not_adjusted: value.reason ?? '',
      updated_by: record.updated_by,
      updated_at: record.updated_at,
    };
  });
}

const STATUS: Record<string, string> = { complete: 'Complete', na: 'Not applicable', pending: 'Pending' };

/** Every checklist item, saved or not, in the order of the screen. */
export function checklistRows(records: Row[]): Row[] {
  const saved = new Map(records.map((record) => [String(record.record_key), record]));
  return COMPLETION_CHECKLIST.map((item) => {
    const record = saved.get(item.id);
    return {
      category: item.category,
      item: item.item,
      status: STATUS[String(content(record).status || 'pending')] ?? 'Pending',
      updated_by: record?.updated_by ?? '',
      updated_at: record?.updated_at ?? '',
    };
  });
}
