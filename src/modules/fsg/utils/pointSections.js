// A Company's General Notes is one note with two sections: the Significant Accounting Policies, then the Additional Regulatory
// Information (Schedule III, Division I - it starts at the Financial Ratios point). The points stay in ONE list; the second
// section restarts its lettering at (a). Where it starts is `note.regulatoryStart` (the index of its first point) once the editor
// has moved things about, and until then the position of the "Financial Ratios" point.
import { pointLabel } from './pointLabel'

export const REGULATORY_HEADING = 'Additional Regulatory Information'
export const REGULATORY_FIRST_HEADER = 'Financial Ratios'

/** Index of the first point of the Additional Regulatory Information section, or -1 when the note has no such section. */
export function regulatoryStart(note) {
  const points = note?.points || []
  const stored = note?.regulatoryStart
  if (Number.isInteger(stored)) return stored > 0 && stored < points.length ? stored : -1
  const idx = points.findIndex((pt) => String(pt?.header || '').trim() === REGULATORY_FIRST_HEADER)
  return idx > 0 ? idx : -1
}

/** The point's printed letter, e.g. "(c)"; the Additional Regulatory Information section counts from (a) again. */
export function noteLabel(note, idx) {
  const start = regulatoryStart(note)
  return pointLabel(start >= 0 && idx >= start ? idx - start : idx)
}
