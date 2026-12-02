import { describe, expect, it, vi } from 'vitest';
import { subscribeHelpMenu } from './helpMenu';

describe('Help > Help Centre menu bridge (T-126)', () => {
  it('opens the Help Centre when the menu item is chosen, and unsubscribes', () => {
    let fire: (() => void) | undefined;
    const off = vi.fn();
    const api = { onOpenHelpCentre: vi.fn((listener: () => void) => { fire = listener; return off; }) };
    const open = vi.fn();

    const unsubscribe = subscribeHelpMenu(api, open);
    expect(api.onOpenHelpCentre).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    fire?.();
    expect(open).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('does nothing without the desktop bridge', () => {
    const open = vi.fn();
    expect(() => subscribeHelpMenu(undefined, open)()).not.toThrow();
    expect(() => subscribeHelpMenu({}, open)()).not.toThrow();
    expect(open).not.toHaveBeenCalled();
  });
});
