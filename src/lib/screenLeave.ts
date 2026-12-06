// T-143 (F-1, F-2): leaving a screen inside the app while it holds text that is not saved. Every way of moving inside
// the app ends in the router's navigator (a sidebar link, a keyboard shortcut such as Ctrl+R for Risk Register, Global
// Search, a breadcrumb, an in-app back button) or in a change of assignment or Log Out (EngagementContext). All ask one
// gate first; a screen that would lose text (Form No. 26) registers a check with it. The router is not a data router,
// so React Router's own blocker is not available; the gate wraps the navigator instead (EngagementContext installs it).
// The window's own Back and Forward are not held (see guardNavigator).

/** Why the screen is left: a move inside the app, or Log Out (the question then says so). */
export type ScreenLeavePurpose = 'move' | 'sign-out';

/** True (at once, or later) when leaving may go on; false when the user stays. */
export type LeaveCheck = (purpose: ScreenLeavePurpose) => boolean | Promise<boolean>;

export interface LeaveGate {
  register(check: LeaveCheck): () => void;
  /**
   * Runs `go` when every check lets the user leave: at once (returns true) when none has anything to lose, otherwise
   * after the saves and any question (the promise says whether it went). A request made while an earlier one is
   * still waiting waits for the same answer, and only the latest `go` runs: nothing goes through beneath a question.
   */
  request(go: () => void, purpose?: ScreenLeavePurpose): boolean | Promise<boolean>;
}

export function createLeaveGate(): LeaveGate {
  const checks = new Set<LeaveCheck>();
  let running: Promise<boolean> | null = null;
  let next: (() => void) | null = null;
  const ask = (check: LeaveCheck, purpose: ScreenLeavePurpose): boolean | Promise<boolean> => {
    try {
      return check(purpose);
    } catch {
      return false;
    }
  };
  return {
    register(check) {
      checks.add(check);
      return () => {
        checks.delete(check);
      };
    },
    request(go, purpose = 'move') {
      if (running) {
        next = go;
        return running;
      }
      const list = [...checks];
      for (let index = 0; index < list.length; index += 1) {
        const answer = ask(list[index], purpose);
        if (answer === true) continue;
        if (answer === false) return false;
        next = go;
        const rest = list.slice(index + 1);
        running = (async () => {
          if (!(await answer)) return false;
          for (const check of rest) if (checks.has(check) && !(await ask(check, purpose))) return false;
          return true;
        })()
          .catch(() => false)
          .then((ok) => {
            running = null;
            const latest = next;
            next = null;
            if (ok) latest?.();
            return ok;
          });
        return running;
      }
      go();
      return true;
    },
  };
}

/** After the user chose to leave and lose the text, the moves that follow at once (a change of assignment, then its page) do not ask again. */
export const LEAVE_AFTER_LOSS_MS = 2000;
/** A save that has not answered after this long counts as failed: the question is asked (it never holds a move silently). */
export const LEAVE_SAVE_WAIT_MS = 5000;

export interface UnsavedLeaveSteps {
  /** Commits what is being typed (the focused answer), so it counts. */
  commit?(): void;
  /** True while the screen holds text that is not saved yet, or could not be saved. */
  unsaved(): boolean;
  /** Tries to save; true when saved. */
  save(): Promise<boolean>;
  /** The question, in the words for the purpose; true when the user chose to leave (the entry is lost), false for Stay. */
  ask(purpose: ScreenLeavePurpose): Promise<boolean>;
  /** The window's "Close without saving?" is showing: resolves once it is answered; the move then does not go. */
  closeQuestion?(): Promise<unknown> | null;
  now?(): number;
  /** Resolves after `ms` (the save's time limit); setTimeout unless given. */
  wait?(ms: number): Promise<void>;
}

/**
 * The check of a screen whose unsaved text leaving would lose: nothing unsaved → leave at once; otherwise save first
 * and leave when the save worked; when it failed, did not answer within LEAVE_SAVE_WAIT_MS, or cannot be tried, ask
 * once: Stay keeps the screen and the text, leave loses it. While the window's own close question shows, the move waits
 * for its answer and then stays.
 */
export function createUnsavedLeaveCheck(steps: UnsavedLeaveSteps): LeaveCheck {
  const now = steps.now ?? (() => Date.now());
  const wait = steps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let lostAt = Number.NEGATIVE_INFINITY;
  const waitForClose = () => {
    const waiting = steps.closeQuestion?.();
    return waiting ? Promise.resolve(waiting).then(() => false, () => false) : null;
  };
  return (purpose) => {
    const waiting = waitForClose();
    if (waiting) return waiting;
    if (now() - lostAt < LEAVE_AFTER_LOSS_MS) return true;
    steps.commit?.();
    if (!steps.unsaved()) return true;
    return (async () => {
      const saved = await Promise.race([steps.save().catch(() => false), wait(LEAVE_SAVE_WAIT_MS).then(() => false)]);
      if (saved && !steps.unsaved()) return true;
      // The window's question may have opened while the save was out: it is answered first.
      const meanwhile = waitForClose();
      if (meanwhile) return meanwhile;
      if (!(await steps.ask(purpose).catch(() => false))) return false;
      lostAt = now();
      return true;
    })();
  };
}

/** The navigator of React Router (its history), as far as the gate needs it. */
export interface GuardableNavigator {
  push(to: unknown, ...rest: unknown[]): void;
  replace(to: unknown, ...rest: unknown[]): void;
  go(delta: number): void;
}

const pathnameOf = (to: unknown, base: string): string => {
  if (typeof to === 'string') return to.split(/[?#]/)[0] || base;
  if (to && typeof to === 'object' && typeof (to as { pathname?: unknown }).pathname === 'string') return (to as { pathname: string }).pathname;
  return base;
};

/**
 * Puts the gate in front of the navigator: push, replace and go ask it first (a move within the same page, such as
 * Global Search opening another clause of the open form, loses nothing and goes at once). Returns the undo.
 *
 * Known limit: the window's own Back and Forward (a mouse side button, history.back()) are not held. They do not go
 * through the navigator: the browser moves first and React Router's popstate listener, added before any of ours (and
 * run first in this Electron even against a capture listener), draws the new page at once, so the screen is gone
 * before the gate could ask.
 */
export function guardNavigator(navigator: GuardableNavigator, gate: LeaveGate, place: { path(): string }): () => void {
  const original = { push: navigator.push, replace: navigator.replace, go: navigator.go };
  const samePage = (to: unknown) => {
    const here = pathnameOf(place.path(), '/');
    return pathnameOf(to, here) === here;
  };
  navigator.push = (to: unknown, ...rest: unknown[]) => {
    const go = () => original.push.call(navigator, to, ...rest);
    if (samePage(to)) go();
    else void gate.request(go);
  };
  navigator.replace = (to: unknown, ...rest: unknown[]) => {
    const go = () => original.replace.call(navigator, to, ...rest);
    if (samePage(to)) go();
    else void gate.request(go);
  };
  navigator.go = (delta: number) => {
    void gate.request(() => original.go.call(navigator, delta));
  };
  return () => {
    navigator.push = original.push;
    navigator.replace = original.replace;
    navigator.go = original.go;
  };
}
