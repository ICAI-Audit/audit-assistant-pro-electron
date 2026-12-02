// A client cannot be created without a valid PAN through the database client (T-116). The Electron bridge is a
// recorder: nothing reaches a database.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDENTITY_MESSAGES as M } from '@/shared/clientIdentity';

const sqliteQuery = vi.fn(async (payload: { data?: unknown }) => ({ data: payload.data, error: null }));
vi.stubGlobal('window', { electronAPI: { sqliteQuery } });
const { getSQLiteClient } = await import('./client');
const db = getSQLiteClient();
const base = { name: 'Invented', constitution: 'company' };

beforeEach(() => { sqliteQuery.mockClear(); });

describe('creating a client', () => {
  it.each([
    ['without a PAN', {}, M.panRequired],
    ['with an empty PAN', { pan: ' ' }, M.panRequired],
    ['with a bad PAN', { pan: 'ABC' }, M.panInvalid],
  ])('is rejected %s and nothing is sent', async (_label, extra, message) => {
    const insert = await db.from('clients').insert({ ...base, ...extra }).execute();
    expect(insert).toEqual({ data: null, error: { message } });
    const upsert = await db.from('clients').upsert({ ...base, ...extra }).execute();
    expect(upsert.error).toEqual({ message });
    expect(sqliteQuery).not.toHaveBeenCalled();
  });
  it('is rejected when one row of several lacks a PAN', async () => {
    const result = await db.from('clients').insert([{ ...base, pan: 'ABCCE1234F' }, base]).execute();
    expect(result.error?.message).toBe(M.panRequired);
    expect(sqliteQuery).not.toHaveBeenCalled();
  });
  it('sends the numbers in their saved form', async () => {
    await db.from('clients').insert({ ...base, constitution: 'llp', pan: ' abcfe1234f ', cin: 'aaa 1234' }).execute();
    expect(sqliteQuery.mock.calls[0][0].data).toMatchObject({ pan: 'ABCFE1234F', cin: 'AAA-1234' });
  });
  it('leaves other tables alone', async () => {
    await db.from('engagements').insert({ name: 'x' }).execute();
    expect(sqliteQuery).toHaveBeenCalledTimes(1);
  });
});

describe('updating a client', () => {
  it('is checked only for the numbers it carries', async () => {
    expect((await db.from('clients').update({ status: 'inactive' }).eq('id', '1').execute()).error).toBeNull();
    expect((await db.from('clients').update({ pan: 'bad' }).eq('id', '1').execute()).error).toEqual({ message: M.panInvalid });
    expect((await db.from('clients').update({ pan: null }).eq('id', '1').execute()).error).toEqual({ message: M.panRequired });
    expect((await db.from('clients').update({ cin: 'junk' }).eq('id', '1').execute()).error).toEqual({ message: M.cinInvalid });
    expect((await db.from('clients').update({ cin: null }).eq('id', '1').execute()).error).toBeNull();
    expect(sqliteQuery).toHaveBeenCalledTimes(2);
  });
});
