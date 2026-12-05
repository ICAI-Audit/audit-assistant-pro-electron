// T-141 step 1: where every Vault file of one assignment is used (the Evidence Vault's "Used in" column), in one
// call to the service, kept fresh when links or files change anywhere on screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createLatestGuard, latestOnly } from './evidenceFlows';
import {
  EVIDENCE_FILES_CHANGED_EVENT,
  EVIDENCE_LINKS_CHANGED_EVENT,
  evidenceLinksApi,
  isLinkFailure,
  type EvidenceLinksChangedDetail,
  type EvidencePlaceReason,
  type EvidenceUse,
} from './evidenceLinksApi';

export type EvidenceUsage =
  /** No answer yet for this assignment. */
  | { status: 'loading' }
  /** Plain words; the screen shows them, never "Not used". */
  | { status: 'failed'; message: string }
  /**
   * Files used nowhere have no entry. `closedMessage` (fix round 6): main's words when the assignment is closed, so
   * the Vault offers no upload; null when it is open.
   */
  | {
    status: 'ready';
    uses: Record<string, EvidenceUse[]>;
    removable?: Record<string, string[]>;
    reasons?: Record<string, Record<string, EvidencePlaceReason>>;
    closedMessage?: string | null;
  };

interface Loaded {
  engagementId: string | null;
  usage: EvidenceUsage;
}

export function useEvidenceUsage(engagementId: string | null | undefined): EvidenceUsage & { refresh: () => Promise<void> } {
  const asked = engagementId ?? null;
  const [loaded, setLoaded] = useState<Loaded>({ engagementId: null, usage: { status: 'loading' } });
  const current = useRef(asked);
  current.current = asked;
  const guard = useRef(createLatestGuard());

  const refresh = useCallback(async () => {
    const id = current.current;
    if (!id) {
      guard.current.invalidate();
      setLoaded({ engagementId: null, usage: { status: 'ready', uses: {} } });
      return;
    }
    const answer = await latestOnly(guard.current, () => evidenceLinksApi.usage(id), () => current.current === id);
    if (!answer.current) return;
    const result = answer.value;
    setLoaded({
      engagementId: id,
      usage: isLinkFailure(result)
        ? { status: 'failed', message: result.message }
        : {
          status: 'ready',
          uses: result.uses && typeof result.uses === 'object' ? result.uses : {},
          removable: result.removable && typeof result.removable === 'object' ? result.removable : {},
          reasons: result.reasons && typeof result.reasons === 'object' ? result.reasons : {},
          closedMessage: result.closed ? (result.closedMessage || null) : null,
        },
    });
  }, []);

  useEffect(() => {
    void refresh();
    const latest = guard.current;
    return () => latest.invalidate();
  }, [asked, refresh]);

  useEffect(() => {
    const onLinks = (event: Event) => {
      const detail = (event as CustomEvent<EvidenceLinksChangedDetail | undefined>).detail;
      if (detail?.engagementId && current.current && detail.engagementId !== current.current) return;
      void refresh();
    };
    const onFiles = () => { void refresh(); };
    window.addEventListener(EVIDENCE_LINKS_CHANGED_EVENT, onLinks);
    window.addEventListener(EVIDENCE_FILES_CHANGED_EVENT, onFiles);
    return () => {
      window.removeEventListener(EVIDENCE_LINKS_CHANGED_EVENT, onLinks);
      window.removeEventListener(EVIDENCE_FILES_CHANGED_EVENT, onFiles);
    };
  }, [refresh]);

  // An answer for another assignment is never shown: until this one's arrives, it is loading.
  const usage: EvidenceUsage = loaded.engagementId === asked ? loaded.usage : { status: 'loading' };
  return { ...usage, refresh };
}
