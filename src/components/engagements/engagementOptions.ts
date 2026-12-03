/** Engagement types offered when creating or editing an engagement. */
export const ENGAGEMENT_TYPES = [
  { value: 'statutory', label: 'Statutory Audit' },
  { value: 'internal', label: 'Internal Audit' },
  { value: 'tax', label: 'Tax Audit' },
  { value: 'special', label: 'Special Audit' },
] as const;

/** A team member's role on an engagement. */
export const ENGAGEMENT_ROLES = [
  { value: 'partner', label: 'Partner' },
  { value: 'manager', label: 'Manager' },
  { value: 'senior', label: 'Senior' },
  { value: 'staff', label: 'Staff' },
  { value: 'reviewer', label: 'Reviewer' },
];

/**
 * The role a person starts with on an engagement: the role they hold in the firm. An administrator takes part at partner level;
 * anyone without a firm role of their own starts as Staff. It is only the starting choice: it can be changed for each engagement.
 */
export function defaultEngagementRole(systemRole: string | null | undefined): string {
  switch (systemRole) {
    case 'partner':
    case 'manager':
    case 'senior':
    case 'staff':
      return systemRole;
    case 'admin':
      return 'partner';
    default:
      return 'staff';
  }
}

/**
 * An engagement name in sentence form: spaces tidied and the first letter a capital ("ahcs hcsaihj" -> "Ahcs hcsaihj"). A name typed
 * entirely in capitals is lowercased first; a mixed name keeps its own capitals, so "Statutory Audit FY 2025-26" is left as it is.
 */
export function toSentenceCase(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const letters = t.replace(/[^A-Za-z]/g, '');
  const allCaps = letters.length > 3 && letters === letters.toUpperCase();
  const base = allCaps ? t.toLowerCase() : t;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function engagementTypeLabel(value: string): string {
  return ENGAGEMENT_TYPES.find((t) => t.value === value)?.label || value;
}

/**
 * Suggested engagement name from its type and financial year, e.g.
 * "Statutory Audit FY 2025-26". Empty until a financial year is chosen.
 */
export function suggestEngagementName(type: string, financialYearDisplay: string | undefined): string {
  if (!financialYearDisplay) return '';
  return `${engagementTypeLabel(type)} ${financialYearDisplay}`;
}
