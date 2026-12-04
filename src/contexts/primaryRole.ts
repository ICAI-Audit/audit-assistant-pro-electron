/**
 * Which role the signed-in user acts with when `user_roles` holds more than one row for them.
 *
 * The renderer used to read the role with `.single()`, which fails when a user has two rows (for example an
 * admin who was later added as a partner), leaving the role empty: the header showed "Team Member" and the
 * Admin Settings entry was hidden. The lookup now reads every row and takes the highest-ranking role, so the
 * result does not depend on row order.
 */

/** Highest privilege first. A role not listed here (unknown or newly added) ranks below all of these. */
export const ROLE_RANK = ['admin', 'partner', 'manager', 'senior', 'staff', 'viewer', 'user'] as const;

const rankOf = (role: string): number => {
  const index = (ROLE_RANK as readonly string[]).indexOf(role);
  return index === -1 ? ROLE_RANK.length : index;
};

/** The highest-ranking role of the list; null for an empty list. Ties and unknown names keep the first one seen. */
export function pickPrimaryRole(roles: ReadonlyArray<string | null | undefined>): string | null {
  let best: string | null = null;
  for (const role of roles) {
    if (typeof role !== 'string' || role === '') continue;
    if (best === null || rankOf(role) < rankOf(best)) best = role;
  }
  return best;
}

type RoleRow = { role: string | null };
type RoleQuery = PromiseLike<{ data: RoleRow[] | null; error: { message?: string } | null }> & {
  execute?: () => Promise<{ data: RoleRow[] | null; error: { message?: string } | null }>;
};

/** The minimal shape of the database client this lookup needs (the application's SQLite client fits it). */
export interface RoleLookupClient {
  from(table: string): {
    select(columns: string): { eq(column: string, value: string): RoleQuery };
  };
}

/** Reads every `user_roles` row of the user and returns the primary role (null when there is none). */
export async function loadPrimaryRole(
  client: RoleLookupClient,
  userId: string
): Promise<{ role: string | null; error: { message?: string } | null }> {
  const query = client.from('user_roles').select('role').eq('user_id', userId);
  const { data, error } = await (query.execute ? query.execute() : query);
  if (error) return { role: null, error };
  return { role: pickPrimaryRole((data || []).map((row) => row.role)), error: null };
}
