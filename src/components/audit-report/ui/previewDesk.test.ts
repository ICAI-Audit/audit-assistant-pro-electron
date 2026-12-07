import { describe, expect, it } from 'vitest';
import { DESK_CLASS, LEAVE_PREVIEW_QUESTION, PAPER_DESK_STYLES, RESET_PREVIEW_QUESTION, SAVED_PREVIEW_TEXT } from './previewDesk';

describe('previewDesk', () => {
  it('styles only what sits inside the desk', () => {
    const rules = PAPER_DESK_STYLES.split('\n').filter((line) => line.trim());
    expect(rules.length).toBeGreaterThan(0);
    rules.forEach((rule) => expect(rule.startsWith(`.${DESK_CLASS} `)).toBe(true));
  });

  it('keeps the wording the three previews share', () => {
    expect(SAVED_PREVIEW_TEXT).toBe(
      'Word and PDF use the saved preview. After changing the report or the signing details, click Reset to Template and then Save Preview.',
    );
    expect(LEAVE_PREVIEW_QUESTION.title).toBe('Leave the preview without saving?');
    expect(RESET_PREVIEW_QUESTION.title).toBe('Reset the preview to the template?');
    expect(LEAVE_PREVIEW_QUESTION.description).toBe(RESET_PREVIEW_QUESTION.description);
  });
});
