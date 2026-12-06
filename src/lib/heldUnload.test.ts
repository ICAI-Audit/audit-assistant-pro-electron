import { describe, expect, it, vi } from 'vitest';
import { createHeldQuestion, finishHeldUnload, forgetHeldClose, heldUnloadWasClose } from './heldUnload';

const steps = (take?: () => Promise<boolean>) => {
  const calls: string[] = [];
  const timers: (() => void)[] = [];
  return {
    calls,
    timers,
    options: {
      allow: () => calls.push('allow'),
      disallow: () => calls.push('disallow'),
      close: () => calls.push('close'),
      reload: () => calls.push('reload'),
      later: (run: () => void) => { timers.push(run); },
      take,
    },
  };
};

describe('held unload (T-143: a reload after the question reloads, a close closes)', () => {
  it('closes the window when the held unload was a close', async () => {
    const s = steps(async () => true);
    expect(await finishHeldUnload(s.options)).toBe('close');
    expect(s.calls).toEqual(['allow', 'close']);
  });

  it('reloads, and never closes, when it was a reload', async () => {
    const s = steps(async () => false);
    expect(await finishHeldUnload(s.options)).toBe('reload');
    expect(s.calls).toEqual(['allow', 'reload']);
  });

  it('closes as before without the app, or when the app does not answer', async () => {
    const without = steps(undefined);
    without.options.take = undefined;
    expect(await finishHeldUnload({ ...without.options, take: undefined })).toBe('close');
    expect(await heldUnloadWasClose(async () => { throw new Error('gone'); })).toBe(true);
  });

  it('asks again on the next unload when the window is still there a moment later', async () => {
    const s = steps(async () => true);
    await finishHeldUnload(s.options);
    expect(s.timers).toHaveLength(1);
    s.timers[0]();
    expect(s.calls).toEqual(['allow', 'close', 'disallow']);
  });

  it('Stay forgets the held close and changes nothing else', async () => {
    const take = vi.fn(async () => true);
    forgetHeldClose(take);
    await Promise.resolve();
    await Promise.resolve();
    expect(take).toHaveBeenCalledTimes(1);
    expect(() => forgetHeldClose(undefined)).not.toThrow();
  });
});

describe('held question (T-143 closing wave D-7: no close or reload goes through without the question)', () => {
  const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
  const leaveSteps = (calls: string[]) => ({
    allow: () => calls.push('allow'),
    disallow: () => calls.push('disallow'),
    close: () => calls.push('close'),
    reload: () => calls.push('reload'),
    later: () => undefined,
  });

  it('Escape or a click outside is Stay: the screen asks again next time and the held close is forgotten', async () => {
    const take = vi.fn(async () => true);
    const question = createHeldQuestion(take);
    expect(await question.asked()).toBe(true);
    const stays: string[] = [];
    expect(question.dismissed(() => stays.push('stay'))).toBe(true);
    await flush();
    expect(stays).toEqual(['stay']);
    // Read once when asked, and forgotten once more on Stay: nothing is left for a later reload.
    expect(take).toHaveBeenCalledTimes(2);
  });

  it('a reload after a dismissed question reloads: the close intent read when asked is not used again', async () => {
    let closeAsked = true;
    const take = vi.fn(async () => { const asked = closeAsked; closeAsked = false; return asked; });
    const question = createHeldQuestion(take);
    await question.asked();
    question.dismissed(() => undefined);
    await flush();
    // Later the user reloads; the question shows again and the app says it was not a close.
    expect(await question.asked()).toBe(false);
    const calls: string[] = [];
    expect(await question.leave(leaveSteps(calls))).toBe('reload');
    expect(calls).toEqual(['allow', 'reload']);
  });

  it('leaving uses what was read when the question showed, so a later close of the window cannot turn a reload into a close', async () => {
    let closeAsked = false;
    const take = vi.fn(async () => { const asked = closeAsked; closeAsked = false; return asked; });
    const question = createHeldQuestion(take);
    expect(await question.asked()).toBe(false);
    closeAsked = true;
    const calls: string[] = [];
    expect(await question.leave(leaveSteps(calls))).toBe('reload');
    expect(calls).toEqual(['allow', 'reload']);
    expect(take).toHaveBeenCalledTimes(1);
  });

  it('a close asked closes; the dialog putting itself away after "without saving" is not taken for Stay', async () => {
    const take = vi.fn(async () => true);
    const question = createHeldQuestion(take);
    await question.asked();
    const calls: string[] = [];
    const stays: string[] = [];
    const leaving = question.leave(leaveSteps(calls));
    expect(question.dismissed(() => stays.push('stay'))).toBe(false);
    expect(await leaving).toBe('close');
    await flush();
    expect(calls).toEqual(['allow', 'close']);
    expect(stays).toEqual([]);
    expect(take).toHaveBeenCalledTimes(1);
  });

  it('a question shown again after leaving did not take the window away is Stay when put away', async () => {
    const question = createHeldQuestion(async () => true);
    await question.asked();
    await question.leave(leaveSteps([]));
    question.dismissed(() => undefined);
    await question.asked();
    const stays: string[] = [];
    expect(question.dismissed(() => stays.push('stay'))).toBe(true);
    expect(stays).toEqual(['stay']);
  });

  it('without the app (a plain browser) a leave closes, as before', async () => {
    const question = createHeldQuestion(undefined);
    expect(await question.asked()).toBe(true);
    const calls: string[] = [];
    expect(await question.leave(leaveSteps(calls))).toBe('close');
  });
});

