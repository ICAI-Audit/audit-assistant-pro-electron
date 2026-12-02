/** Weights for the Engagement Dashboard items; they sum to 100. */
export const READINESS_WEIGHTS = {
  appointment: 10,
  compliance: 10,
  materiality: 10,
  risks: 10,
  tbLoaded: 10,
  classification: 10,
  auditExecution: 10,
  evidence: 5,
  reviewNotes: 10,
  auditReport: 15,
} as const;

/** Engagement Execution Progress: the share of the total weight that belongs to completed items, as a whole percent. */
export function computeWeightedProgress(items: { complete: boolean; weight: number }[]) {
  const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
  if (totalWeight <= 0) return 0;
  const doneWeight = items.reduce((sum, item) => sum + (item.complete ? item.weight : 0), 0);
  return Math.round((doneWeight / totalWeight) * 100);
}
