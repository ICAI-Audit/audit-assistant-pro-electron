// Audit Execution: the one in-memory store of unsaved box text, and what protects it while the window is open (T-140).
// Registered once, when the screen is first loaded, and never removed, because the drafts outlive the screen:
// - changing engagement or logging out through VERA's own controls asks first (EngagementContext's leave guard);
// - Log Out (AuthContext's 'auditpro:session-reset') empties the store;
// - closing or reloading the window is held, and the Audit Execution screen asks "Unsaved text" (see
//   useUnsavedTextGuard). When the screen is not open the window goes to it first, then asks.
import { useSyncExternalStore } from 'react';
import { registerEngagementLeaveGuard } from '@/contexts/EngagementContext';
import { createDraftStore, draftSectionKey, unsavedTextLeaveFact, type BoxDraft } from '@/lib/auditExecutionDrafts';

export const boxDrafts = createDraftStore();

const ENGAGEMENT_STORAGE_KEY = 'auditpro_current_engagement';
const AUDIT_EXECUTION_ROUTE = '#/audit-execution';

/** Drafts of an engagement that is no longer the current one are void (the user was asked when it changed). */
function dropDraftsOfAnotherEngagement() {
  const { engagementId } = boxDrafts.getState();
  if (!engagementId || boxDrafts.count() === 0) return;
  let current: string | null = null;
  try {
    const raw = window.localStorage.getItem(ENGAGEMENT_STORAGE_KEY);
    current = raw ? (JSON.parse(raw) as { id?: string } | null)?.id ?? null : null;
  } catch {
    current = null;
  }
  if (current !== engagementId) boxDrafts.setEngagement(current);
}

let closeAllowed = false;
let closeAsker: (() => void) | null = null;
let closePending = false;

/** The window may now close without asking (the user saved or discarded). */
export function allowWindowClose() {
  closeAllowed = true;
}

/** The screen registers how it asks before the window closes; returns the unregister. */
export function registerCloseAsker(ask: () => void): () => void {
  closeAsker = ask;
  return () => {
    if (closeAsker === ask) closeAsker = null;
  };
}

/** True once: a close was held while the screen was not open, so the screen asks as soon as it opens. */
export function takePendingClose(): boolean {
  const pending = closePending;
  closePending = false;
  return pending;
}

if (typeof window !== 'undefined') {
  const stopAsking = registerEngagementLeaveGuard(() => {
    dropDraftsOfAnotherEngagement();
    return unsavedTextLeaveFact(boxDrafts.count());
  });
  const onSessionReset = () => boxDrafts.setEngagement(null);
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (closeAllowed) return;
    dropDraftsOfAnotherEngagement();
    if (boxDrafts.count() === 0) return;
    event.preventDefault();
    event.returnValue = 'You have unsaved text in Audit Execution.';
    if (closeAsker) {
      closeAsker();
      return;
    }
    closePending = true;
    window.setTimeout(() => {
      window.location.hash = AUDIT_EXECUTION_ROUTE;
    }, 0);
  };
  window.addEventListener('auditpro:session-reset', onSessionReset);
  window.addEventListener('beforeunload', onBeforeUnload);
  // In development a hot reload runs this module again; take the old listeners away first.
  import.meta.hot?.dispose(() => {
    stopAsking();
    window.removeEventListener('auditpro:session-reset', onSessionReset);
    window.removeEventListener('beforeunload', onBeforeUnload);
  });
}

/** The draft of one box, re-rendering when it changes. */
export function useBoxDraft(boxId: string | null | undefined): BoxDraft | undefined {
  return useSyncExternalStore(boxDrafts.subscribe, () => boxDrafts.get(boxId));
}

/** How many boxes hold unsaved text. */
export function useDraftCount(): number {
  return useSyncExternalStore(boxDrafts.subscribe, () => boxDrafts.count());
}

/** The line items that hold unsaved text, as a stable "id1|id2" key (split it to test membership). */
export function useDraftSectionKey(): string {
  return useSyncExternalStore(boxDrafts.subscribe, () => draftSectionKey(boxDrafts.getState()));
}

/**
 * The boxes of one line item that hold unsaved text, as a stable "id1|id2" key. Fix round 6: a line item listens to its
 * own drafts only, so the first key typed in one box does not redraw every other line item.
 */
export function useSectionDraftKey(sectionId: string): string {
  return useSyncExternalStore(boxDrafts.subscribe, () => {
    const ids: string[] = [];
    for (const draft of boxDrafts.list()) if (draft.sectionId === sectionId) ids.push(draft.boxId);
    return ids.sort().join('|');
  });
}