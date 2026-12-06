// T-141: the one door from the screen kit to the evidence-links service of the main process
// (window.electronAPI.evidenceLinks, interface fixed in .superpowers/sdd/2026-12-05-evidence-linking/plan.md).
// The bridge's types are declared here and the bridge is read through a cast in this file only, so the main
// process's own typing in src/electron.d.ts can land without a clash.

/** A record a Vault file can be linked to: an Audit Execution box, a tax clause, ... */
export interface EvidencePlace {
  kind: string;
  id: string;
}

export interface EvidenceLink {
  fileId: string;
  name: string;
  fileType: string | null;
  mimeType: string | null;
  fileSize: number | null;
  filePath: string;
  /** The Vault file is gone; the link is shown muted and can only be removed. */
  missing: boolean;
  addedBy: string | null;
  addedAt: string | null;
  canRemove: boolean;
}

export interface EvidenceUse {
  kind: string;
  id: string;
  /** The screen's name: "Audit Execution". */
  module: string;
  /** Exactly where: "Trade receivables · Test of details", "Clause 21(a)". */
  label: string;
  /** Opens that place. */
  route: string;
  locked: boolean;
}

/** `list`'s answer: the links, and whether the place takes no change now (its own lock, or a closed assignment). */
export interface EvidenceListAnswer {
  links: EvidenceLink[];
  locked?: boolean;
  /** The rule's own words, e.g. "This assignment is closed. ...". */
  lockedMessage?: string | null;
}

/** Why a place takes no change: `finished` (a cleared note) is done, not locked, so it shows no padlock. */
export interface EvidencePlaceReason {
  text: string;
  finished: boolean;
}

/** `usage`'s answer: the uses by file id, and whether the assignment is closed (main's rule and words). */
export interface EvidenceUsageAnswer {
  uses: Record<string, EvidenceUse[]>;
  /** By file id, the uses ("kind:id") this user may take the file off now: the same rule as a link's canRemove. */
  removable?: Record<string, string[]>;
  /** By file id, then use ("kind:id"): why that place takes no change, in its kind's own words. */
  reasons?: Record<string, Record<string, EvidencePlaceReason>>;
  closed?: boolean;
  closedMessage?: string | null;
}

export type EvidenceLinkReason =
  | 'no-access'
  | 'not-found'
  | 'other-engagement'
  | 'locked'
  | 'unknown-kind'
  | 'in-use'
  | 'locked-use'
  | 'sealed'
  | 'role'
  /** openFile: a type not handed to the system's application; the kit downloads it instead. */
  | 'not-openable'
  /** Kit only: the bridge is not there (outside the desktop application, or an older main process). */
  | 'unavailable'
  /** Kit only: the call threw or answered something unreadable. */
  | 'failed';

export interface EvidenceLinkFailure {
  ok: false;
  /** A reason the kit does not know is still shown by its message. */
  reason: EvidenceLinkReason | (string & Record<never, never>);
  /** Plain words, fit for the screen. */
  message: string;
  /** With reason 'in-use' (and possibly 'locked-use'): the places the file is used in. */
  uses?: EvidenceUse[];
}

export type EvidenceLinkResult<T> = ({ ok: true } & T) | EvidenceLinkFailure;

/** Narrows an answer (the project compiles without strict null checks, so `!answer.ok` does not narrow). */
export function isLinkFailure<T>(answer: EvidenceLinkResult<T>): answer is EvidenceLinkFailure {
  return answer.ok === false;
}

export interface AddLinksAnswer {
  added: string[];
  already: string[];
  refused: { fileId: string; message: string }[];
}

/**
 * T-143 (lane A follow-up): `listExecution`'s answer: list's answer (without ok) or its refusal for the execution,
 * each line item and each box, keyed "<kind>:<id>".
 */
export interface EvidenceExecutionListsAnswer {
  lists: Record<string, EvidenceListAnswer | EvidenceLinkFailure>;
}

interface EvidenceLinksBridge {
  list(payload: { place: EvidencePlace }): Promise<EvidenceLinkResult<EvidenceListAnswer>>;
  listExecution(payload: { programId: string }): Promise<EvidenceLinkResult<EvidenceExecutionListsAnswer>>;
  usage(payload: { engagementId: string }): Promise<EvidenceLinkResult<EvidenceUsageAnswer>>;
  usageOf(payload: { fileId: string }): Promise<EvidenceLinkResult<{ uses: EvidenceUse[] }>>;
  add(payload: { place: EvidencePlace; fileIds: string[] }): Promise<EvidenceLinkResult<AddLinksAnswer>>;
  remove(payload: { place: EvidencePlace; fileId: string }): Promise<EvidenceLinkResult<{ removed: boolean }>>;
  /** Changes nothing: may this user delete the file now, and where is it used (uses may be empty)? */
  deleteCheck(payload: { fileId: string }): Promise<EvidenceLinkResult<{ uses: EvidenceUse[] }>>;
  /**
   * Deletes only when the file's current uses are exactly the ones the user was shown ("kind:id" keys; empty when
   * none were shown); otherwise answers 'in-use' with the current list and deletes nothing.
   */
  deleteFile(payload: { fileId: string; shownUses: string[] }): Promise<EvidenceLinkResult<{ deleted: true }>>;
  /** Opens the file in the system's default application; reason 'not-openable' for a type that is downloaded instead. */
  openFile(payload: { fileId: string }): Promise<EvidenceLinkResult<{ opened: true }>>;
  /** Changes nothing: tells the other windows of the app that a file was uploaded, so their Vault lists refresh. */
  filesAdded(payload: Record<string, never>): Promise<EvidenceLinkResult<{ announced: true }>>;
}

