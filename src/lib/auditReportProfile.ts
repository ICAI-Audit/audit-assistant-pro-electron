function on(value: unknown): boolean {
  return value === 1 || value === true || value === '1' || value === 'true' || value === 'yes';
}

function letter(value: string | null | undefined, fallback: string): string {
  const trimmed = (value ?? '').trim();
  return trimmed || fallback;
}

/** Plain-words list of what the report will contain, from the saved setup. */
export function reportWillInclude(setup: {
  company_profit_or_loss?: string | null;
  cash_flow_required?: unknown;
  ifc_applicable?: unknown;
  ifc_annexure_letter?: string | null;
  caro_applicable_status?: string | null;
  caro_annexure_letter?: string | null;
  has_predecessor_auditor?: unknown;
  has_branch_auditors?: unknown;
}): string[] {
  const items: string[] = [];
  if (setup.company_profit_or_loss === 'profit') items.push('Profit wording');
  else if (setup.company_profit_or_loss === 'loss') items.push('Loss wording');
  if (on(setup.cash_flow_required)) items.push('Cash flow statement');
  if (on(setup.ifc_applicable)) items.push(`IFC report · Annexure ${letter(setup.ifc_annexure_letter, 'B')}`);
  if (setup.caro_applicable_status === 'applicable' || setup.caro_applicable_status === 'cfs_only_xxi') {
    items.push(`CARO 2020 · Annexure ${letter(setup.caro_annexure_letter, 'A')}`);
  }
  if (on(setup.has_predecessor_auditor)) items.push('Other Matter · predecessor auditor');
  if (on(setup.has_branch_auditors)) items.push('Other Matter · branch auditors');
  return items;
}
