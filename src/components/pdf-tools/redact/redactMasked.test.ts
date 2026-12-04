// The Redact run on a statement whose account number is printed masked (reviewer report, December 2026):
// the typed values are the two ends of the masked number. The same digits stand inside amounts, longer
// numbers and reference strings on the page, and, as it happens, in the numbers that place the words of
// the rebuilt page's text layer. The real find, review, drawing, build and check, in Node. Every
// identifier here is invented.
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { inspectPdf } from '@/lib/pdf-tools/inspect';
import { addPageNumbers, defaultPageNumberOptions } from '@/lib/pdf-tools/pageNumbers';
import { findTargets, loosePlacesOf } from '@/lib/pdf-tools/redactCheck';
import { openPdfjs } from '@/lib/pdf-tools/testRedactPdf';
import { createWorkingListStore, LIST_MAX_BYTES, LIST_WARN_BYTES } from '@/lib/pdf-tools/workingList';
import type { WorkingFile } from '@/lib/pdf-tools/types';
import { Run, type RunContext, type StepDeps } from '../toolStep';
import { findInFile } from './redactFindRun';
import { DEFAULT_CHOICES, runOptionsFrom } from './redactChoices';
import { makeStep } from './redactRun';
import { initialReview, reviewReducer } from './reviewState';
import { nodeEnv, type NodeEnv } from './testRedactRun';

vi.setConfig({ testTimeout: 240_000 });

let env: NodeEnv;
beforeAll(async () => {
  env = await nodeEnv();
}, 120_000);
afterAll(async () => {
  await env?.close();
});

const MASKED = '555XXXXXXXX777';
const CUSTOMER = '004417731';
const TERMS = [CUSTOMER, '555', '777'].map((text) => ({ text, reason: '' }));
/** Text that holds the typed digits only inside something longer: it is not a place, and it stays. */
const KEPT = ['55570500034777:Int.Coll:01-08-2026', '1523555487/NWF', '34777', '5557IGP002047624/AMD004/BINSTA', '15,55,068.09Dr', '17,77,100.00'];

let seq = 0;
const pdf = (name: string, bytes: Uint8Array, pageCount: number): WorkingFile => ({
  id: `in-${++seq}`,
  name,
  kind: 'pdf',
  mimeType: 'application/pdf',
  origin: 'computer',
  bytes,
  size: bytes.byteLength,
  pageCount,
  wasProtected: false,
  hasRestrictions: false,
  hasSignature: false,
  sentTo: [],
});

function harness() {
  const store = createWorkingListStore();
  store.setContext('u1:A');
  const ctx: RunContext = { contextKey: 'u1:A', session: store.getState().session, store, signal: new AbortController().signal, onProgress: vi.fn() };
  const deps: StepDeps = { inspectPdf, paint: async () => undefined, yieldToUi: async () => undefined, newId: () => `id-${++seq}`, maxBytes: LIST_MAX_BYTES, warnBytes: LIST_WARN_BYTES };
  return new Run('redact', ctx, deps);
}

/**
 * A two-page statement, each cell its own show of text. The masked number stands three times on page 1
 * (once in white on a coloured banner). `balanceX` is where the balance column starts and `rowY` the
 * baseline of the first row: the rebuilt page's text layer writes its words at those numbers.
 */
