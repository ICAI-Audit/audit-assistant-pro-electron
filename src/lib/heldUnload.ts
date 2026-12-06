// T-143 (lane A follow-up): a screen that holds the window's unload with its own question (Audit Execution's
// "Unsaved text", Form No. 26's "Close without saving?") must, once the user lets it go, do what was asked: close the
// window after a close, reload after a reload. The page cannot tell the two apart, so the app's main process records
// a close of the window (electron/main.cjs, app:takeCloseIntent) and is asked here.

type TakeCloseIntent = () => Promise<boolean>;

const bridge = (): TakeCloseIntent | undefined =>
  (globalThis as unknown as { electronAPI?: { app?: { takeCloseIntent?: TakeCloseIntent } } }).electronAPI?.app?.takeCloseIntent;

/** True when the held unload was a close of the window. Without the app's answer (a plain browser): a close, as before. */
export async function heldUnloadWasClose(take: TakeCloseIntent | undefined = bridge()): Promise<boolean> {
  if (typeof take !== 'function') return true;
  try {
    return (await take()) !== false;
  } catch {
    return true;
  }
}

export interface FinishHeldUnloadSteps {
  /** Lets the next unload through without asking (the screen's own flag). */
  allow: () => void;
  /** Asks again on the next unload; run when the window is still there a moment later. */
  disallow: () => void;
  close?: () => void;
  reload?: () => void;
  later?: (run: () => void, ms: number) => void;
  take?: TakeCloseIntent;
}

/** After the user let the held unload go: close the window after a close, reload after a reload. */
export async function finishHeldUnload({
  allow,
  disallow,
  close = () => window.close(),
  reload = () => window.location.reload(),
  later = (run, ms) => { window.setTimeout(run, ms); },
  take = bridge(),
}: FinishHeldUnloadSteps): Promise<'close' | 'reload'> {
  allow();
  const closing = await heldUnloadWasClose(take);
  if (closing) close();
  else reload();
  later(disallow, 2000);
  return closing ? 'close' : 'reload';
}

/** "Stay": the window and its text stay; the held close is forgotten, so a later reload is not taken for a close. */
export function forgetHeldClose(take: TakeCloseIntent | undefined = bridge()): void {
  if (typeof take !== 'function') return;
  void Promise.resolve()
    .then(take)
    .catch(() => undefined);
}

export interface HeldQuestion {
  /**
   * The question is about to show: reads now whether the held unload was a close (and so forgets it in the app), so
   * the question can say "close" or "reload" and no close intent outlives it.
   */
  asked(): Promise<boolean>;
  /** The user chose to leave: closes after a close, reloads after a reload, by what `asked` read. */
  leave(steps: Omit<FinishHeldUnloadSteps, 'take'>): Promise<'close' | 'reload'>;
  /**
   * The question was put away. Unless the user chose to leave, that is Stay, however it was put away (the Stay
   * button, Escape, a click outside): `onStay` runs and any close held since is forgotten. True when it was Stay.
   */
  dismissed(onStay: () => void): boolean;
  /**
   * True from `asked` until the user answers (leave or Stay). While it is true every further close or reload is held
   * again and the same question stays; it never goes through unanswered (T-143 last fixes, Minor 1).
   */
  asking(): boolean;
}

/**
 * T-143 closing wave (D-7, fix round 1 Minor-1): one question that holds the window's unload. Closes the paths where a
 * close intent outlived the question (put away with Escape or a click outside), so a later reload closed the window.
 */
export function createHeldQuestion(take: TakeCloseIntent | undefined = bridge()): HeldQuestion {
  let intent: Promise<boolean> | null = null;
  let leaving = false;
  let open = false;
  return {
    asked() {
      leaving = false;
      open = true;
      intent = heldUnloadWasClose(take);
      return intent;
    },
    leave(steps) {
      leaving = true;
      open = false;
      const known = intent ?? heldUnloadWasClose(take);
      intent = null;
      return finishHeldUnload({ ...steps, take: () => known });
    },
    dismissed(onStay) {
      if (leaving) {
        leaving = false;
        return false;
      }
      intent = null;
      open = false;
      onStay();
      forgetHeldClose(take);
      return true;
    },
    asking() {
      return open;
    },
  };
}
