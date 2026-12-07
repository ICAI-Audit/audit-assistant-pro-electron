import { yearLabel } from '@/lib/auditExecutionWording';

/**
 * What the Audit Report page body shows. The skeleton is only for the first load (no setup on screen yet): the setup
 * hook sets `loading` on every refetch, and replacing the body then would unmount the open tab and drop its draft.
 */
export function pageBody(loading: boolean, hasSetup: boolean): 'skeleton' | 'content' {
  return loading && !hasSetup ? 'skeleton' : 'content';
}

/** The company types offered in Setup, in the order shown. */
export const COMPANY_TYPES = [
  { value: 'public_company', label: 'Public Company' },
  { value: 'private_company', label: 'Private Company' },
  { value: 'opc', label: 'One Person Company (OPC)' },
  { value: 'small_company', label: 'Small Company' },
  { value: 'section_8', label: 'Section 8 Company' },
  { value: 'banking', label: 'Banking Company' },
  { value: 'insurance', label: 'Insurance Company' },
] as const;

/** The Setup tab's label for a stored company type; an unknown value as plain words ("some_type" → "Some type"). Empty for a missing value. */
export function companyTypeLabel(value: string | null | undefined): string {
  const known = COMPANY_TYPES.find((type) => type.value === String(value ?? '').trim());
  if (known) return known.label;
  const text = String(value ?? '').replace(/_/g, ' ').trim();
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The parts of the muted line under the page header: client · FY · company type · statements. Missing parts are left out. */
export function reportContextParts({
  clientName,
  financialYear,
  companyType,
  isStandalone,
}: {
  clientName?: string | null;
  financialYear?: string | null;
  companyType?: string | null;
  isStandalone?: boolean | null;
}): string[] {
  const statements = isStandalone === true ? 'Standalone' : isStandalone === false ? 'Consolidated' : '';
  return [String(clientName ?? '').trim(), yearLabel(financialYear), companyTypeLabel(companyType), statements].filter(Boolean);
}
