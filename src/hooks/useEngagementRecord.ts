import { useCallback, useEffect, useRef, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { parseJsonValue } from '@/integrations/sqlite/values';

/**
 * DB-29: engagement business data that used to live in renderer localStorage is kept in the
 * `engagement_records` table (one JSON document per engagement, record type and record key).
 *
 * Loading migrates once: when the table has no row and localStorage still holds the old key, the old value is
 * written to the table and, only after that write succeeds, the localStorage key is removed.
 * created_by / updated_by are set by the main process.
 */

export type EngagementRecordType =
  | 'acceptance_checklist'
  | 'independence_declaration'
  | 'confidentiality_declaration'
  | 'procedure_assignments'
  | 'template_synced'
  | 'engagement_letter_draft'
  | 'misstatement'
  | 'completion_item';

export interface EngagementRecordAddress {
  engagementId: string;
  recordType: EngagementRecordType;
  /** '' for one record per engagement; a user id for per-person records; a program id for per-program records. */
  recordKey?: string;
  /** Stored in the user_id column for per-person records. */
  userId?: string | null;
}

export interface LegacyStorageOption<T> {
  /** The old localStorage key, migrated once and then removed. */
  legacyStorageKey?: string | null;
  /** Converts the raw localStorage text to the stored value; defaults to JSON.parse. */
  fromLegacy?: (raw: string) => T | null;
}

const ON_CONFLICT = 'engagement_id,record_type,record_key';

/** Raised after any engagement record is saved, so screens showing its status can re-read it. */
export const ENGAGEMENT_RECORD_SAVED_EVENT = 'vera:engagement-record-saved';

const readLegacy = <T,>(key: string, fromLegacy?: (raw: string) => T | null): { found: boolean; value: T | null } => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return { found: false, value: null };
  }
  if (raw === null) return { found: false, value: null };
  try {
    return { found: true, value: fromLegacy ? fromLegacy(raw) : (JSON.parse(raw) as T) };
  } catch (error) {
    console.warn(`Unable to read the old saved value ${key}`, error);
    return { found: true, value: null };
  }
};

const removeLegacy = (key: string) => {
  try {
    localStorage.removeItem(key);
  } catch {
    /* nothing to remove */
  }
};

export async function saveEngagementRecord<T>(
  address: EngagementRecordAddress,
  value: T,
): Promise<{ error: { message: string } | null }> {
  const db = getSQLiteClient();
  const { error } = await db
    .from('engagement_records')
    .upsert(
      {
        engagement_id: address.engagementId,
        record_type: address.recordType,
        record_key: address.recordKey ?? '',
        user_id: address.userId ?? null,
        // Stringified here so scalar values are stored as JSON too (the IPC layer stringifies only objects).
        content_json: JSON.stringify(value ?? null),
        updated_at: new Date().toISOString(),
      },
      { onConflict: ON_CONFLICT },
    )
    .execute();
  if (!error && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ENGAGEMENT_RECORD_SAVED_EVENT, { detail: { engagementId: address.engagementId, recordType: address.recordType } }));
  }
  return { error: error ? { message: error.message || 'Failed to save' } : null };
}

/** Loads one record; returns null when there is none. Migrates the old localStorage value once. */
export async function loadEngagementRecord<T>(
  address: EngagementRecordAddress,
  legacy: LegacyStorageOption<T> = {},
): Promise<T | null> {
  const db = getSQLiteClient();
  const { data, error } = await db
    .from('engagement_records')
    .select('content_json')
    .eq('engagement_id', address.engagementId)
    .eq('record_type', address.recordType)
    .eq('record_key', address.recordKey ?? '')
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to load engagement record');
  if (data) return parseJsonValue<T | null>(data.content_json, null);

  if (!legacy.legacyStorageKey) return null;
  const old = readLegacy<T>(legacy.legacyStorageKey, legacy.fromLegacy);
  if (!old.found) return null;
  if (old.value === null) {
    // Unreadable old value: nothing to move.
    return null;
  }
  const saved = await saveEngagementRecord(address, old.value);
  if (saved.error) {
    // Keep the old key so the move is retried next time; show the old value meanwhile.
    console.warn(`Could not move ${legacy.legacyStorageKey} into engagement_records`, saved.error);
    return old.value;
  }
  removeLegacy(legacy.legacyStorageKey);
  return old.value;
}

export interface UseEngagementRecordResult<T> {
  value: T | null;
  /** True while the first load for the current address is running. */
  loading: boolean;
  /** True once the record for the current address has been read (whether or not it exists). */
  loaded: boolean;
  error: string | null;
  save: (value: T) => Promise<boolean>;
  reload: () => Promise<void>;
}

/**
 * React wrapper around load/save for one engagement record. `engagementId` null/undefined means "nothing to load".
 */
export function useEngagementRecord<T>(
  engagementId: string | null | undefined,
  recordType: EngagementRecordType,
  options: { recordKey?: string; userId?: string | null } & LegacyStorageOption<T> = {},
): UseEngagementRecordResult<T> {
  const { recordKey = '', userId = null, legacyStorageKey = null } = options;
  const fromLegacyRef = useRef(options.fromLegacy);
  fromLegacyRef.current = options.fromLegacy;

  const [value, setValue] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  // The address the current value belongs to; `loaded` is true only for the address asked for in this render,
  // so a value from a previous engagement or user is never reported as loaded for the new one.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const addressKey = engagementId ? `${engagementId}|${recordType}|${recordKey}` : null;
  const loaded = addressKey !== null && loadedKey === addressKey;
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setValue(null);
    setLoadedKey(null);
    setError(null);
    if (!engagementId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const result = await loadEngagementRecord<T>(
        { engagementId, recordType, recordKey, userId },
        { legacyStorageKey, fromLegacy: fromLegacyRef.current },
      );
      if (request !== requestRef.current) return;
      setValue(result);
      setLoadedKey(`${engagementId}|${recordType}|${recordKey}`);
    } catch (err) {
      if (request !== requestRef.current) return;
      console.error(`Error loading ${recordType}`, err);
      setError(err instanceof Error ? err.message : 'Failed to load');
      // Not marked loaded: a form must not autosave over a record it could not read.
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [engagementId, recordType, recordKey, userId, legacyStorageKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(
    async (next: T) => {
      if (!engagementId) return false;
      const { error: saveError } = await saveEngagementRecord({ engagementId, recordType, recordKey, userId }, next);
      if (saveError) {
        console.error(`Error saving ${recordType}`, saveError);
        setError(saveError.message);
        return false;
      }
      setValue(next);
      setError(null);
      return true;
    },
    [engagementId, recordType, recordKey, userId],
  );

  return { value, loading, loaded, error, save, reload: load };
}

/**
 * Autosave for forms that used to write localStorage on every change: once `hydrated` is true, changes to
 * `state` are saved after `delayMs` of quiet. The state that was just loaded is not written back.
 */
export function useRecordAutosave<T>(
  save: (value: T) => Promise<boolean>,
  state: T,
  hydrated: boolean,
  delayMs = 800,
) {
  const lastSavedRef = useRef<string | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    if (!hydrated) {
      lastSavedRef.current = null;
      return;
    }
    const json = JSON.stringify(state);
    if (lastSavedRef.current === null) {
      // First state after loading: remember it, do not write it back.
      lastSavedRef.current = json;
      return;
    }
    if (json === lastSavedRef.current) return;
    const timer = window.setTimeout(() => {
      void saveRef.current(state).then((ok) => {
        if (ok) lastSavedRef.current = json;
      });
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [state, hydrated, delayMs]);
}
