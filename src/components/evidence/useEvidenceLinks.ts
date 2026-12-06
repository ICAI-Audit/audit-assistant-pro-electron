// T-141: the Vault files linked to one place (a box, a clause, ...), kept fresh across the screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { addFullySucceeded, addResultSummary, removedText } from '@/lib/evidenceLinks';
import { createLatestGuard, latestOnly } from './evidenceFlows';
import {
  announceLinksChanged,
  EVIDENCE_FILES_CHANGED_EVENT,
  EVIDENCE_LINKS_CHANGED_EVENT,
  evidenceLinksApi,
  isLinkFailure,
  placeKey,
  type AddLinksAnswer,
  type EvidenceLink,
  type EvidenceLinkFailure,
  type EvidenceLinksChangedDetail,
  type EvidencePlace,
} from './evidenceLinksApi';

/** One toast id per action, so a repeated click or a second hook on the screen never shows the same message twice. */
export const LINK_TOAST_IDS = { add: 'evidence-links-add', remove: 'evidence-links-remove' } as const;

interface Loaded {
  key: string | null;
  links: EvidenceLink[];
  error: string | null;
  /** The service's words when the place takes no change now (fix round 6), else null. */
  lockedMessage: string | null;
}

export interface AddOptions {
  /** The caller shows failures itself (the attach dialog does, inline): only a full success is toasted. */
  quiet?: boolean;
}

/**
 * T-143 (lane A follow-up): a list read by someone else for many places at once (Audit Execution reads its whole
 * execution in one call). Given, the hook reads nothing itself and listens to no event: the giver refreshes.
 */
