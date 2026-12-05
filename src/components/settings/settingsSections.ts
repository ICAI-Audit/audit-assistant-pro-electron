import { type PermissionKey, type PermissionOverrides } from '@/lib/permissions';

/** The grouped left menu of /settings: which section exists and which role sees it. The main process enforces the writes. */

export type SettingsSectionId =
  | 'my-account' | 'firm-profile' | 'partners' | 'team' | 'designations' | 'clients'
  | 'financial-years' | 'letter-templates' | 'caro-wording' | 'data-security' | 'activity-log';

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  group: 'Me' | 'Firm' | 'People' | 'Practice setup' | 'System';
  /** Roles that see the section; absent means every signed-in user. */
  roles?: readonly string[];
  /** An Admin may allow or refuse this section's ability for one person (src/lib/permissions.ts). */
  permission?: PermissionKey;
}

const ADMIN = ['admin'] as const;

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: 'my-account', label: 'My account', group: 'Me' },
  { id: 'firm-profile', label: 'Firm profile', group: 'Firm' },
  { id: 'partners', label: 'Partners', group: 'Firm', roles: ADMIN, permission: 'firm_setup' },
  { id: 'team', label: 'Team and access', group: 'People', roles: ADMIN, permission: 'team_accounts' },
  { id: 'designations', label: 'Designations', group: 'People', roles: ADMIN, permission: 'designations' },
  { id: 'clients', label: 'Clients', group: 'Practice setup', roles: ['admin', 'partner', 'manager'], permission: 'clients' },
  { id: 'financial-years', label: 'Financial years', group: 'Practice setup', roles: ADMIN, permission: 'financial_years' },
  { id: 'letter-templates', label: 'Letter templates', group: 'Practice setup', roles: ADMIN, permission: 'letter_templates' },
  { id: 'caro-wording', label: 'CARO wording', group: 'Practice setup', roles: ADMIN, permission: 'caro_wording' },
  { id: 'data-security', label: 'Data and security', group: 'System', roles: ADMIN },
  { id: 'activity-log', label: 'Activity log', group: 'System', roles: ADMIN },
];

export function visibleSections(role: string | null | undefined, overrides: PermissionOverrides = {}): SettingsSection[] {
  return SETTINGS_SECTIONS.filter((section) => {
    const byRole = !section.roles || section.roles.includes(role || '');
    // An Admin's decision for this person opens or closes the section; an Admin always sees everything.
    const decided = role !== 'admin' && section.permission ? overrides[section.permission] : undefined;
    return decided ?? byRole;
  });
}

/** The section to show for ?section=; one the role may not see (or an unknown one) falls back to My account. */
export function resolveSection(requested: string | null | undefined, role: string | null | undefined, overrides: PermissionOverrides = {}): SettingsSectionId {
  return visibleSections(role, overrides).find((section) => section.id === requested)?.id ?? 'my-account';
}

export const settingsPath = (id: SettingsSectionId) => `/settings?section=${id}`;
