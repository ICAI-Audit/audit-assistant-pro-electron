import { describe, expect, it } from 'vitest';
import { loadPrimaryRole, pickPrimaryRole, type RoleLookupClient } from './primaryRole';

describe('pickPrimaryRole', () => {
  it('prefers admin over partner, in either order', () => {
    expect(pickPrimaryRole(['admin', 'partner'])).toBe('admin');
    expect(pickPrimaryRole(['partner', 'admin'])).toBe('admin');
  });

  it('ranks admin > partner > manager > staff', () => {
    expect(pickPrimaryRole(['staff', 'manager', 'partner'])).toBe('partner');
    expect(pickPrimaryRole(['staff', 'manager'])).toBe('manager');
  });

  it('returns a single role unchanged', () => {
    expect(pickPrimaryRole(['staff'])).toBe('staff');
    expect(pickPrimaryRole(['admin'])).toBe('admin');
  });

  it('returns null for no rows, as the role is empty today', () => {
    expect(pickPrimaryRole([])).toBeNull();
    expect(pickPrimaryRole([null, undefined, ''])).toBeNull();
  });

  it('ranks an unknown role below staff', () => {
    expect(pickPrimaryRole(['mystery', 'staff'])).toBe('staff');
    expect(pickPrimaryRole(['staff', 'mystery'])).toBe('staff');
    expect(pickPrimaryRole(['mystery'])).toBe('mystery');
  });

  it('keeps senior between manager and staff', () => {
    expect(pickPrimaryRole(['staff', 'senior'])).toBe('senior');
    expect(pickPrimaryRole(['senior', 'manager'])).toBe('manager');
  });
});

describe('loadPrimaryRole', () => {
  const clientFor = (result: { data: Array<{ role: string }> | null; error: { message: string } | null }, seen: string[] = []): RoleLookupClient => ({
    from: (table) => ({
      select: (columns) => ({
        eq: (column, value) => {
          seen.push(`${table}|${columns}|${column}=${value}`);
          return Object.assign(Promise.resolve(result), { execute: () => Promise.resolve(result) });
        },
      }),
    }),
  });

  it('asks for every role row of the signed-in user and picks admin from admin + partner', async () => {
    const seen: string[] = [];
    const out = await loadPrimaryRole(clientFor({ data: [{ role: 'partner' }, { role: 'admin' }], error: null }, seen), 'user-1');
    expect(out).toEqual({ role: 'admin', error: null });
    expect(seen).toEqual(['user_roles|role|user_id=user-1']);
  });

  it('gives the same answer whichever row comes first', async () => {
    const a = await loadPrimaryRole(clientFor({ data: [{ role: 'admin' }, { role: 'partner' }], error: null }), 'u');
    const b = await loadPrimaryRole(clientFor({ data: [{ role: 'partner' }, { role: 'admin' }], error: null }), 'u');
    expect(a.role).toBe('admin');
    expect(b.role).toBe('admin');
  });

  it('returns that role for one row', async () => {
    expect((await loadPrimaryRole(clientFor({ data: [{ role: 'staff' }], error: null }), 'u')).role).toBe('staff');
  });

  it('returns an empty role without an error for no rows', async () => {
    expect(await loadPrimaryRole(clientFor({ data: [], error: null }), 'u')).toEqual({ role: null, error: null });
    expect(await loadPrimaryRole(clientFor({ data: null, error: null }), 'u')).toEqual({ role: null, error: null });
  });

  it('passes a query error on and leaves the role empty', async () => {
    const out = await loadPrimaryRole(clientFor({ data: null, error: { message: 'boom' } }), 'u');
    expect(out.role).toBeNull();
    expect(out.error).toEqual({ message: 'boom' });
  });
});
