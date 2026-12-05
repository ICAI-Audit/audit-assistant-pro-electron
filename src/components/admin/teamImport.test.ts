import { describe, expect, it, vi } from 'vitest';
import { importTeam } from './teamImport';

const row = (email: string, role = 'staff') => ({ full_name: 'Made-up Person', email, phone: null, role, designation: null });

describe('bulk team import', () => {
  it('creates an account per row and reports the ones that fail without stopping', async () => {
    const create = vi.fn(async (member: { email: string }) => (
      member.email === 'taken@example.test' ? { error: { message: 'This email is already registered.' } } : { error: null }
    ));
    const outcomes = await importTeam([row('Taken@Example.test'), row('new@example.test', 'manager')], create);
    expect(outcomes).toEqual([
      { email: 'taken@example.test', error: 'This email is already registered.' },
      { email: 'new@example.test', error: null },
    ]);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('never creates an Admin or an unsupported role from a file', async () => {
    const create = vi.fn(async () => ({ error: null }));
    const outcomes = await importTeam([row('a@example.test', 'admin'), row('v@example.test', 'viewer')], create);
    expect(outcomes.every((outcome) => outcome.error)).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });
});
