// T-146: carry forward from last year. When a new engagement is created for a client that had an earlier one, the
// user can copy the facts that do not change every year, so they are not typed again:
//   - the team (engagement_assignments)
//   - the compliance applicability answers (inputs only; the results are worked out again with Evaluate)
//   - the audit report settings that usually stay the same (company type, framework, annexure letters, branch auditors,
//     subsidiaries, signing partner). Figures, dates, UDIN, status and locks are never copied, nor the predecessor
//     auditor (after a year of our own audit there is none).
// Fees are not carried forward (owner's decision, 6 December 2026). Each copy only fills what the new engagement does
// not have yet.
import { getSQLiteClient } from '@/integrations/sqlite/client';

import type { CarryForwardChoice } from './engagementCarryForwardRules';
import { pickReportSettings } from './engagementCarryForwardRules';

export { findPreviousEngagement, pickReportSettings, CARRIED_REPORT_SETTINGS } from './engagementCarryForwardRules';
export type { CarryForwardChoice, EngagementLike } from './engagementCarryForwardRules';

/** Copies the chosen items. Returns a line per item copied, for the message shown to the user. */
export async function carryForward(
  previousId: string,
  newId: string,
  choice: CarryForwardChoice,
  userId: string | null | undefined,
): Promise<string[]> {
  const db = getSQLiteClient();
  const done: string[] = [];

  if (choice.team) {
    const { data } = await db.from('engagement_assignments').select('user_id, role').eq('engagement_id', previousId).execute();
    const { data: already } = await db.from('engagement_assignments').select('user_id').eq('engagement_id', newId).execute();
    const have = new Set(((already as { user_id: string }[] | null) || []).map((r) => r.user_id));
    let n = 0;
    for (const member of (data as { user_id: string; role: string }[] | null) || []) {
      if (have.has(member.user_id)) continue;
      const { error } = await db
        .from('engagement_assignments')
        .insert({ engagement_id: newId, user_id: member.user_id, role: member.role, assigned_by: userId ?? null })
        .execute();
      if (!error) n += 1;
    }
    if (n) done.push(`${n} team member${n === 1 ? '' : 's'}`);
  }

  if (choice.compliance) {
    const { data } = await db.from('compliance_applicability').select('inputs').eq('engagement_id', previousId).execute();
    const prev = ((data as { inputs: string }[] | null) || [])[0];
    const { data: mine } = await db.from('compliance_applicability').select('id').eq('engagement_id', newId).execute();
    if (prev?.inputs && prev.inputs !== '{}' && !((mine as unknown[] | null) || []).length) {
      const { error } = await db
        .from('compliance_applicability')
        .insert({ engagement_id: newId, inputs: prev.inputs, created_by: userId ?? null, updated_by: userId ?? null })
        .execute();
      if (!error) done.push('compliance answers');
    }
  }

  if (choice.reportSettings) {
    const { data } = await db.from('audit_report_setup').select('*').eq('engagement_id', previousId).execute();
    const prev = ((data as Record<string, unknown>[] | null) || [])[0];
    const { data: mine } = await db.from('audit_report_setup').select('id').eq('engagement_id', newId).execute();
    if (prev && !((mine as unknown[] | null) || []).length) {
      const { error } = await db
        .from('audit_report_setup')
        .insert({ engagement_id: newId, ...pickReportSettings(prev), created_by: userId || 'system' })
        .execute();
      if (!error) done.push('audit report settings');
    }
  }

  return done;
}
