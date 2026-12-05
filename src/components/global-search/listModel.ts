import type { ScreenEntry } from './searchModel';
import type { SearchHit } from './types';

/** The value cmdk uses to tell rows apart (unique even when names repeat). */
export const hitValue = (hit: SearchHit) => `${hit.kind}:${hit.source}:${hit.id}`;
export const screenValue = (screen: ScreenEntry) => `screen:${screen.href}`;

/** Every rendered row's value, top to bottom: Files, Notes, Assignments, Screens. */
export function renderedValues(files: SearchHit[], notes: SearchHit[], assignments: SearchHit[], screens: ScreenEntry[]): string[] {
  return [...files.map(hitValue), ...notes.map(hitValue), ...assignments.map(hitValue), ...screens.map(screenValue)];
}
