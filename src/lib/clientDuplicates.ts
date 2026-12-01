export interface ClientIdentity {
  id?: string;
  name: string;
  pan?: string | null;
  cin?: string | null;
}

export interface PossibleDuplicate {
  id: string;
  name: string;
  reasons: string[];
}

/** Name compared loosely: case, spacing, punctuation and Pvt/Private, Ltd/Limited ignored. */
export function normalizeClientName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\bprivate\b/g, 'pvt')
    .replace(/\blimited\b/g, 'ltd')
    .replace(/[^a-z0-9]/g, '');
}

const normalizeId = (value: string | null | undefined) => (value || '').toUpperCase().replace(/\s/g, '');

/**
 * Existing clients that may be the same as the candidate: same name, same PAN
 * or same CIN / LLPIN. Used only to warn; a duplicate may still be created.
 */
export function findPossibleDuplicateClients(candidate: ClientIdentity, existing: ClientIdentity[]): PossibleDuplicate[] {
  const name = normalizeClientName(candidate.name);
  const pan = normalizeId(candidate.pan);
  const cin = normalizeId(candidate.cin);
  const matches: PossibleDuplicate[] = [];

  for (const client of existing) {
    if (!client.id || client.id === candidate.id) continue;
    const reasons: string[] = [];
    if (name && normalizeClientName(client.name) === name) reasons.push('same name');
    if (pan && normalizeId(client.pan) === pan) reasons.push(`same PAN ${pan}`);
    if (cin && normalizeId(client.cin) === cin) reasons.push(`same CIN / LLPIN ${cin}`);
    if (reasons.length > 0) matches.push({ id: client.id, name: client.name, reasons });
  }
  return matches;
}
