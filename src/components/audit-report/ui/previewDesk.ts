/** Shared pieces of the three report previews (Main report, CARO 2020, IFC). On-screen only: nothing here reaches Word or PDF. */

/** Class for the scrolling pane that holds a preview sheet. */
export const DESK_CLASS = 'report-desk';

/**
 * The preview as a sheet of paper on a desk with one scrollbar: the desk scrolls, the sheet grows with its text and
 * the editor's format bar stays at the top. Scoped under `DESK_CLASS`; the shared preview styles are not changed.
 */
export const PAPER_DESK_STYLES = `
.${DESK_CLASS} .report-preview { max-width: 820px; margin: 0 auto; border: 0; background: transparent; }
.${DESK_CLASS} .report-preview > div:first-child { position: sticky; top: -16px; z-index: 5; background: hsl(var(--card)); border: 1px solid hsl(var(--border)); border-radius: 8px; margin-bottom: 12px; }
.${DESK_CLASS} .report-preview [contenteditable] { height: auto; min-height: 320px; overflow: visible; max-width: none; padding: 56px 64px; border-radius: 4px; box-shadow: var(--shadow-lg); }
`;

export const SAVED_PREVIEW_TEXT =
  'Word and PDF use the saved preview. After changing the report or the signing details, click Reset to Template and then Save Preview.';

export const LEAVE_PREVIEW_QUESTION = {
  title: 'Leave the preview without saving?',
  description: 'Changes typed in this preview are not saved and will be lost.',
  confirm: 'Leave without saving',
  cancel: 'Stay',
  destructive: true,
} as const;

export const RESET_PREVIEW_QUESTION = {
  title: 'Reset the preview to the template?',
  description: 'Changes typed in this preview are not saved and will be lost.',
  confirm: 'Reset',
  cancel: 'Cancel',
  destructive: true,
} as const;
