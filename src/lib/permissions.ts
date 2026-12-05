/** Per-user permissions as the screens see them. The main process enforces them (electron/permissions.cjs, same defaults). */
export const PERMISSIONS = [
  { key: 'firm_setup', label: 'Edit firm profile and partners', roles: [] },
  { key: 'team_accounts', label: 'Create team accounts', roles: ['partner', 'manager'] },
  { key: 'designations', label: 'Manage designations', roles: ['partner', 'manager'] },
  { key: 'clients', label: 'Add and edit clients', roles: ['partner', 'manager'] },
  { key: 'clients_delete', label: 'Delete clients', roles: ['partner'] },
  { key: 'financial_years', label: 'Add and change financial years', roles: ['partner', 'manager'] },
  { key: 'letter_templates', label: 'Edit letter templates', roles: ['partner'] },
  { key: 'caro_wording', label: 'Edit CARO standard wording', roles: ['partner', 'manager'] },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];
/** What an Admin has decided for one person. A missing key means the role's general rule. */
export type PermissionOverrides = Partial<Record<PermissionKey, boolean>>;

export const roleDefault = (role: string | null | undefined, key: PermissionKey) => (
  role === 'admin' || (PERMISSIONS.find((permission) => permission.key === key)!.roles as readonly string[]).includes(role || '')
);

export const isAllowed = (role: string | null | undefined, overrides: PermissionOverrides | null | undefined, key: PermissionKey) => (
  role === 'admin' || (overrides?.[key] ?? roleDefault(role, key))
);
