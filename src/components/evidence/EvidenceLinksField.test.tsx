// The evidence field when its list could not be read, and once it is read (integration round, re-check item h).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  current: { links: [], loading: false, refreshing: false, error: null as string | null, lockedMessage: null as string | null, refresh: async () => {}, add: async () => ({}), remove: async () => {} },
}));
vi.mock('./useEvidenceLinks', () => ({ useEvidenceLinks: () => state.current }));
vi.mock('@/hooks/useEvidenceFiles', () => ({
  useEvidenceFiles: () => ({ files: [], loading: false, uploadFile: async () => null }),
}));

import { EvidenceLinksField } from './EvidenceLinksField';

const place = { kind: 'ae-box', id: 'box-1' };
const attachButton = (html: string) => /<button[^>]*>(?:(?!<\/button>).)*Attach<\/button>/.exec(html)?.[0] ?? '';

describe('EvidenceLinksField: a failed list and a read one', () => {
  it('a failed list shows its message with "Try again"; Attach waits', () => {
    state.current = { ...state.current, loading: false, error: 'This could not be done. Try again.' };
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" />);
    expect(html).toContain('role="alert"');
    // Fix round 6: the words without their own "Try again" (the button says it).
    expect(html).toContain('This could not be done.');
    expect(html).not.toContain('This could not be done. Try again.');
    expect(html).toMatch(/<button[^>]*>Try again<\/button>/);
    expect(attachButton(html)).toContain('disabled=""');
  });

  it('once the list is read, Attach can be used and there is no "Try again"', () => {
    state.current = { ...state.current, loading: false, error: null };
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" />);
    expect(html).not.toContain('Try again');
    expect(attachButton(html)).not.toContain('disabled=""');
    expect(html).toContain('No files attached.');
  });
});

describe('EvidenceLinksField: a place the service reports locked (fix round 6, user test J7)', () => {
  const CLOSED = 'This assignment is closed. A Manager, Partner or Admin must reopen it before anything can be changed.';
  it('a closed assignment: no Attach, the reason in the rule\'s own words', () => {
    state.current = { ...state.current, error: null, lockedMessage: CLOSED };
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" />);
    expect(html).toContain(CLOSED);
    expect(attachButton(html)).toBe('');
  });
  it('a screen that says the reason itself (lockReasonShown): no second message', () => {
    state.current = { ...state.current, error: null, lockedMessage: 'This clause is locked.' };
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" readOnly lockReasonShown />);
    expect(html).not.toContain('This clause is locked.');
    expect(attachButton(html)).toBe('');
  });
  it("a field the screen made read only without saying why: the service's reason is given (fix round 8, AJE year)", () => {
    const YEAR = 'This financial year is locked or final in Financial Statement Review. A Manager, Partner or Admin can unlock it in Config, under Financial periods.';
    state.current = { ...state.current, error: null, lockedMessage: YEAR };
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" readOnly />);
    expect(html).toContain(YEAR);
    expect(attachButton(html)).toBe('');
  });
});

describe('EvidenceLinksField: the compact paperclip (fix round 7, M-1)', () => {
  it('has a tooltip with the same words as its name', () => {
    state.current = { ...state.current, error: null, lockedMessage: null, links: [] };
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" label="Audit summary memorandum" compact />);
    expect(html).toContain('aria-label="Audit summary memorandum: no files attached"');
    expect(html).toContain('data-tip="Audit summary memorandum: no files attached"');
  });
  it('a failed read is not "no files": the clip names its item and says its files could not be loaded (fix round 8, third window re-check)', () => {
    state.current = { ...state.current, error: 'This could not be done. Try again.', lockedMessage: null, links: [] };
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" label="Audit summary memorandum" compact />);
    expect(html).toContain('aria-label="Audit summary memorandum: files could not be loaded. Try again."');
    expect(html).toContain('data-tip="Audit summary memorandum: files could not be loaded. Try again."');
    expect(html).not.toContain('no files attached');
  });
});
