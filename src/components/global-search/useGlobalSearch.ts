import { useEffect, useState } from 'react';
import type { SearchData, SearchResponse } from './types';

const DELAY_MS = 150;
const MIN_LETTERS = 2;
const UNAVAILABLE = 'Search is not available.';
const FAILED = 'Search could not be completed.';

const api = () => window.electronAPI?.globalSearch;

/** Resolves `undefined` for every call except the latest one, so an answer to older text is dropped. */
export function createLatestOnly<T>() {
  let latest = 0;
  return async (run: () => Promise<T>): Promise<T | undefined> => {
    const mine = ++latest;
    try {
      const value = await run();
      return mine === latest ? value : undefined;
    } catch (error) {
      if (mine === latest) throw error;
      return undefined;
    }
  };
}

type Remembered = { query: string; data: SearchData | null; error: string | null };

/**
 * What to show for the text now in the box: nothing under 2 letters; the answer when it belongs to this text; otherwise
 * the previous answer's results (so the list does not blank while loading), never its error.
 */
export function shownAnswer(active: boolean, trimmed: string, state: Remembered): { data: SearchData | null; loading: boolean; error: string | null } {
  if (!active) return { data: null, loading: false, error: null };
  if (state.query !== trimmed) return { data: state.data, loading: true, error: null };
  return { data: state.data, loading: false, error: state.error };
}

export function useGlobalSearch(text: string): { data: SearchData | null; loading: boolean; error: string | null } {
  const trimmed = text.trim();
  const [state, setState] = useState<{ query: string; data: SearchData | null; error: string | null }>({
    query: '',
    data: null,
    error: null,
  });
  const [runOnly] = useState(() => createLatestOnly<SearchResponse>());
  const active = trimmed.length >= MIN_LETTERS;

  // Too short (also on every open, the text being cleared): forget the last answer so the same text typed again starts fresh.
  useEffect(() => {
    if (!active) setState((s) => (s.query === '' ? s : { query: '', data: null, error: null }));
  }, [active]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const search = api();
      if (!search) {
        setState({ query: trimmed, data: null, error: UNAVAILABLE });
        return;
      }
      runOnly(() => search.search(trimmed))
        .then((response) => {
          if (cancelled || !response) return;
          setState(
            "error" in response
              ? { query: trimmed, data: null, error: response.error || FAILED }
              : { query: trimmed, data: response.data, error: null },
          );
        })
        .catch(() => {
          if (!cancelled) setState({ query: trimmed, data: null, error: FAILED });
        });
    }, DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, active, runOnly]);

  return shownAnswer(active, trimmed, state);
}
