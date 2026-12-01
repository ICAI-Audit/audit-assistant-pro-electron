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