export const UNAVAILABLE: EvidenceLinkFailure = {
  ok: false,
  reason: 'unavailable',
  message: 'Evidence links are not available.',
};

/** The service's own wording for a failure (electron/evidence-links.cjs), so the screen says one thing. */
export const FAILED_MESSAGE = 'This could not be done. Try again.';

function bridge(): Partial<EvidenceLinksBridge> | undefined {
  return (globalThis as unknown as { electronAPI?: { evidenceLinks?: Partial<EvidenceLinksBridge> } }).electronAPI?.evidenceLinks;
}

/** A thrown error or an unreadable answer becomes a plain failure; the error itself goes to the console only. */
async function call<K extends keyof EvidenceLinksBridge>(
  name: K,
  payload: Parameters<EvidenceLinksBridge[K]>[0],
): Promise<Awaited<ReturnType<EvidenceLinksBridge[K]>> | EvidenceLinkFailure> {
  const fn = bridge()?.[name] as ((p: typeof payload) => ReturnType<EvidenceLinksBridge[K]>) | undefined;
  if (typeof fn !== 'function') return UNAVAILABLE;
  try {
    const answer = await fn(payload);
    if (!answer || typeof answer !== 'object' || typeof (answer as { ok?: unknown }).ok !== 'boolean') {
      return { ok: false, reason: 'failed', message: FAILED_MESSAGE };
    }
    if (answer.ok === false && !answer.message) return { ...answer, message: FAILED_MESSAGE };
    return answer as Awaited<ReturnType<EvidenceLinksBridge[K]>>;
  } catch (error) {
    console.error(`evidenceLinks.${String(name)} failed:`, error);
    return { ok: false, reason: 'failed', message: FAILED_MESSAGE };
  }
}

export const evidenceLinksApi = {
  list: (place: EvidencePlace) => call('list', { place }),
  listExecution: (programId: string) => call('listExecution', { programId }),
  usage: (engagementId: string) => call('usage', { engagementId }),
  usageOf: (fileId: string) => call('usageOf', { fileId }),
  add: (place: EvidencePlace, fileIds: string[]) => call('add', { place, fileIds }),
  remove: (place: EvidencePlace, fileId: string) => call('remove', { place, fileId }),
  deleteCheck: (fileId: string) => call('deleteCheck', { fileId }),
  deleteFile: (fileId: string, shownUses: string[]) => call('deleteFile', { fileId, shownUses }),
  openFile: (fileId: string) => call('openFile', { fileId }),
  filesAdded: () => call('filesAdded', {}),
};

// ---------------------------------------------------------------------------------------------------------------
// Window events

/** Raised by the kit after add, remove and delete; detail `{ engagementId }`. */
export const EVIDENCE_LINKS_CHANGED_EVENT = 'vera:evidence-links-changed';
/** Raised by useEvidenceFiles after an upload or delete (src/hooks/useEvidenceFiles.ts). */
export const EVIDENCE_FILES_CHANGED_EVENT = 'vera:evidence-files-changed';

export interface EvidenceLinksChangedDetail {
  engagementId: string | null;
}

export function announceLinksChanged(engagementId: string | null | undefined): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<EvidenceLinksChangedDetail>(EVIDENCE_LINKS_CHANGED_EVENT, { detail: { engagementId: engagementId ?? null } }),
  );
}

export function announceFilesChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVIDENCE_FILES_CHANGED_EVENT));
}

/** What the main process sends this window when another window of the app changed links or deleted a file. */
export interface OtherWindowChange {
  links?: boolean;
  files?: boolean;
}

type SubscribeToOtherWindows = (listener: (change: OtherWindowChange) => void) => () => void;

/** Turns a change made in another window into this window's own events, so every list here refreshes. */
export function announceOtherWindowChange(change: OtherWindowChange | null | undefined): void {
  if (change?.links) announceLinksChanged(null);
  if (change?.files) announceFilesChanged();
}

let stopRelay: (() => void) | null = null;

/** Listens once per window for changes made in other windows (the bridge's onChanged). `subscribe` is for tests. */
export function relayOtherWindowChanges(
  subscribe: SubscribeToOtherWindows | undefined = (bridge() as { onChanged?: SubscribeToOtherWindows } | undefined)?.onChanged,
): () => void {
  if (stopRelay) return stopRelay;
  if (typeof subscribe !== 'function') return () => {};
  const unsubscribe = subscribe(announceOtherWindowChange);
  stopRelay = () => {
    stopRelay = null;
    if (typeof unsubscribe === 'function') unsubscribe();
  };
  return stopRelay;
}

relayOtherWindowChanges();

/** The key of one use, as deleteFile's shownUses expects: "ae-box:123". */
export const evidenceUseKey = (use: Pick<EvidenceUse, 'kind' | 'id'>) => `${use.kind}:${use.id}`;

/** "ae-box:123", or null without a place. */
export const placeKey = (place: EvidencePlace | null | undefined) => (place && place.kind && place.id ? `${place.kind}:${place.id}` : null);
