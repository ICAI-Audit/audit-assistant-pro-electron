import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DETAILS_MESSAGES,
  detailsChanges,
  detailsFailureText,
  editDetailsBlock,
  nameProblem,
  isVaultFileType,
  splitFileName,
  VAULT_FILE_TYPES,
} from './evidenceDetails';

const CLOSED = 'This assignment is closed. A Manager, Partner or Admin must reopen it before anything can be changed.';

describe('splitFileName', () => {
  it('keeps the ending apart from the part that is edited', () => {
    expect(splitFileName('Bank letter.March.pdf')).toEqual({ base: 'Bank letter.March', ending: '.pdf' });
    expect(splitFileName('README')).toEqual({ base: 'README', ending: '' });
    expect(splitFileName('.hidden')).toEqual({ base: '.hidden', ending: '' });
  });
});

describe('isVaultFileType (fix round 1, concern 4)', () => {
  it("is true for the Vault's five types and a file with no type; a module's own type is not one", () => {
    for (const t of VAULT_FILE_TYPES) expect(isVaultFileType(t.value)).toBe(true);
    expect(isVaultFileType('')).toBe(true);
    expect(isVaultFileType(null)).toBe(true);
    expect(isVaultFileType('appointment_letter')).toBe(false);
    expect(isVaultFileType('Working paper')).toBe(false);
  });
});

describe('editDetailsBlock', () => {
  const staff = { managerOrAbove: false };
  const manager = { managerOrAbove: true };
  it('a draft or prepared file can be edited by the team', () => {
    expect(editDetailsBlock({ locked: 0, approval_stage: 'draft' }, staff)).toBeNull();
    expect(editDetailsBlock({ locked: 0, approval_stage: 'prepared' }, staff)).toBeNull();
  });
  it('an approved or locked file by no one; reviewed by a Manager or above only; nothing on a closed assignment', () => {
    expect(editDetailsBlock({ locked: 1, approval_stage: 'draft' }, manager)).toBe(DETAILS_MESSAGES.sealed);
    expect(editDetailsBlock({ locked: false, approval_stage: 'approved' }, manager)).toBe(DETAILS_MESSAGES.sealed);
    expect(editDetailsBlock({ locked: 0, approval_stage: 'reviewed' }, staff)).toBe(DETAILS_MESSAGES.reviewed);
    expect(editDetailsBlock({ locked: 0, approval_stage: 'reviewed' }, manager)).toBeNull();
    expect(editDetailsBlock({ locked: 0, approval_stage: 'draft' }, { ...manager, closedMessage: CLOSED })).toBe(CLOSED);
  });
  it('fix round 1 (I-4): a file used in a locked place by no one, naming each place with its own reason', () => {
    const uses = [
      { kind: 'ae-box', id: 'b1', module: 'Audit Execution', label: 'Trade receivables · Confirmations', route: '', locked: true },
      { kind: 'review-note', id: 'rn1', module: 'Review Notes', label: 'Bank note', route: '', locked: false },
      { kind: 'tax-clause', id: 'r2', module: 'Tax Audit', label: 'Clause 31', route: '', locked: true },
    ];
    const reasons = { 'ae-box:b1': { text: 'This box is locked.', finished: false } };
    expect(editDetailsBlock({ locked: 0, approval_stage: 'draft' }, { ...manager, uses, reasons })).toBe(
      'The details of this file cannot be changed now. Audit Execution · Trade receivables · Confirmations: this box is locked. Tax Audit · Clause 31: this place takes no change now.',
    );
    expect(editDetailsBlock({ locked: 0, approval_stage: 'draft' }, { ...staff, uses: [uses[1]], reasons })).toBeNull();
    // The file's own seal and the closed assignment are said first, as before.
    expect(editDetailsBlock({ locked: 1, approval_stage: 'draft' }, { ...manager, uses, reasons })).toBe(DETAILS_MESSAGES.sealed);
  });
});

describe('nameProblem and detailsChanges', () => {
  const file = { name: 'Bank letter.pdf', file_type: 'document', workpaper_ref: 'A.1' };
  it('refuses an empty or unusable name', () => {
    expect(nameProblem('  ', '.pdf')).toBe(DETAILS_MESSAGES.nameEmpty);
    expect(nameProblem('a/b', '.pdf')).toBe(DETAILS_MESSAGES.nameUnusable);
    expect(nameProblem('Bank letter', '.pdf')).toBeNull();
  });
  it('sends only what changed, and the name always with its own ending', () => {
    expect(detailsChanges(file, { base: 'Bank letter', fileType: 'document', reference: 'A.1' })).toBeNull();
    expect(detailsChanges(file, { base: ' Bank confirmation ', fileType: 'confirmation', reference: '' })).toEqual({
      name: 'Bank confirmation.pdf',
      file_type: 'confirmation',
      workpaper_ref: null,
    });
    expect(detailsChanges(file, { base: 'Bank letter', fileType: 'document', reference: ' B.2 ' })).toEqual({ workpaper_ref: 'B.2' });
  });
});

describe('detailsFailureText', () => {
  it("keeps the main process's own sentences and never shows raw database text", () => {
    expect(detailsFailureText({ message: 'This evidence is approved or locked. A Manager, Partner or Admin must unlock it, with a reason, before it can be changed.' })).toBe(DETAILS_MESSAGES.sealed);
    expect(detailsFailureText(new Error(CLOSED))).toBe(CLOSED);
    expect(detailsFailureText({ message: 'Update includes a protected or inaccessible row or field.' })).toBe('You cannot change this file.');
    expect(detailsFailureText(new Error('SQLITE_CONSTRAINT: NOT NULL constraint failed: evidence_files.name'))).toBe(DETAILS_MESSAGES.failed);
  });

  it("uses the main process's words for the name (electron/evidence-links.cjs)", () => {
    const source = readFileSync(resolve(process.cwd(), 'electron/evidence-links.cjs'), 'utf8');
    const words = (key: string) => {
      const found = new RegExp(`\\b${key}:\\s*'((?:[^'\\\\]|\\\\.)*)'`).exec(source)?.[1];
      return found?.replace(/\\\\/g, '\\');
    };
    expect(words('nameEmpty')).toBe(DETAILS_MESSAGES.nameEmpty);
    expect(words('nameUnusable')).toBe(DETAILS_MESSAGES.nameUnusable);
    expect(detailsFailureText({ message: `Refused: ${words('keepEnding')}` })).toBe(words('keepEnding'));
    // Fix round 1: the locked-use refusal, the module's own type and the Vault's five types.
    expect(words('lockedUseDetails')).toBe(DETAILS_MESSAGES.lockedUseDetails);
    expect(words('typeFixed')).toBe(DETAILS_MESSAGES.typeFixed);
    expect(words('placeLockedPlain')).toBe(DETAILS_MESSAGES.placeLockedPlain);
    const lockedUse = `${words('lockedUseDetails')} Audit Execution · Confirmations: this box is locked.`;
    expect(detailsFailureText({ message: `Error invoking remote method: Error: ${lockedUse}` })).toBe(lockedUse);
    expect(detailsFailureText({ message: `Refused: ${words('typeFixed')}` })).toBe(words('typeFixed'));
    expect(detailsFailureText({ message: `Refused: ${words('typeGeneral')}` })).toBe(words('typeGeneral'));
  });
});
