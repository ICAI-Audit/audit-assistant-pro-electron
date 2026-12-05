import { describe, expect, it } from 'vitest';
import { createLatestOnly, shownAnswer } from './useGlobalSearch';

const later = <T>(value: T, ms: number) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe('createLatestOnly', () => {
  it('drops the slow older call and keeps the latest', async () => {
    const run = createLatestOnly<string>();
    const slow = run(() => later('slow', 40));
    const fast = run(() => later('fast', 5));
    expect(await slow).toBeUndefined();
    expect(await fast).toBe('fast');
  });
  it('returns the value when only one call is made', async () => {
    const run = createLatestOnly<number>();
    expect(await run(() => Promise.resolve(3))).toBe(3);
  });
  it('drops an older call that fails after a newer one started', async () => {
    const run = createLatestOnly<string>();
    const old = run(() => new Promise<string>((_, reject) => setTimeout(() => reject(new Error('x')), 20)));
    const fresh = run(() => later('ok', 1));
    expect(await old).toBeUndefined();
    expect(await fresh).toBe('ok');
  });
  it('still rejects for the latest call', async () => {
    const run = createLatestOnly<string>();
    await expect(run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });
});

describe('shownAnswer', () => {
  const data = { files: [], filesMore: false, notes: [], notesMore: false, assignments: [], assignmentsMore: false };
  it('shows nothing for text under 2 letters, even with an old answer', () => {
    expect(shownAnswer(false, 'pdf', { query: 'pdf', data, error: null })).toEqual({ data: null, loading: false, error: null });
  });
  it('shows the answer that belongs to the text', () => {
    expect(shownAnswer(true, 'pdf', { query: 'pdf', data, error: null })).toEqual({ data, loading: false, error: null });
  });
  it('keeps the previous answer while the new one is loading, without its error', () => {
    expect(shownAnswer(true, 'pdfs', { query: 'pdf', data, error: null })).toEqual({ data, loading: true, error: null });
    expect(shownAnswer(true, 'pdfs', { query: 'pdf', data: null, error: 'x' })).toEqual({ data: null, loading: true, error: null });
  });
  it('is loading with nothing before the first answer', () => {
    expect(shownAnswer(true, 'pd', { query: '', data: null, error: null })).toEqual({ data: null, loading: true, error: null });
  });
});
