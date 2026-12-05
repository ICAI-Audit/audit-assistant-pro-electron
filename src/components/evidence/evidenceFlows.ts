// T-141: the two rules of the kit that must hold in every module, as plain functions over the service, so they can
// be tested without a screen: (1) a Vault file is deleted only after the user has seen, and agreed to, exactly the
// places it is used in; (2) a list on screen only ever shows the answer for the place it is about now.
import {
  evidenceUseKey,
  isLinkFailure,
  type EvidenceLinkFailure,
  type EvidenceLinkResult,
  type EvidenceUse,
} from './evidenceLinksApi';

// ---------------------------------------------------------------------------------------------------------------
// Delete

/** The two service calls the delete flow needs (evidenceLinksApi has them). */
export interface DeleteApi {
  deleteCheck: (fileId: string) => Promise<EvidenceLinkResult<{ uses: EvidenceUse[] }>>;
  deleteFile: (fileId: string, shownUses: string[]) => Promise<EvidenceLinkResult<{ deleted: true }>>;
}

export type DeleteStep =
  /** Ask the user. `uses` may be empty (the plain question). `changed`: asked again because the places changed. */
  | { kind: 'ask'; uses: EvidenceUse[]; changed: boolean }
  /** Not allowed, or it failed: show the message and nothing else. */
  | { kind: 'refused'; message: string }
  | { kind: 'deleted' };

export const PLACES_CHANGED_TEXT = 'The places this file is used in have changed.';

/**
 * A refusal in plain words. A refusal for a place that takes no change already names each such place with its own
 * reason (the service, one rule for every kind: a cleared review note is "cleared", not "locked").
 */
export function refusalText(failure: EvidenceLinkFailure): string {
  return failure.message;
}

/** Step 1, when the user asks to delete: only checks; never deletes. */
export async function beginDelete(api: DeleteApi, fileId: string): Promise<DeleteStep> {
  const answer = await api.deleteCheck(fileId);
  if (isLinkFailure(answer)) return { kind: 'refused', message: refusalText(answer) };
  return { kind: 'ask', uses: Array.isArray(answer.uses) ? answer.uses : [], changed: false };
}

/**
 * Step 2, after the user clicked Delete on a question that showed `shownUses`. The service deletes only when the
 * file's places are still exactly those; when they are not, the user is asked again with the new list.
 */
export async function confirmDelete(api: DeleteApi, fileId: string, shownUses: readonly EvidenceUse[]): Promise<DeleteStep> {
  const answer = await api.deleteFile(fileId, shownUses.map(evidenceUseKey));
  if (!isLinkFailure(answer)) return { kind: 'deleted' };
  if (answer.reason === 'in-use') return { kind: 'ask', uses: answer.uses ?? [], changed: true };
  return { kind: 'refused', message: refusalText(answer) };
}

// ---------------------------------------------------------------------------------------------------------------
// Latest answer only

/**
 * Marks requests so that only the newest one's answer is used: an older answer (a place the screen has left,
 * or a refresh overtaken by a newer one) is dropped. `invalidate` drops every answer still on its way.
 */
export function createLatestGuard() {
  let latest = 0;
  return {
    begin: () => ++latest,
    isLatest: (ticket: number) => ticket === latest,
    invalidate: () => {
      latest += 1;
    },
  };
}

export type LatestGuard = ReturnType<typeof createLatestGuard>;

/** Runs `request` under the guard: `{ current: false }` when a newer request (or a place change) overtook it. */
export async function latestOnly<T>(
  guard: LatestGuard,
  request: () => Promise<T>,
  stillAbout: () => boolean = () => true,
): Promise<{ current: true; value: T } | { current: false }> {
  const ticket = guard.begin();
  const value = await request();
  if (!guard.isLatest(ticket) || !stillAbout()) return { current: false };
  return { current: true, value };
}
