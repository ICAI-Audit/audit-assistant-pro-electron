// The shared rich-text editor's one decision about a stored value (T-140 step 2, fix round 1): is it HTML (set as
// innerHTML) or plain text (set as textContent, shown literally)? The editor itself emits innerHTML, in which a
// typed "&", "<", ">" or a non-breaking space becomes "&amp;", "&lt;", "&gt;" or "&nbsp;" even when there is no tag
// ("R&" is emitted as "R&amp;"). Such a value is HTML. Genuinely plain legacy text ("a < b", "R&D") stays plain and
// is shown literally, never parsed as markup.

const TAG = /<[a-z][\s\S]*>/i;
const EDITOR_ENTITY = /&(?:amp|lt|gt|nbsp|quot|#39|#\d+|#x[0-9a-f]+);/i;

// The editor never emits a raw "<" outside a tag, so a value with an entity and a stray "<" (old plain text such as
// "a<b&amp;c") is plain text, as it was before the entity rule (T-140 step 2 re-review).
export function isHtmlValue(value: string): boolean {
  return TAG.test(value) || (EDITOR_ENTITY.test(value) && !value.includes('<'));
}
