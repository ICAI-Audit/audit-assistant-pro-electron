/**
 * Read helpers for values that come back from SQLite through the IPC proxy: JSON columns arrive as text and
 * booleans as 0/1 (the main process stringifies arrays/objects and stores booleans as integers on write).
 */

export function parseJsonValue<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value !== 'string') return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function parseJsonArray<T = any>(value: unknown): T[] {
  const parsed = parseJsonValue<unknown>(value, []);
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

export function toBoolean(value: unknown): boolean {
  if (typeof value === 'string') return value === '1' || value.toLowerCase() === 'true';
  return Boolean(value);
}
