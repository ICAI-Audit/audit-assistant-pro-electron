// The evidence-link screen kit, rendered to markup (no DOM here), and its two thin doors to the main process.
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EvidenceLinkChips } from './EvidenceLinkChips';
import { EvidenceLinksField } from './EvidenceLinksField';
import { evidenceLinksApi, placeKey, relayOtherWindowChanges, type EvidenceLink, type EvidenceUse, type OtherWindowChange } from './evidenceLinksApi';
import { NO_PROGRAM_TEXT, openEvidenceFile, openStepOf, readEvidenceFile } from './openEvidenceFile';
import { UsedIn } from './UsedIn';

vi.mock('@/hooks/useEvidenceFiles', () => ({
  useEvidenceFiles: () => ({ files: [], loading: false, uploadFile: async () => null }),
}));

const link = (over: Partial<EvidenceLink> = {}): EvidenceLink => ({
  fileId: 'f1',
  name: 'Bank confirmation HDFC March 2026.pdf',
  fileType: 'confirmation',
  mimeType: 'application/pdf',
  fileSize: 2048,
  filePath: 'eng-1/user-1/1700000000000-Bank confirmation HDFC March 2026.pdf',
  missing: false,
  addedBy: 'user-1',
  addedAt: '2026-12-05T10:00:00.000Z',
  canRemove: true,
  ...over,
});

const use = (over: Partial<EvidenceUse> = {}): EvidenceUse => ({
  kind: 'ae-box',
  id: 'box-1',
  module: 'Audit Execution',
  label: 'Trade receivables · Test of details',
  route: '/audit-execution?program=p1&box=box-1',
  locked: false,
  ...over,
});

const setBridge = (value: unknown) => {
  (globalThis as unknown as { electronAPI?: unknown }).electronAPI = value;
};

afterEach(() => {
  delete (globalThis as unknown as { electronAPI?: unknown }).electronAPI;
  vi.restoreAllMocks();
});

