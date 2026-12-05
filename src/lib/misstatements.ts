export interface MisstatementEntry {
  description: string;
  fsArea: string;
  type: 'factual' | 'judgmental' | 'projected';
  amount: number;
  adjusted: boolean;
  reason?: string;
}

/** Gross totals: every amount is added, whichever way it misstates. */
export function misstatementTotals(entries: Array<Pick<MisstatementEntry, 'amount' | 'adjusted'>>) {
  const sum = (rows: typeof entries) => rows.reduce((total, row) => total + Math.abs(Number(row.amount) || 0), 0);
  return {
    total: sum(entries),
    adjusted: sum(entries.filter((row) => row.adjusted)),
    unadjusted: sum(entries.filter((row) => !row.adjusted)),
  };
}
