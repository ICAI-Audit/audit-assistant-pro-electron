import { useCallback, useEffect, useRef, useState } from 'react';
import { getFsgEngagementSummary } from '@/lib/fsgEngagementSummary';
import type { FsgFigureKey, FsgFigures } from '@/lib/fsgFigures';

/** T-132: Financial Statement Review figures of one engagement. Nothing is read until `load` is called. */
export function useFsgFigures(engagementId: string | undefined) {
  const [figures, setFigures] = useState<FsgFigures | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const current = useRef(engagementId);
  current.current = engagementId;

  useEffect(() => {
    setFigures(null);
    setError('');
    setLoading(false);
  }, [engagementId]);

  const load = useCallback(async (): Promise<FsgFigures | null> => {
    if (!engagementId) return null;
    setLoading(true);
    setError('');
    try {
      const summary = await getFsgEngagementSummary(engagementId);
      const { loadEngagementFigures } = await import('@/modules/fsg/utils/engagementFigures.js');
      const result = (await loadEngagementFigures(summary)) as FsgFigures;
      if (current.current !== engagementId) return null;
      setFigures(result);
      return result;
    } catch (e) {
      if (current.current === engagementId) setError(e instanceof Error ? e.message : 'The figures could not be read.');
      return null;
    } finally {
      if (current.current === engagementId) setLoading(false);
    }
  }, [engagementId]);

  return { figures, loading, error, load };
}

export type { FsgFigureKey };
