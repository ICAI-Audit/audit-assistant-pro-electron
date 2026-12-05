import type { ScreenEntry } from './searchModel';
import type { SearchHit, SearchUse } from './types';

/** The value cmdk uses to tell rows apart (unique even when names repeat). */
export const hitValue = (hit: SearchHit) => `${hit.kind}:${hit.source}:${hit.id}`;
export const screenValue = (screen: ScreenEntry) => `screen:${screen.href}`;
/** A row under a Vault file for one place it is used (T-141 step 15). */
export const placeRowValue = (hit: SearchHit, use: SearchUse) => `use:${hit.id}:${use.kind}:${use.id}`;

/** "Used in Tax Audit · Clause 21(a)". */
export const placeRowText = (use: SearchUse) => `Used in ${use.label ? `${use.module} · ${use.label}` : use.module}`;

/** Every rendered row's value, top to bottom: Files (each with its places), Notes, Assignments, Screens. */
export function renderedValues(files: SearchHit[], notes: SearchHit[], assignments: SearchHit[], screens: ScreenEntry[]): string[] {
  const fileRows = files.flatMap((hit) => [hitValue(hit), ...(hit.uses ?? []).map((use) => placeRowValue(hit, use))]);
  return [...fileRows, ...notes.map(hitValue), ...assignments.map(hitValue), ...screens.map(screenValue)];
}
