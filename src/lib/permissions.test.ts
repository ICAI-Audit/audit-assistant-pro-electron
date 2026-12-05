import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS, isAllowed } from './permissions';
import { visibleSections } from '@/components/settings/settingsSections';

const main = createRequire(import.meta.url)('../../electron/permissions.cjs');
const ids = (role: string, overrides = {}) => visibleSections(role, overrides).map((section) => section.id);

describe('per-user permissions', () => {
  it('screens and main process share the same general rule', () => {
    expect(Object.fromEntries(PERMISSIONS.map((p) => [p.key, [...p.roles]]))).toEqual(main.DEFAULT_ROLES);
  });

  it('an Admin override wins over the role, and an Admin cannot be restricted', () => {
    expect(isAllowed('staff', { clients: true }, 'clients')).toBe(true);
    expect(isAllowed('manager', { clients: false }, 'clients')).toBe(false);
    expect(isAllowed('admin', { clients: false }, 'clients')).toBe(true);
    expect(main.can({ isAdmin: false, isManagerOrAbove: false, overrides: { clients: true } }, 'clients')).toBe(true);
    expect(main.tableOverride({ isAdmin: false, overrides: { clients_delete: false } }, 'clients', 'delete')).toBe(false);
    expect(main.tableOverride({ isAdmin: false, overrides: {} }, 'clients', 'delete')).toBeUndefined();
  });

  it('shows a Settings section only to those allowed it', () => {
    expect(ids('staff')).not.toContain('team');
    expect(ids('staff', { team_accounts: true })).toContain('team');
    expect(ids('manager')).toContain('clients');
    expect(ids('manager', { clients: false })).not.toContain('clients');
    // Firm setup stays closed to Managers and Partners unless an Admin allows one person.
    expect(ids('partner')).not.toContain('partners');
    expect(ids('partner', { firm_setup: true })).toContain('partners');
  });
});