describe('held question while it is showing (T-143 last fixes: a second close or reload never goes through unanswered)', () => {
  const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
  // The app's main process: a close of the window is recorded, a reload is not; the screen takes it once.
  const makeApp = () => {
    let closeAsked = false;
    const take = vi.fn(async () => { const asked = closeAsked; closeAsked = false; return asked; });
    return { take, close: () => { closeAsked = true; } };
  };
  // A screen's beforeunload as Form No. 26 runs it: allowed goes through; while asking, held again with no new
  // question; otherwise held and asked.
  const makeScreen = (question: ReturnType<typeof createHeldQuestion>) => {
    const screen = { allowed: false, questions: 0, held: 0, went: 0 };
    const unload = () => {
      if (screen.allowed) { screen.went += 1; return; }
      screen.held += 1;
      if (question.asking()) return;
      screen.questions += 1;
      void question.asked();
    };
    const steps = (calls: string[]) => ({
      allow: () => { screen.allowed = true; calls.push('allow'); },
      disallow: () => { screen.allowed = false; },
      close: () => { calls.push('close'); unload(); },
      reload: () => { calls.push('reload'); unload(); },
      later: () => undefined,
    });
    return { screen, unload, steps };
  };

  it('a second close while the question shows is held again: the same question stays, nothing goes through', async () => {
    const app = makeApp();
    const question = createHeldQuestion(app.take);
    const { screen, unload } = makeScreen(question);
    app.close(); unload();
    await flush();
    app.close(); unload();
    app.close(); unload();
    expect(question.asking()).toBe(true);
    expect(screen).toMatchObject({ questions: 1, held: 3, went: 0 });
  });

  it('a reload while the close question shows is held again, and leaving still closes (what was asked)', async () => {
    const app = makeApp();
    const question = createHeldQuestion(app.take);
    const { screen, unload, steps } = makeScreen(question);
    app.close(); unload();
    await flush();
    unload();
    expect(screen).toMatchObject({ questions: 1, held: 2, went: 0 });
    const calls: string[] = [];
    expect(await question.leave(steps(calls))).toBe('close');
    expect(calls).toEqual(['allow', 'close']);
  });

  it('close, then Stay, then close again: the question shows again', async () => {
    const app = makeApp();
    const question = createHeldQuestion(app.take);
    const { screen, unload } = makeScreen(question);
    app.close(); unload();
    await flush();
    expect(question.dismissed(() => undefined)).toBe(true);
    expect(question.asking()).toBe(false);
    app.close(); unload();
    expect(question.asking()).toBe(true);
    expect(screen).toMatchObject({ questions: 2, held: 2, went: 0 });
  });

  it('D-C1: close, the question put away by a click outside, then Ctrl+R: held and asked again, in reload words', async () => {
    const app = makeApp();
    const question = createHeldQuestion(app.take);
    const { screen, unload } = makeScreen(question);
    app.close(); unload();
    await flush();
    expect(question.dismissed(() => undefined)).toBe(true);
    await flush();
    expect(question.asking()).toBe(false);
    unload();
    expect(question.asking()).toBe(true);
    expect(await question.asked()).toBe(false);
    expect(screen).toMatchObject({ questions: 2, held: 2, went: 0 });
  });

  it('a failed hold met by a second X asks once, in close words, and leaving closes (review Minor 1)', async () => {
    const app = makeApp();
    const question = createHeldQuestion(app.take);
    let questions = 0;
    // Form No. 26's showCloseWarning: the question already showing stays as it is.
    const showCloseWarning = () => {
      if (question.asking()) return;
      questions += 1;
      void question.asked();
    };
    app.close(); // X: held for the save (no question yet)
    app.close(); // X again: the save has failed meanwhile, so the question shows
    showCloseWarning();
    await flush();
    showCloseWarning(); // the first save now answers "not saved"
    await flush();
    expect(questions).toBe(1);
    const calls: string[] = [];
    expect(await question.leave({ allow: () => calls.push('allow'), disallow: () => undefined, close: () => calls.push('close'), reload: () => calls.push('reload'), later: () => undefined })).toBe('close');
    expect(calls).toEqual(['allow', 'close']);
  });

  it('a confirmed close goes through exactly once, even after a second close while asking', async () => {
    const app = makeApp();
    const question = createHeldQuestion(app.take);
    const { screen, unload, steps } = makeScreen(question);
    app.close(); unload();
    await flush();
    app.close(); unload();
    const calls: string[] = [];
    const leaving = question.leave(steps(calls));
    expect(question.asking()).toBe(false);
    expect(question.dismissed(() => undefined)).toBe(false);
    expect(await leaving).toBe('close');
    expect(calls).toEqual(['allow', 'close']);
    expect(screen).toMatchObject({ questions: 1, held: 2, went: 1 });
  });
});
