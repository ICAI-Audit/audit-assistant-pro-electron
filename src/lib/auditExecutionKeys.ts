// Audit Execution: when Ctrl+S saves a box (T-140 step 3, fix round 1). Pure, so it is tested without a window.
// The app's own Ctrl+S opens Settings, but only when focus is not in a field or an editor. A box therefore takes the
// key only while the cursor is in its own editor or its own name field; on any other control the key is left alone.

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Ctrl+S (Cmd+S) with no other modifier. */
export function isSaveKey(event: KeyLike): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's';
}

/**
 * What a box does with a key press:
 * - 'ignore': not Ctrl+S, or the event did not start in this box's own DOM (a portalled dialog or menu), or focus is
 *   not in the box's editor or name field. The key goes on, so the app's own Ctrl+S still works there.
 * - 'swallow': Ctrl+S in the editor or name field, but there is nothing to save (or the box is locked).
 * - 'save-header': Ctrl+S in the name field while only the name changed.
 * - 'save': Ctrl+S in the editor or name field with unsaved text.
 */
export function boxSaveKeyAction(args: {
  saveKey: boolean;
  insideBox: boolean;
  inEditor: boolean;
  inNameField: boolean;
  dirty: boolean;
  headerOnly: boolean;
  locked: boolean;
}): 'ignore' | 'swallow' | 'save' | 'save-header' {
  if (!args.saveKey || !args.insideBox || !(args.inEditor || args.inNameField)) return 'ignore';
  if (!args.dirty || args.locked) return 'swallow';
  if (args.inNameField && args.headerOnly) return 'save-header';
  return 'save';
}
