import type { ParsedTeamMember } from '@/utils/excelTemplates';

/** Roles a sheet may ask for. An Admin is added one at a time, never from a file. */
export const IMPORTABLE_ROLES: readonly string[] = ['partner', 'manager', 'senior', 'staff'];

export interface ImportOutcome {
  email: string;
  /** null: the account was created. */
  error: string | null;
}

export type CreateAccount = (member: ParsedTeamMember) => Promise<{ error: { message?: string } | null }>;

export const roleProblem = (member: ParsedTeamMember) => (
  IMPORTABLE_ROLES.includes(member.role) ? null : `"${member.role}" is not one of: ${IMPORTABLE_ROLES.join(', ')}.`
);

/** One account per row, in order. A row that fails is reported and does not stop the others. */
export async function importTeam(members: ParsedTeamMember[], create: CreateAccount): Promise<ImportOutcome[]> {
  const outcomes: ImportOutcome[] = [];
  for (const member of members) {
    const email = member.email.toLowerCase();
    const problem = roleProblem(member);
    if (problem) {
      outcomes.push({ email, error: problem });
      continue;
    }
    try {
      const { error } = await create({ ...member, email });
      outcomes.push({ email, error: error ? error.message || 'Could not create the account.' : null });
    } catch (error) {
      outcomes.push({ email, error: error instanceof Error ? error.message : 'Could not create the account.' });
    }
  }
  return outcomes;
}
