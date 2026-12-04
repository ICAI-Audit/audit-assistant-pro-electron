import { describe, expect, it } from 'vitest';
import { READINESS_WEIGHTS, computeWeightedProgress } from '@/lib/engagementProgress';

describe('Engagement Execution Progress weights', () => {
  it('the weights add up to 100', () => {
    expect(Object.values(READINESS_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('progress is the weight of the completed items', () => {
    expect(computeWeightedProgress([])).toBe(0);
    expect(computeWeightedProgress([
      { complete: true, weight: 10 },
      { complete: false, weight: 30 },
      { complete: true, weight: 10 },
    ])).toBe(40);
  });
});
