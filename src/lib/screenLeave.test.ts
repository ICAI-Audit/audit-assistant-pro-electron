import { describe, expect, it } from 'vitest';
import {
  createLeaveGate,
  createUnsavedLeaveCheck,
  guardNavigator,
  LEAVE_AFTER_LOSS_MS,
  LEAVE_SAVE_WAIT_MS,
  type GuardableNavigator,
  type ScreenLeavePurpose,
} from './screenLeave';

const FORM = '/tax-audit';

/**
 * React Router's hash history over a window, as far as the gate sees it: push and replace move at once; go is
 * asynchronous and lands with the router's own popstate listener, which draws the new page at once (the open screen
 * unmounts there and then). The window's own Back and Forward are not held by the gate (known limit), so they are not
 * modelled here.
 */
function makeWindow(entries: string[], start: number, onRouterMove: (path: string) => void) {
  const stack = [...entries];
  let index = start;
  let routerPath = stack[index];
  const move = () => {
    routerPath = stack[index];
    onRouterMove(routerPath);
  };
  const pathOf = (to: unknown) => (typeof to === 'string' ? to : `${(to as { pathname: string }).pathname}${(to as { search?: string }).search ?? ''}`);
  const navigator: GuardableNavigator = {
    push(to) {
      stack.splice(index + 1, stack.length, pathOf(to));
      index += 1;
      move();
    },
    replace(to) {
      stack[index] = pathOf(to);
      move();
    },
    go(delta) {
      setTimeout(() => {
        const target = index + delta;
        if (delta === 0 || target < 0 || target >= stack.length) return;
        index = target;
        move();
      }, 0);
    },
  };
  return {
    navigator,
    address: () => stack[index],
    router: () => routerPath,
  };
}

// A screen like Form No. 26: text that may be unsaved, a save that may fail or never answer, a question the test answers.
function makeScreen(options: { unsaved: boolean; save: 'works' | 'fails' | 'never' }) {
  const screen = {
    unsaved: options.unsaved,
    save: options.save,
    saves: 0,
    asks: [] as ScreenLeavePurpose[],
    answer: null as ((leave: boolean) => void) | null,
    closeOpen: false,
    closeWaiters: [] as (() => void)[],
    timeUp: null as (() => void) | null,
    clock: 0,
    mounted: true,
    lost: false,
  };
  const check = createUnsavedLeaveCheck({
    unsaved: () => screen.unsaved,
    save: () => {
      screen.saves += 1;
      if (screen.save === 'never') return new Promise<boolean>(() => undefined);
      if (screen.save === 'works') screen.unsaved = false;
      return Promise.resolve(screen.save === 'works');
    },
    ask: (purpose) => {
      screen.asks.push(purpose);
      return new Promise<boolean>((resolve) => {
        screen.answer = resolve;
      });
    },
    closeQuestion: () => (screen.closeOpen ? new Promise<void>((resolve) => screen.closeWaiters.push(resolve)) : null),
    now: () => screen.clock,
    wait: () =>
      new Promise<void>((resolve) => {
        screen.timeUp = resolve;
      }),
  });
  return { screen, check };
}

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

function setup(options: { unsaved: boolean; save: 'works' | 'fails' | 'never' }, entries = ['/', FORM], start = 1) {
  const gate = createLeaveGate();
  const { screen, check } = makeScreen(options);
  const stopCheck = gate.register(check);
  const w = makeWindow(entries, start, (path) => {
    // React draws the new page: Form No. 26 unmounts, its check goes, unsaved text is lost.
    if (path.split('?')[0] === FORM || !screen.mounted) return;
    screen.mounted = false;
    if (screen.unsaved) screen.lost = true;
    stopCheck();
  });
  const undo = guardNavigator(w.navigator, gate, { path: w.address });
  return { gate, screen, w, undo };
}

type Harness = ReturnType<typeof setup>;
// Every way of leaving Form No. 26. A change of assignment and Log Out ask the gate itself (EngagementContext).
const ROUTES: { name: string; leave: (h: Harness, done: () => void) => void; to: string; purpose?: ScreenLeavePurpose }[] = [
  { name: 'a sidebar link', leave: (h) => h.w.navigator.push({ pathname: '/', search: '', hash: '' }), to: '/' },
  { name: 'the Ctrl+R shortcut (Risk Register)', leave: (h) => h.w.navigator.push({ pathname: '/risks', search: '', hash: '' }), to: '/risks' },
  { name: 'a Global Search result', leave: (h) => h.w.navigator.push('/evidence-vault?file=f1'), to: '/evidence-vault?file=f1' },
  { name: 'a breadcrumb', leave: (h) => h.w.navigator.push('/engagements'), to: '/engagements' },
  { name: 'a redirect (replace)', leave: (h) => h.w.navigator.replace('/select-engagement'), to: '/select-engagement' },
  { name: 'the in-app back button', leave: (h) => h.w.navigator.go(-1), to: '/' },
  { name: 'switching assignment', leave: (h, done) => void Promise.resolve(h.gate.request(done)), to: 'switched' },
  { name: 'Log Out', leave: (h, done) => void Promise.resolve(h.gate.request(done, 'sign-out')), to: 'switched', purpose: 'sign-out' },
];

