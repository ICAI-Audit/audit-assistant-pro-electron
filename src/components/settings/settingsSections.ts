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
}

const ADMIN = ['admin'] as const;

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: 'my-account', label: 'My account', group: 'Me' },
  { id: 'firm-profile', label: 'Firm profile', group: 'Firm' },
  { id: 'partners', label: 'Partners', group: 'Firm', roles: ADMIN },
  { id: 'team', label: 'Team and access', group: 'People', roles: ADMIN },
  { id: 'designations', label: 'Designations', group: 'People', roles: ADMIN },
  { id: 'clients', label: 'Clients', group: 'Practice setup', roles: ['admin', 'partner', 'manager'] },
  { id: 'financial-years', label: 'Financial years', group: 'Practice setup', roles: ADMIN },
  { id: 'letter-templates', label: 'Letter templates', group: 'Practice setup', roles: ADMIN },
  { id: 'caro-wording', label: 'CARO wording', group: 'Practice setup', roles: ADMIN },
  { id: 'data-security', label: 'Data and security', group: 'System', roles: ADMIN },
  { id: 'activity-log', label: 'Activity log', group: 'System', roles: ADMIN },
];

export function visibleSections(role: string | null | undefined): SettingsSection[] {
  return SETTINGS_SECTIONS.filter((section) => !section.roles || section.roles.includes(role || ''));
}

/** The section to show for ?section=; one the role may not see (or an unknown one) falls back to My account. */
export function resolveSection(requested: string | null | undefined, role: string | null | undefined): SettingsSectionId {
  return visibleSections(role).find((section) => section.id === requested)?.id ?? 'my-account';
}

export const settingsPath = (id: SettingsSectionId) => `/settings?section=${id}`;