describe('EvidenceLinkChips', () => {
  it('shows nothing at all with no links', () => {
    expect(renderToStaticMarkup(<EvidenceLinkChips links={[]} onRemove={() => {}} />)).toBe('');
  });

  it('shows the name with the full name as tooltip, and "Remove from here" when it may be removed', () => {
    const html = renderToStaticMarkup(<EvidenceLinkChips links={[link()]} onRemove={() => {}} />);
    expect(html).toContain('aria-label="Attached files"');
    expect(html).toContain('title="Bank confirmation HDFC March 2026.pdf"');
    expect(html).toContain('aria-label="Open Bank confirmation HDFC March 2026.pdf"');
    expect(html).toContain('truncate');
    // Final fix wave (M-8): each cross is named for its file, so a screen reader tells them apart.
    expect(html).toContain('aria-label="Remove from here: Bank confirmation HDFC March 2026.pdf"');
    expect(html).toContain('data-tip="Remove from here"');
  });

  it('shows no cross when the link may not be removed, when read-only, or without a remove action', () => {
    expect(renderToStaticMarkup(<EvidenceLinkChips links={[link({ canRemove: false })]} onRemove={() => {}} />)).not.toContain('Remove from here');
    expect(renderToStaticMarkup(<EvidenceLinkChips links={[link()]} onRemove={() => {}} readOnly />)).not.toContain('Remove from here');
    expect(renderToStaticMarkup(<EvidenceLinkChips links={[link()]} />)).not.toContain('Remove from here');
  });

  it('shows a file no longer in the Vault muted, not openable, removable only', () => {
    const html = renderToStaticMarkup(<EvidenceLinkChips links={[link({ missing: true })]} onRemove={() => {}} />);
    expect(html).toContain('No longer in the Evidence Vault');
    expect(html).toContain('text-muted-foreground');
    expect(html).not.toContain('aria-label="Open ');
    expect(html).toContain('aria-label="Remove from here: ');
  });

  it('uses theme colours only', () => {
    const html = renderToStaticMarkup(<EvidenceLinkChips links={[link(), link({ fileId: 'f2', missing: true })]} onRemove={() => {}} />);
    expect(html).not.toMatch(/(?:bg|text|border)-(?:red|green|blue|gray|slate|zinc|amber|yellow)-\d/);
    expect(html).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});

describe('UsedIn', () => {
  const render = (uses: EvidenceUse[]) => renderToStaticMarkup(<StaticRouter location="/evidence"><UsedIn uses={uses} /></StaticRouter>);

  it('shows nothing for a file used nowhere', () => {
    expect(render([])).toBe('');
  });

  it('links the first place with its module and exact place', () => {
    const html = render([use()]);
    expect(html).toContain('href="/audit-execution?program=p1&amp;box=box-1"');
    expect(html).toContain('Audit Execution · Trade receivables · Test of details');
    expect(html).not.toContain('more');
  });

  it('says how many more there are', () => {
    const html = render([use(), use({ kind: 'tax-clause', id: 'c1', module: 'Tax Audit', label: 'Clause 21(a)', route: '/tax-audit' }), use({ id: 'box-2' })]);
    expect(html).toContain('+2 more');
    expect(html).toContain('data-tip="Show all 3 places"');
  });

  it('marks a locked place', () => {
    expect(render([use({ locked: true })])).toContain('role="img" aria-label="Locked"');
  });

  it('closing round: the marker and tooltip carry the kind\'s own reason; a finished place is not called locked', () => {
    const note = use({ kind: 'review-note', id: 'n1', module: 'Review Notes', label: 'Cash count', route: '/review-notes', locked: true });
    const withReason = (reason: { text: string; finished: boolean }) => renderToStaticMarkup(
      <StaticRouter location="/evidence"><UsedIn uses={[note]} reasons={{ 'review-note:n1': reason }} /></StaticRouter>,
    );
    const cleared = withReason({ text: 'This review note is cleared.', finished: true });
    expect(cleared).toContain('title="Review Notes · Cash count: This review note is cleared."');
    expect(cleared).toContain('aria-label="This review note is cleared."');
    expect(cleared).not.toMatch(/locked/i);
    expect(cleared).not.toContain('lucide-lock');
    const approved = withReason({ text: 'This review note is locked after approval.', finished: false });
    expect(approved).toContain('lucide-lock');
    expect(approved).toContain('aria-label="This review note is locked after approval."');
    expect(approved).not.toContain('(locked)');
  });

  it('fix round 6: "Remove from here" only on the places the service says are removable, named for the keyboard', () => {
    const other = use({ kind: 'tax-clause', id: 'c1', module: 'Tax Audit', label: 'Clause 21 (Form 3CD draft, converted to Form No. 26)', route: '/tax-audit' });
    const withFile = (uses: EvidenceUse[], removable: string[]) => renderToStaticMarkup(
      <StaticRouter location="/evidence"><UsedIn uses={uses} fileId="f1" engagementId="eng-1" removable={removable} /></StaticRouter>,
    );
    // One place: the button sits beside it.
    const one = withFile([other], ['tax-clause:c1']);
    expect(one).toMatch(/<button[^>]*aria-label="Remove from here: Tax Audit · Clause 21 \(Form 3CD draft, converted to Form No. 26\)"[^>]*data-tip="Remove from here"/);
    // Not removable (a locked place, or none given): no button.
    expect(withFile([other], [])).not.toContain('Remove from here');
    expect(render([other])).not.toContain('Remove from here');
  });

  it('shows a place without a route as plain text, not a link', () => {
    const html = render([use({ module: 'Evidence Vault', label: 'A record that no longer exists', route: '' })]);
    expect(html).toContain('Evidence Vault · A record that no longer exists');
    expect(html).not.toContain('<a');
  });
});

describe('EvidenceLinksField (first render, before the list is read)', () => {
  const place = { kind: 'ae-box', id: 'box-1' };

  it('shows the label, the Attach button and a loading line', () => {
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" />);
    expect(html).toContain('Evidence');
    expect(html).toContain('Attach');
    expect(html).toContain('Loading…');
    // Attach waits until the list is read (re-check item h).
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Attach<\/button>/);
  });

  it('read-only: no Attach', () => {
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" readOnly />);
    expect(html).toContain('Evidence');
    expect(html).not.toContain('Attach');
  });

  it('compact: a paperclip button that says how many files are attached', () => {
    const html = renderToStaticMarkup(<EvidenceLinksField place={place} engagementId="eng-1" compact />);
    expect(html).toContain('aria-label="Evidence: no files attached"');
    expect(html).toContain('lucide-paperclip');
  });

  it('without a place: nothing to attach to, nothing loading, no "No files attached."', () => {
    const html = renderToStaticMarkup(<EvidenceLinksField place={null} engagementId="eng-1" />);
    expect(html).not.toContain('Attach');
    expect(html).not.toContain('Loading…');
    expect(html).not.toContain('No files attached.');
    expect(html).toContain('Evidence');
  });
});

describe('evidenceLinksApi', () => {
  const place = { kind: 'tax-clause', id: 'row-1' };

  it('answers "not available" without the bridge', async () => {
    expect(await evidenceLinksApi.list(place)).toEqual({ ok: false, reason: 'unavailable', message: 'Evidence links are not available.' });
    setBridge({});
    expect(await evidenceLinksApi.deleteFile('f1', [])).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('passes the payload of the fixed interface and returns the answer as it is', async () => {
    const list = vi.fn(async () => ({ ok: true, links: [link()] }));
    const add = vi.fn(async () => ({ ok: true, added: ['f1'], already: [], refused: [] }));
    const deleteFile = vi.fn(async () => ({ ok: false, reason: 'in-use', message: 'In use.', uses: [use()] }));
    setBridge({ evidenceLinks: { list, add, deleteFile } });
    expect(await evidenceLinksApi.list(place)).toEqual({ ok: true, links: [link()] });
    expect(list).toHaveBeenCalledWith({ place });
    await evidenceLinksApi.add(place, ['f1']);
    expect(add).toHaveBeenCalledWith({ place, fileIds: ['f1'] });
    expect(await evidenceLinksApi.deleteFile('f1', [])).toMatchObject({ reason: 'in-use', uses: [use()] });
    expect(deleteFile).toHaveBeenCalledWith({ fileId: 'f1', shownUses: [] });
  });

  it('turns a thrown error or an unreadable answer into plain words', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setBridge({ evidenceLinks: { list: async () => { throw new Error('SQLITE_BUSY: database is locked'); }, remove: async () => undefined } });
    expect(await evidenceLinksApi.list(place)).toEqual({ ok: false, reason: 'failed', message: 'This could not be done. Try again.' });
    expect(await evidenceLinksApi.remove(place, 'f1')).toMatchObject({ ok: false, reason: 'failed' });
  });

  it('keys a place', () => {
    expect(placeKey({ kind: 'ae-box', id: 'b1' })).toBe('ae-box:b1');
    expect(placeKey(null)).toBeNull();
    expect(placeKey({ kind: 'ae-box', id: '' })).toBeNull();
  });
});

describe('readEvidenceFile: the one way the kit reads a Vault file', () => {
  it('says a missing link is no longer in the Vault, without asking the main process', async () => {
    const downloadFile = vi.fn();
    setBridge({ downloadFile });
    expect(await readEvidenceFile(link({ missing: true }))).toEqual({ ok: false, reason: 'missing', message: 'This file is no longer in the Evidence Vault.' });
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it('reads through the evidence download channel by the recorded path', async () => {
    const downloadFile = vi.fn(async () => ({ buffer: new Uint8Array([37, 80, 68, 70]), mimeType: null }));
    setBridge({ downloadFile });
    const result = await readEvidenceFile(link());
    expect(downloadFile).toHaveBeenCalledWith('evidence', link().filePath);
    expect(result).toMatchObject({ ok: true, mimeType: 'application/pdf' });
    // a Vault row works too
    await readEvidenceFile({ name: 'a.pdf', file_path: 'eng-1/u/1-a.pdf', mime_type: null });
    expect(downloadFile).toHaveBeenLastCalledWith('evidence', 'eng-1/u/1-a.pdf');
  });

  it('tells apart missing bytes, a refusal and any other failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setBridge({ downloadFile: async () => { throw new Error('File not found'); } });
    expect(await readEvidenceFile(link())).toMatchObject({ reason: 'missing' });
    const refuse = async () => { throw new Error('Evidence file is outside the authenticated user’s engagement access.'); };
    // the service says the file is still there: a real refusal
    const usageOf = vi.fn(async () => ({ ok: false, reason: 'no-access', message: 'No.' }));
    setBridge({ downloadFile: refuse, evidenceLinks: { usageOf } });
    expect(await readEvidenceFile(link())).toMatchObject({ reason: 'refused', message: 'You do not have permission to open this file.' });
    expect(usageOf).toHaveBeenCalledWith({ fileId: 'f1' });
    // the service no longer knows the file: it was deleted after the list was read
    setBridge({ downloadFile: refuse, evidenceLinks: { usageOf: async () => ({ ok: false, reason: 'not-found', message: 'Gone.' }) } });
    expect(await readEvidenceFile(link())).toMatchObject({ reason: 'missing', message: 'This file is no longer in the Evidence Vault.' });
    // a Vault row works by its id; without the service it stays a refusal
    setBridge({ downloadFile: refuse });
    expect(await readEvidenceFile({ name: 'a.pdf', file_path: 'p', id: 'f9' })).toMatchObject({ reason: 'refused' });
    setBridge({ downloadFile: async () => { throw new Error('EIO: i/o error, read C:\\Users\\x\\file.pdf'); } });
    expect(await readEvidenceFile(link())).toMatchObject({ reason: 'failed', message: 'This file could not be opened. Please try again.' });
    setBridge({ downloadFile: async () => ({ buffer: 'not bytes', mimeType: null }) });
    expect(await readEvidenceFile(link())).toMatchObject({ reason: 'failed' });
  });

  it('says so outside the desktop application', async () => {
    expect(await readEvidenceFile(link())).toMatchObject({ reason: 'unavailable' });
  });
});

describe('openEvidenceFile: a safe type opens in the system application; any other type is downloaded', () => {
  const answer = (reason: string, message = `Answer: ${reason}.`) => ({ ok: false as const, reason, message });

  it('openStepOf: opened, download, or the message only', () => {
    expect(openStepOf({ ok: true, opened: true })).toEqual({ kind: 'opened' });
    for (const reason of ['not-openable', 'unavailable', 'failed']) expect(openStepOf(answer(reason))).toEqual({ kind: 'download' });
    expect(openStepOf(answer('not-found'))).toEqual({ kind: 'refused', message: 'This file is no longer in the Evidence Vault.' });
    expect(openStepOf(answer('no-access'))).toEqual({ kind: 'refused', message: 'You do not have permission to open this file.' });
    expect(openStepOf(answer('something-new', 'Plain words.'))).toEqual({ kind: 'refused', message: 'Plain words.' });
    // The system had no program for it: downloaded, with one plain line saying why (review M-1).
    expect(openStepOf(answer('open-failed'))).toEqual({ kind: 'download', notice: NO_PROGRAM_TEXT });
  });

  it('an e-mail (.msg) is not opened by the service, so it is downloaded', async () => {
    const downloadFile = vi.fn(async () => ({ buffer: new Uint8Array([1]), mimeType: 'application/vnd.ms-outlook' }));
    setBridge({ downloadFile });
    const api = { openFile: vi.fn(async () => answer('not-openable')), usageOf: vi.fn() };
    vi.stubGlobal('document', { createElement: () => ({ click: vi.fn() }), body: { appendChild: vi.fn(), removeChild: vi.fn() } });
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() }));
    vi.stubGlobal('window', { setTimeout: (fn: () => void) => fn() });
    try {
      expect(await openEvidenceFile(link({ name: 'Letter from bank.msg' }), api)).toBe(true);
      expect(downloadFile).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('asks the service by file id (a link or a Vault row) and does not download what was opened', async () => {
    const downloadFile = vi.fn();
    setBridge({ downloadFile });
    const api = { openFile: vi.fn(async () => ({ ok: true as const, opened: true as const })), usageOf: vi.fn() };
    expect(await openEvidenceFile(link(), api)).toBe(true);
    expect(await openEvidenceFile({ name: 'a.pdf', file_path: 'eng-1/u/1-a.pdf', id: 'f7' }, api)).toBe(true);
    expect(api.openFile.mock.calls).toEqual([['f1'], ['f7']]);
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it('falls back to the download for a type that is not opened; a gone or refused file is only told', async () => {
    const downloadFile = vi.fn(async () => { throw new Error('File not found'); });
    setBridge({ downloadFile });
    const notOpenable = { openFile: vi.fn(async () => answer('not-openable')), usageOf: vi.fn() };
    expect(await openEvidenceFile(link({ name: 'tool.exe' }), notOpenable)).toBe(false);
    expect(downloadFile).toHaveBeenCalledTimes(1);
    for (const reason of ['not-found', 'no-access']) {
      const api = { openFile: vi.fn(async () => answer(reason)), usageOf: vi.fn() };
      expect(await openEvidenceFile(link(), api)).toBe(false);
    }
    expect(downloadFile).toHaveBeenCalledTimes(1);
  });

  it('a missing link or an Audit Execution row with no Vault file never reaches the service', async () => {
    const api = { openFile: vi.fn(), usageOf: vi.fn() };
    expect(await openEvidenceFile(link({ missing: true }), api)).toBe(false);
    expect(await openEvidenceFile(link({ fileId: 'missing:a1', filePath: '' }), api)).toBe(false);
    expect(api.openFile).not.toHaveBeenCalled();
  });
});

describe('changes made in another window of the app (fix round 2)', () => {
  it("become this window's own events, so its lists refresh; one subscription per window", () => {
    const events: { type: string; detail: unknown }[] = [];
    vi.stubGlobal('window', { dispatchEvent: (event: CustomEvent) => { events.push({ type: event.type, detail: event.detail }); return true; } });
    let listener: ((change: OtherWindowChange) => void) | null = null;
    const unsubscribe = vi.fn();
    const subscribe = vi.fn((fn: (change: OtherWindowChange) => void) => { listener = fn; return unsubscribe; });
    try {
      const stop = relayOtherWindowChanges(subscribe);
      expect(relayOtherWindowChanges(subscribe)).toBe(stop);
      expect(subscribe).toHaveBeenCalledTimes(1);
      listener?.({ links: true, files: false });
      listener?.({ links: true, files: true });
      expect(events).toEqual([
        { type: 'vera:evidence-links-changed', detail: { engagementId: null } },
        { type: 'vera:evidence-links-changed', detail: { engagementId: null } },
        { type: 'vera:evidence-files-changed', detail: null },
      ]);
      stop();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does nothing outside the desktop application', () => {
    expect(() => relayOtherWindowChanges(undefined)()).not.toThrow();
  });
});
