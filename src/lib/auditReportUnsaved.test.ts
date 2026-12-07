import { describe, expect, it, vi } from 'vitest';
import { createUnsavedRegistry, sameHtml, type UnsavedSource } from './auditReportUnsaved';

function source(over: Partial<UnsavedSource> = {}) {
  return {
    label: 'Opinion',
    isDirty: vi.fn(() => true),
    save: vi.fn(async () => true),
    discard: vi.fn(),
    canSave: vi.fn(() => true),
    ...over,
  };
}

describe('auditReportUnsaved registry', () => {
  it('nothing dirty: resolves true and does not ask', async () => {
    const reg = createUnsavedRegistry();
    const asker = vi.fn(async () => 'stay' as const);
    reg.setAsker(asker);
    reg.register(source({ isDirty: vi.fn(() => false) }));
    expect(reg.hasUnsaved()).toBe(false);
    expect(await reg.confirmLeave()).toBe(true);
    expect(asker).not.toHaveBeenCalled();
  });

  it('dirty with no asker: true', async () => {
    const reg = createUnsavedRegistry();
    reg.register(source());
    expect(reg.hasUnsaved()).toBe(true);
    expect(await reg.confirmLeave()).toBe(true);
  });

  it('stay: false, nothing called', async () => {
    const reg = createUnsavedRegistry();
    const s = source();
    reg.register(s);
    reg.setAsker(async () => 'stay');
    expect(await reg.confirmLeave()).toBe(false);
    expect(s.save).not.toHaveBeenCalled();
    expect(s.discard).not.toHaveBeenCalled();
  });

  it('discard: true, discard once, no save', async () => {
    const reg = createUnsavedRegistry();
    const s = source();
    reg.register(s);
    reg.setAsker(async () => 'discard');
    expect(await reg.confirmLeave()).toBe(true);
    expect(s.discard).toHaveBeenCalledTimes(1);
    expect(s.save).not.toHaveBeenCalled();
  });

  it('save that succeeds: true', async () => {
    const reg = createUnsavedRegistry();
    let dirty = true;
    const s = source({ isDirty: vi.fn(() => dirty), save: vi.fn(async () => { dirty = false; return true; }) });
    reg.register(s);
    reg.setAsker(async () => 'save');
    expect(await reg.confirmLeave()).toBe(true);
    expect(s.save).toHaveBeenCalledTimes(1);
  });

  it('save that is refused: false, no discard', async () => {
    const reg = createUnsavedRegistry();
    const s = source({ save: vi.fn(async () => false) });
    reg.register(s);
    reg.setAsker(async () => 'save');
    expect(await reg.confirmLeave()).toBe(false);
    expect(s.discard).not.toHaveBeenCalled();
  });

  it('save that succeeds but leaves text typed meanwhile: false', async () => {
    const reg = createUnsavedRegistry();
    const s = source({ save: vi.fn(async () => true) }); // still dirty afterwards
    reg.register(s);
    reg.setAsker(async () => 'save');
    expect(await reg.confirmLeave()).toBe(false);
  });

  it('save whose unsaved flag clears a moment later (next render): true', async () => {
    const reg = createUnsavedRegistry();
    reg.setAsker(async () => 'save');
    let flag = true;
    reg.register(source({
      isDirty: () => flag,
      save: vi.fn(async () => {
        setTimeout(() => { flag = false; }, 5);
        return true;
      }),
    }));
    expect(await reg.confirmLeave()).toBe(true);
  });

  it('a rejecting asker resolves false and the next call works', async () => {
    const reg = createUnsavedRegistry();
    reg.register(source());
    reg.setAsker(async () => { throw new Error('boom'); });
    await expect(reg.confirmLeave()).resolves.toBe(false);
    reg.setAsker(async () => 'discard');
    await expect(reg.confirmLeave()).resolves.toBe(true);
  });

  it('a throwing save resolves false', async () => {
    const reg = createUnsavedRegistry();
    const s = source({ save: vi.fn(async () => { throw new Error('boom'); }) });
    reg.register(s);
    reg.setAsker(async () => 'save');
    await expect(reg.confirmLeave()).resolves.toBe(false);
    expect(s.discard).not.toHaveBeenCalled();
    await expect(reg.confirmLeave()).resolves.toBe(false);
  });

  it('a throwing discard resolves false', async () => {
    const reg = createUnsavedRegistry();
    reg.register(source({ discard: vi.fn(() => { throw new Error('boom'); }) }));
    reg.setAsker(async () => 'discard');
    await expect(reg.confirmLeave()).resolves.toBe(false);
  });

  it('two dirty sources: both labels, canSave false when one cannot save', async () => {
    const reg = createUnsavedRegistry();
    reg.register(source({ label: 'Opinion' }));
    reg.register(source({ label: 'Basis', canSave: vi.fn(() => false) }));
    const asker = vi.fn(async () => 'stay' as const);
    reg.setAsker(asker);
    await reg.confirmLeave();
    expect(asker).toHaveBeenCalledWith(['Opinion', 'Basis'], false);
  });

  it('a second confirmLeave while one is open returns the same promise', async () => {
    const reg = createUnsavedRegistry();
    reg.register(source());
    const asker = vi.fn(async () => 'stay' as const);
    reg.setAsker(asker);
    const first = reg.confirmLeave();
    const second = reg.confirmLeave();
    expect(second).toBe(first);
    await first;
    expect(asker).toHaveBeenCalledTimes(1);
  });

  it('unregister removes the source', () => {
    const reg = createUnsavedRegistry();
    const off = reg.register(source());
    expect(reg.hasUnsaved()).toBe(true);
    off();
    expect(reg.hasUnsaved()).toBe(false);
  });
});

describe('sameHtml', () => {
  it('trims and treats blank as equal', () => {
    expect(sameHtml('<p>a</p>', ' <p>a</p>\n')).toBe(true);
    expect(sameHtml('', '   ')).toBe(true);
    expect(sameHtml('<p>a</p>', '<p>b</p>')).toBe(false);
  });
});