function start(options: { unsaved: boolean; save: 'works' | 'fails' | 'never' }, route: (typeof ROUTES)[number]) {
  const h = setup(options);
  let switched = false;
  route.leave(h, () => {
    switched = true;
  });
  const where = () => (route.to === 'switched' ? (switched ? 'switched' : h.w.router()) : h.w.router());
  return { ...h, where };
}

describe('leaving a screen with unsaved text inside the app (T-143 F-1, F-2)', () => {
  for (const route of ROUTES) {
    describe(route.name, () => {
      it('is allowed when nothing is unsaved (no save, no question)', async () => {
        const h = start({ unsaved: false, save: 'works' }, route);
        await settle();
        expect(h.where()).toBe(route.to);
        expect(h.screen.saves).toBe(0);
        expect(h.screen.asks).toEqual([]);
      });

      it('saves first, then leaves when the save worked (no question, nothing lost)', async () => {
        const h = start({ unsaved: true, save: 'works' }, route);
        await settle();
        expect(h.screen.saves).toBe(1);
        expect(h.screen.asks).toEqual([]);
        expect(h.where()).toBe(route.to);
        expect(h.screen.lost).toBe(false);
      });

      it('asks once when the save fails; the page and the address stay until the answer', async () => {
        const h = start({ unsaved: true, save: 'fails' }, route);
        await settle();
        expect(h.screen.saves).toBe(1);
        expect(h.screen.asks).toEqual([route.purpose ?? 'move']);
        expect(h.where()).toBe(FORM);
        expect(h.w.address()).toBe(FORM);
        expect(h.screen.mounted).toBe(true);
      });

      it('Stay keeps the screen, the text and the address', async () => {
        const h = start({ unsaved: true, save: 'fails' }, route);
        await settle();
        h.screen.answer?.(false);
        await settle();
        expect(h.where()).toBe(FORM);
        expect(h.w.address()).toBe(FORM);
        expect(h.screen.mounted).toBe(true);
        expect(h.screen.lost).toBe(false);
        expect(h.screen.asks).toHaveLength(1);
      });

      it('leave goes where asked, once, and loses the entry; the next move at once does not ask again', async () => {
        const h = start({ unsaved: true, save: 'fails' }, route);
        await settle();
        h.screen.answer?.(true);
        await settle();
        expect(h.where()).toBe(route.to);
        if (route.to !== 'switched') expect(h.w.address()).toBe(route.to);
        expect(h.screen.asks).toHaveLength(1);
        expect(h.gate.request(() => undefined)).toBe(true);
      });
    });
  }

  it('while the window\'s "Close without saving?" shows, a shortcut and a link wait for it and then stay', async () => {
    const h = setup({ unsaved: true, save: 'fails' });
    h.screen.closeOpen = true;
    h.w.navigator.push('/risks');
    h.w.navigator.push('/');
    await settle();
    expect(h.w.router()).toBe(FORM);
    expect(h.w.address()).toBe(FORM);
    expect(h.screen.saves).toBe(0);
    expect(h.screen.asks).toEqual([]);
    expect(h.screen.closeWaiters).toHaveLength(1);
    // Stay (or Escape, or Close without saving: the window goes).
    h.screen.closeOpen = false;
    h.screen.closeWaiters.splice(0).forEach((resolve) => resolve());
    await settle();
    expect(h.w.router()).toBe(FORM);
    expect(h.screen.mounted).toBe(true);
    expect(h.screen.asks).toEqual([]);
  });

  it(`a save that never answers is taken as failed after ${LEAVE_SAVE_WAIT_MS / 1000} s: the question is asked`, async () => {
    const h = setup({ unsaved: true, save: 'never' });
    h.w.navigator.push('/risks');
    await settle();
    expect(h.screen.asks).toEqual([]);
    expect(h.w.router()).toBe(FORM);
    h.screen.timeUp?.();
    await settle();
    expect(h.screen.asks).toEqual(['move']);
    h.screen.answer?.(true);
    await settle();
    expect(h.w.router()).toBe('/risks');
  });

  it('later unsaved text asks again once the short pass after a loss is over', async () => {
    const { screen, check } = makeScreen({ unsaved: true, save: 'fails' });
    const first = check('move');
    await settle();
    screen.answer?.(true);
    expect(await first).toBe(true);
    expect(check('move')).toBe(true);
    screen.clock += LEAVE_AFTER_LOSS_MS;
    void check('move');
    await settle();
    expect(screen.asks).toHaveLength(2);
  });

  it('a move within the same page (another clause of the open form) goes at once', () => {
    const h = setup({ unsaved: true, save: 'fails' });
    h.w.navigator.push({ pathname: FORM, search: '?clause=f26_p6', hash: '' });
    expect(h.w.router()).toBe(`${FORM}?clause=f26_p6`);
    expect(h.screen.saves).toBe(0);
  });

  it('undo gives the navigator back', async () => {
    const h = setup({ unsaved: true, save: 'fails' });
    const push = h.w.navigator.push;
    h.undo();
    expect(h.w.navigator.push).not.toBe(push);
    h.w.navigator.push('/risks');
    expect(h.w.router()).toBe('/risks');
  });

  it('a save that throws counts as failed: the question is asked', async () => {
    let asked = 0;
    const check = createUnsavedLeaveCheck({
      unsaved: () => true,
      save: () => Promise.reject(new Error('disk')),
      ask: async () => {
        asked += 1;
        return false;
      },
      wait: () => new Promise<void>(() => undefined),
    });
    expect(await check('move')).toBe(false);
    expect(asked).toBe(1);
  });
});
