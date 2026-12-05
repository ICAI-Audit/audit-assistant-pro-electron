import { hitRoute, needsSwitch } from './searchModel';
import type { SearchHit } from './types';

export type ChooseOutcome = 'opened' | 'stayed' | 'unavailable';

/** Opens a chosen file or assignment, switching assignment first when the hit belongs to another one. */
export async function chooseResult<E extends { id: string }>(args: {
  hit: SearchHit;
  /** The text typed in the search window, trimmed. */
  typed: string;
  engagements: readonly E[];
  currentEngagementId: string | null;
  currentClientId: string | null;
  setCurrentEngagement: (engagement: E) => Promise<boolean>;
  navigate: (to: string) => void;
}): Promise<ChooseOutcome> {
  const { hit, typed, engagements, currentEngagementId, currentClientId, setCurrentEngagement, navigate } = args;
  if (needsSwitch(hit, currentEngagementId, currentClientId)) {
    const found = hit.engagementId ? engagements.find((e) => e.id === hit.engagementId) : undefined;
    if (!found) return 'unavailable';
    if (!(await setCurrentEngagement(found))) return 'stayed';
  }
  navigate(hitRoute(hit, typed));
  return 'opened';
}