async function statementPdf(balanceX: number, rowY: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const p = doc.addPage([842, 1000]);
  p.drawText('Customer Id:', { x: 30, y: 940, size: 10, font: bold });
  p.drawText(CUSTOMER, { x: 130, y: 940, size: 10, font });
  p.drawText('Account No:', { x: 480, y: 940, size: 10, font: bold });
  p.drawText(MASKED, { x: 600, y: 940, size: 10, font });
  p.drawText(`Statement of transactions in Cash Credit Account ${MASKED} in INR for the period 01/08/2026 - 01/09/2026`, { x: 30, y: 900, size: 10, font });
  p.drawRectangle({ x: 30, y: 865, width: 780, height: 24, color: rgb(1, 0.4, 0) });
  p.drawText('NORTHWIND FIXTURES', { x: 40, y: 872, size: 12, font: bold, color: rgb(1, 1, 1) });
  p.drawText(`Cash Credit Account - ${MASKED}`, { x: 520, y: 872, size: 12, font: bold, color: rgb(1, 1, 1) });
  const rows = [
    ['31/08/2026', '55570500034777:Int.Coll:01-08-2026 to 31-08-2026', '6,26,110.00', '28,42,81,883.68Dr'],
    ['31/08/2026', 'EBANK:SELF/1523555487/NWF CC 34777 TO NWF', '17,77,100.00', '28,36,56,903.68Dr'],
    ['29/08/2026', '5557IGP002047624/AMD004/BINSTA', '2,58,411.80', '15,55,068.09Dr'],
    ['27/08/2026', 'Charges for PORD Customer Payment', '58.00', '13,26,15,068.09Dr'],
  ];
  rows.forEach((row, i) => {
    const y = rowY - i * 22;
    p.drawText(row[0], { x: 34, y, size: 9, font });
    p.drawText(row[1], { x: 190, y, size: 9, font });
    p.drawText(row[2], { x: 440, y, size: 9, font });
    p.drawText(row[3], { x: balanceX, y, size: 9, font });
  });
  const q = doc.addPage([842, 1000]);
  q.drawText('Closing remarks: no further entries in the period', { x: 30, y: 940, size: 10, font });
  return doc.save({ useObjectStreams: false });
}

/** The dialog's path, without the screen: find with the typed values (Strict), every place ticked, then the run. */
async function redacted(name: string, bytes: Uint8Array) {
  const source = pdf(name, bytes, 2);
  const found = await findInFile(source.bytes, { reader: env.renderer, signal: new AbortController().signal, live: () => true, onProgress: () => undefined, terms: TERMS, measure: env.measure });
  let state = reviewReducer(initialReview('strict'), { type: 'loaded', proposals: found.proposals, held: found.held });
  for (const term of TERMS) state = reviewReducer(state, { type: 'add-term', term });
  const options = runOptionsFrom(state, found, { ...DEFAULT_CHOICES }, source.id);
  const typed = found.proposals.filter((proposal) => proposal.kind === 'typed');
  const made = await makeStep(env)(harness(), [source], options);
  return { typed, options, file: made.files[0] };
}

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const doc = await openPdfjs(bytes);
  try {
    const out: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      out.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
    }
    return out;
  } finally {
    await doc.destroy();
  }
}

describe('the Redact run on a masked account number whose two ends are typed', () => {
  const cases: [string, number, number][] = [
    ['an ordinary layout', 700, 838],
    ['the balance column starts 555 pt from the left', 555, 838],
    ['a row stands 777 pt up the page', 700, 777],
    ['both, off the whole point', 555.5, 777.25],
  ];
  for (const [name, balanceX, rowY] of cases) {
    it(`${name}: the result is verified, the three places of each end are gone, and longer numbers stay`, async () => {
      const { typed, options, file } = await redacted('Statement.pdf', await statementPdf(balanceX, rowY));
      // The customer id once, and each end of the masked number three times: nothing inside a longer number.
      expect(typed.map((proposal) => proposal.value).sort()).toEqual([CUSTOMER, '555', '555', '555', '777', '777', '777']);
      expect(file.name).toBe('Statement_redacted.pdf');
      expect(await findTargets(file.bytes, options.targets, new Set([0]))).toEqual({ pages: [], elsewhere: [] });
      const [first] = await pageTexts(file.bytes);
      for (const term of TERMS) expect(loosePlacesOf(first, 'typed', term.text), term.text.slice(0, 1)).toEqual([]);
      expect(first).not.toContain('XXXXXXXX');
      for (const kept of KEPT) expect(first).toContain(kept);
    });
  }

  it('the same file after Page numbers (a "1" at the foot of page 1) is verified too', async () => {
    const numbered = await addPageNumbers(await statementPdf(555, 777), defaultPageNumberOptions(2));
    const { typed, options, file } = await redacted('Statement_numbered.pdf', numbered);
    expect(typed).toHaveLength(7);
    expect(await findTargets(file.bytes, options.targets, new Set([0]))).toEqual({ pages: [], elsewhere: [] });
    const [first] = await pageTexts(file.bytes);
    for (const term of TERMS) expect(loosePlacesOf(first, 'typed', term.text)).toEqual([]);
  });
});
