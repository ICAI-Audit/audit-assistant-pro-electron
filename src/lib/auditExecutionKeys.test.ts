import { describe, expect, it } from 'vitest';
import { boxSaveKeyAction, isSaveKey } from './auditExecutionKeys';

const key = (over: Partial<Parameters<typeof isSaveKey>[0]> = {}) => ({
  key: 's',
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...over,
});

const base = { saveKey: true, insideBox: true, inEditor: true, inNameField: false, dirty: true, headerOnly: false, locked: false };

describe('Ctrl+S in a box (T-140 step 3, fix round 1)', () => {
  it('recognises Ctrl+S and Cmd+S only', () => {
    expect(isSaveKey(key())).toBe(true);
    expect(isSaveKey(key({ key: 'S' }))).toBe(true);
    expect(isSaveKey(key({ ctrlKey: false, metaKey: true }))).toBe(true);
    expect(isSaveKey(key({ shiftKey: true }))).toBe(false);
    expect(isSaveKey(key({ altKey: true }))).toBe(false);
    expect(isSaveKey(key({ ctrlKey: false }))).toBe(false);
    expect(isSaveKey(key({ key: 'r' }))).toBe(false);
  });

  it('saves only from the box editor or its name field', () => {
    expect(boxSaveKeyAction(base)).toBe('save');
    expect(boxSaveKeyAction({ ...base, inEditor: false, inNameField: true, headerOnly: true })).toBe('save-header');
    expect(boxSaveKeyAction({ ...base, inEditor: false, inNameField: true, headerOnly: false })).toBe('save');
  });

  it('leaves the key alone on any other control, outside the box, or for another key', () => {
    expect(boxSaveKeyAction({ ...base, inEditor: false })).toBe('ignore'); // Comment, lock, a chip
    expect(boxSaveKeyAction({ ...base, insideBox: false })).toBe('ignore'); // a portalled dialog or menu
    expect(boxSaveKeyAction({ ...base, saveKey: false })).toBe('ignore');
  });

  it('takes the key without saving when there is nothing to save or the box is locked', () => {
    expect(boxSaveKeyAction({ ...base, dirty: false })).toBe('swallow');
    expect(boxSaveKeyAction({ ...base, locked: true })).toBe('swallow');
  });
});