export interface SharedLinksList {
  links: EvidenceLink[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lockedMessage: string | null;
  refresh: () => Promise<void>;
}

export interface UseEvidenceLinks {
  links: EvidenceLink[];
  /** No answer yet for this place. A refresh keeps the list on screen and does not set this. */
  loading: boolean;
  /** A refresh is on its way (the list shown is the previous answer for this same place). */
  refreshing: boolean;
  /** Plain words when the list could not be read; the caller shows it where the list would be. */
  error: string | null;
  /**
   * Fix round 6: the service's words when this place takes no change now (its own lock, or a closed assignment);
   * null when it does. The field is then read only and says why.
   */
  lockedMessage: string | null;
  /** Links the Vault files here. Resolves with the service's answer (or a failure), after any toast. */
  add: (fileIds: string[], options?: AddOptions) => Promise<({ ok: true } & AddLinksAnswer) | EvidenceLinkFailure>;
  /** Removes one file from here; the file stays in the Vault. Ask first: EvidenceLinkChips does. */
  remove: (fileId: string) => Promise<boolean>;
  refresh: () => Promise<void>;
}

export function useEvidenceLinks(
  place: EvidencePlace | null | undefined,
  engagementId: string | null | undefined,
  options?: { shared?: SharedLinksList | null },
): UseEvidenceLinks {
  const key = placeKey(place);
  const shared = options?.shared ?? null;
  const sharedRef = useRef(shared);
  sharedRef.current = shared;
  const ownList = !shared;
  const [loaded, setLoaded] = useState<Loaded>({ key: null, links: [], error: null, lockedMessage: null });
  const [pending, setPending] = useState(0);

  // The latest place, read by callbacks that outlive a render; and a guard so an answer for a place the screen
  // has left (or an older answer for this one) is dropped (evidenceFlows.ts, tested there).
  const current = useRef<{ key: string | null; place: EvidencePlace | null; engagementId: string | null }>({
    key,
    place: place ?? null,
    engagementId: engagementId ?? null,
  });
  current.current = { key, place: key ? (place as EvidencePlace) : null, engagementId: engagementId ?? null };
  const guard = useRef(createLatestGuard());
  // The links shown now (this place's own list or the shared one), read by remove for its words.
  const shownLinks = useRef<readonly EvidenceLink[]>([]);
  shownLinks.current = shared ? shared.links : loaded.key === key ? loaded.links : [];

  const refresh = useCallback(async () => {
    if (sharedRef.current) return sharedRef.current.refresh();
    const { key: askedKey, place: askedPlace } = current.current;
    if (!askedKey || !askedPlace) {
      guard.current.invalidate();
      setLoaded({ key: askedKey, links: [], error: null, lockedMessage: null });
      return;
    }
    setPending((n) => n + 1);
    try {
      const answer = await latestOnly(guard.current, () => evidenceLinksApi.list(askedPlace), () => current.current.key === askedKey);
      if (!answer.current) return;
      const result = answer.value;
      if (isLinkFailure(result)) setLoaded({ key: askedKey, links: [], error: result.message, lockedMessage: null });
      else {
        setLoaded({
          key: askedKey,
          links: Array.isArray(result.links) ? result.links : [],
          error: null,
          lockedMessage: result.locked ? (result.lockedMessage || 'This is locked.') : null,
        });
      }
    } finally {
      setPending((n) => Math.max(0, n - 1));
    }
  }, []);

  useEffect(() => {
    if (!ownList) return undefined;
    void refresh();
    const latest = guard.current;
    // Answers still on their way belong to a place the screen has left.
    return () => latest.invalidate();
  }, [key, refresh, ownList]);

  useEffect(() => {
    if (!ownList) return undefined;
    const onLinks = (event: Event) => {
      const detail = (event as CustomEvent<EvidenceLinksChangedDetail | undefined>).detail;
      const mineEngagement = current.current.engagementId;
      if (detail?.engagementId && mineEngagement && detail.engagementId !== mineEngagement) return;
      void refresh();
    };
    const onFiles = () => { void refresh(); };
    window.addEventListener(EVIDENCE_LINKS_CHANGED_EVENT, onLinks);
    window.addEventListener(EVIDENCE_FILES_CHANGED_EVENT, onFiles);
    return () => {
      window.removeEventListener(EVIDENCE_LINKS_CHANGED_EVENT, onLinks);
      window.removeEventListener(EVIDENCE_FILES_CHANGED_EVENT, onFiles);
    };
  }, [refresh, ownList]);

  const add = useCallback(async (fileIds: string[], options?: AddOptions) => {
    const quiet = options?.quiet === true;
    const { place: target, engagementId: engagement } = current.current;
    if (!target) {
      const failure: EvidenceLinkFailure = { ok: false, reason: 'not-found', message: 'Choose where to attach the files first.' };
      if (!quiet) toast.error(failure.message, { id: LINK_TOAST_IDS.add });
      return failure;
    }
    const ids = [...new Set(fileIds.filter(Boolean))];
    if (ids.length === 0) return { ok: true as const, added: [], already: [], refused: [] };
    const answer = await evidenceLinksApi.add(target, ids);
    if (isLinkFailure(answer)) {
      if (!quiet) toast.error(answer.message, { id: LINK_TOAST_IDS.add });
      return answer;
    }
    const counts: AddLinksAnswer = {
      added: answer.added ?? [],
      already: answer.already ?? [],
      refused: answer.refused ?? [],
    };
    const summary = addResultSummary(counts);
    if (addFullySucceeded(counts)) toast.success(summary, { id: LINK_TOAST_IDS.add });
    else if (!quiet) toast.error(summary, { id: LINK_TOAST_IDS.add });
    // The list refreshes through the event, here and in every other list on the screen.
    if (counts.added.length > 0) announceLinksChanged(engagement);
    return { ok: true as const, ...counts };
  }, []);

  const remove = useCallback(async (fileId: string) => {
    const { place: target, engagementId: engagement } = current.current;
    if (!target) return false;
    const answer = await evidenceLinksApi.remove(target, fileId);
    if (isLinkFailure(answer)) {
      toast.error(answer.message, { id: LINK_TOAST_IDS.remove });
      // The list may be out of date (the link or the place changed elsewhere).
      void refresh();
      return false;
    }
    if (!answer.removed) {
      // Already gone (removed elsewhere): nothing to say; the refresh shows the truth.
      void refresh();
      return false;
    }
    // Closing wave (D-3): a file no longer in the Vault is not said to stay there.
    toast.success(removedText(Boolean(shownLinks.current.find((link) => link.fileId === fileId)?.missing)), { id: LINK_TOAST_IDS.remove });
    announceLinksChanged(engagement);
    return true;
  }, [refresh]);

  if (shared) {
    return { links: shared.links, loading: shared.loading, refreshing: shared.refreshing, error: shared.error, lockedMessage: shared.lockedMessage, add, remove, refresh };
  }
  const fresh = loaded.key === key;
  return {
    links: fresh ? loaded.links : [],
    loading: Boolean(key) && !fresh,
    refreshing: Boolean(key) && fresh && pending > 0,
    error: fresh ? loaded.error : null,
    lockedMessage: fresh ? loaded.lockedMessage : null,
    add,
    remove,
    refresh,
  };
}
