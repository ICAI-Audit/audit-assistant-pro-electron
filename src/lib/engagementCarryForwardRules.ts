// T-146: the rules of carry forward from last year (no database access, so they can be tested on their own).
// The copying itself is in engagementCarryForward.ts.

export interface EngagementLike {
  id: string;
  client_id: string | null;
  financial_year: string;
  engagement_type: string;
  name: string;
  signing_partner_id?: string | null;
  deleted_at?: string | null;
}

/** The latest earlier engagement of the same client, preferring the same type. Null when there is none. */
export function findPreviousEngagement<T extends EngagementLike>(
  engagements: readonly T[],
  clientId: string,
  financialYear: string,
  engagementType: string,
): T | null {
  const earlier = engagements.filter(
    (e) => e.client_id === clientId && !e.deleted_at && e.financial_year && financialYear && e.financial_year < financialYear,
  );
  if (!earlier.length) return null;
  const latest = (list: T[]) => list.slice().sort((a, b) => b.financial_year.localeCompare(a.financial_year))[0] || null;
  return latest(earlier.filter((e) => e.engagement_type === engagementType)) || latest(earlier);
}

export interface CarryForwardChoice {
  team: boolean;
  compliance: boolean;
  reportSettings: boolean;
}

/** Audit report settings that usually stay the same from one year to the next. */
export const CARRIED_REPORT_SETTINGS = [
  'company_type', 'is_standalone', 'accounting_framework', 'is_listed_company', 'is_public_company',
  'is_public_unlisted_company', 'is_private_company', 'is_small_company', 'is_opc', 'caro_annexure_letter',
  'ifc_annexure_letter', 'cash_flow_required', 'has_branch_auditors', 'branch_locations', 'has_subsidiaries',
  'signing_partner_id', 'company_cin', 'registered_office', 'nature_of_business',
] as const;

export function pickReportSettings(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of CARRIED_REPORT_SETTINGS) if (row[key] !== undefined && row[key] !== null) out[key] = row[key];
  return out;
}
