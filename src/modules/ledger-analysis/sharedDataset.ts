// The dataset currently loaded in VERA Tools > Ledger Analysis, readable by
// other screens in the same window (General Notes > Related Parties reads the
// day book from here to count vouchers by type).
//
// Memory only, like Ledger Analysis itself: nothing is saved by this module.
// A screen that needs the figures later must keep its own copy.

import type { Dataset } from "./types";

let current: Dataset | null = null;
let loadedAt: string | null = null;

export function setLedgerAnalysisDataset(ds: Dataset | null): void {
  if (ds !== current) loadedAt = ds ? new Date().toISOString() : null;
  current = ds;
}

export function getLedgerAnalysisDataset(): { dataset: Dataset | null; loadedAt: string | null } {
  return { dataset: current, loadedAt };
}
