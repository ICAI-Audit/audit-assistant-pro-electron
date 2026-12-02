import { describe, expect, it } from 'vitest';
import {
  BLOCK_UNTIL_PAN_ENTERED, IDENTITY_MESSAGES as M, REQUIRE_CIN_FOR_COMPANIES, REQUIRE_LLPIN_FOR_LLPS,
  editLlpin, entityKind, formatLlpin, identityFromClient, missingIdentity, normaliseLlpin, registrationColumn,
  validateClientIdentity,
} from './clientIdentity';
import { CONSTITUTION_TYPES } from '@/data/constitutionTypes';

const PAN = 'ABCCE1234F';
const CIN = 'U12345MH2020PLC123456';

describe('switches', () => {
  it('are all off by default', () => {
    expect([REQUIRE_CIN_FOR_COMPANIES, REQUIRE_LLPIN_FOR_LLPS, BLOCK_UNTIL_PAN_ENTERED]).toEqual([false, false, false]);
  });
});

describe('entityKind', () => {
  it('classifies every constitution of the application', () => {
    const kinds = Object.fromEntries(CONSTITUTION_TYPES.map((t) => [t.value, entityKind(t.value)]));
    expect(kinds).toEqual({
      company: 'company', private_limited_company: 'company', unlisted_public_company: 'company', llp: 'llp',
      partnership: 'other', proprietorship: 'other', trust: 'other', society: 'other', aop: 'other', huf: 'other', cooperative: 'other',
    });
  });
  it('reads free text and treats the absent or unrecognised as unknown', () => {
    expect(['One Person Company', 'Section 8 Company', 'Public Limited', 'OPC'].map(entityKind)).toEqual(['company', 'company', 'company', 'company']);
    expect(entityKind('Limited Liability Partnership (LLP)')).toBe('llp');
    expect([entityKind(''), entityKind(null), entityKind(undefined), entityKind('xyz')]).toEqual(['unknown', 'unknown', 'unknown', 'unknown']);
  });
});

describe('validateClientIdentity: PAN', () => {
  it('is required for every entity type', () => {
    for (const { value } of CONSTITUTION_TYPES) expect(validateClientIdentity({ entityType: value }).errors.pan).toBe(M.panRequired);
    expect(validateClientIdentity({ pan: '   ' }).errors.pan).toBe(M.panRequired);
  });
  it('rejects a bad or over-long PAN', () => {
    for (const pan of ['ABCDE12345', 'ABCD1234F', 'ABCDE1234FG', '1BCDE1234F', 'ABCDE-1234F']) {
      expect(validateClientIdentity({ pan }).errors.pan).toBe(M.panInvalid);
    }
  });
  it('accepts lowercase and spaces and returns the saved form', () => {
    const result = validateClientIdentity({ pan: ' abcce 1234 f ', entityType: 'company' });
    expect(result.valid).toBe(true);
    expect(result.values.pan).toBe(PAN);
  });
  it('warns, without blocking, when the 4th character does not fit the entity type', () => {
    const result = validateClientIdentity({ pan: 'ABCPE1234F', entityType: 'company' });
    expect(result.valid).toBe(true);
    expect(result.warnings.pan).toContain('"P"');
    expect(validateClientIdentity({ pan: PAN, entityType: 'company' }).warnings.pan).toBeUndefined();
    expect(validateClientIdentity({ pan: 'ABCFE1234F', entityType: 'llp' }).warnings.pan).toBeUndefined();
    expect(validateClientIdentity({ pan: 'ABCPE1234F', entityType: 'proprietorship' }).warnings.pan).toBeUndefined();
    expect(validateClientIdentity({ pan: 'ABCPE1234F' }).warnings.pan).toBeUndefined();
  });
});

describe('validateClientIdentity: CIN and LLPIN', () => {
  it('checks a CIN for a company when entered, and only then', () => {
    expect(validateClientIdentity({ pan: PAN, entityType: 'company' }).valid).toBe(true);
    expect(validateClientIdentity({ pan: PAN, entityType: 'company', cin: CIN.toLowerCase() }).values.cin).toBe(CIN);
    for (const cin of ['U123', `${CIN}7`, 'X12345MH2020PLC123456', 'AAA-1234']) {
      expect(validateClientIdentity({ pan: PAN, entityType: 'company', cin }).errors.cin).toBe(M.cinInvalid);
    }
  });
  it('checks an LLPIN for an LLP, with or without the hyphen and with pasted spaces', () => {
    for (const llpin of ['AAA-1234', 'aaa1234', ' AAA 1234 ', 'aaa-1234']) {
      const result = validateClientIdentity({ pan: PAN, entityType: 'llp', llpin });
      expect(result.errors.llpin).toBeUndefined();
      expect(result.values.llpin).toBe('AAA-1234');
    }
    for (const llpin of ['AA-1234', 'AAA-123', 'AAA-12345', '1234-AAA', CIN]) {
      expect(validateClientIdentity({ pan: PAN, entityType: 'llp', llpin }).errors.llpin).toBe(M.llpinInvalid);
    }
  });
  it('ignores the box an entity type does not show', () => {
    expect(validateClientIdentity({ pan: PAN, entityType: 'trust', cin: 'junk', llpin: 'junk' }).valid).toBe(true);
  });
  it('with an unknown type both are optional but checked', () => {
    expect(validateClientIdentity({ pan: PAN }).valid).toBe(true);
    expect(validateClientIdentity({ pan: PAN, cin: 'x', llpin: 'y' }).errors).toEqual({ cin: M.cinInvalid, llpin: M.llpinInvalid });
  });
  it('demands them only with the switches on', () => {
    expect(validateClientIdentity({ pan: PAN, entityType: 'company' }, { requireCin: true }).errors.cin).toBe(M.cinRequired);
    expect(validateClientIdentity({ pan: PAN, entityType: 'llp' }, { requireLlpin: true }).errors.llpin).toBe(M.llpinRequired);
    expect(validateClientIdentity({ pan: PAN, entityType: 'trust' }, { requireCin: true, requireLlpin: true }).valid).toBe(true);
    expect(validateClientIdentity({ pan: PAN }, { requireCin: true, requireLlpin: true }).valid).toBe(true);
  });
});

describe('formatLlpin', () => {
  it('places the hyphen after the third letter', () => {
    expect(formatLlpin('AA')).toBe('AA');
    expect(formatLlpin('aaa')).toBe('AAA-');
    for (const text of ['AAA1234', 'aaa-1234', ' AAA 1234 ', 'AAA-1234']) expect(formatLlpin(text)).toBe('AAA-1234');
  });
  it('drops digits among the letters, letters among the digits, and anything over length', () => {
    expect(formatLlpin('1A2A3A')).toBe('AAA-');
    expect(formatLlpin('AAAB1C2')).toBe('AAA-12');
    expect(formatLlpin('AAA123456')).toBe('AAA-1234');
  });
  it('stored text that is not a whole LLPIN is not reshaped', () => {
    expect(normaliseLlpin('u12345mh2020plc123456')).toBe(CIN);
  });
});

describe('editLlpin', () => {
  const typed = (previous: string, raw: string, caret = raw.length) => editLlpin(previous, raw, caret, false, true);
  const erased = (previous: string, raw: string, caret = raw.length) => editLlpin(previous, raw, caret, true, false);
  it('adds the hyphen as the third letter is typed', () => {
    expect(typed('AA', 'AAA')).toEqual({ value: 'AAA-', caret: 4 });
  });
  it('rejects a letter after the hyphen, a digit before it and a ninth character', () => {
    expect(typed('AAA-', 'AAA-B')).toEqual({ value: 'AAA-', caret: 4 });
    expect(typed('', '1')).toEqual({ value: '', caret: 0 });
    expect(typed('AAA-1234', 'AAA-12345')).toEqual({ value: 'AAA-1234', caret: 8 });
  });
  it('Backspace removes the first digit, then the hyphen, then a letter', () => {
    expect(erased('AAA-1', 'AAA-')).toEqual({ value: 'AAA-', caret: 4 });
    expect(erased('AAA-', 'AAA')).toEqual({ value: 'AAA', caret: 3 });
    expect(erased('AAA', 'AA')).toEqual({ value: 'AA', caret: 2 });
    expect(typed('AAA', 'AAA1')).toEqual({ value: 'AAA-1', caret: 5 });
  });
  it('keeps the caret where an edit is made in the middle', () => {
    expect(erased('AAA-1234', 'AAA-134', 5)).toEqual({ value: 'AAA-134', caret: 5 });
    expect(typed('AAA-134', 'AAA-1234', 6)).toEqual({ value: 'AAA-1234', caret: 6 });
    expect(erased('ABC-1234', 'AC-1234', 1)).toEqual({ value: 'AC-1234', caret: 1 });
    expect(typed('AC-1234', 'AXC-1234', 2)).toEqual({ value: 'AXC-1234', caret: 2 });
    expect(erased('AAA-12', 'AAA12', 3)).toEqual({ value: 'AAA-12', caret: 3 });
  });
  it('formats pasted text', () => {
    for (const raw of ['AAA1234', 'aaa-1234', ' AAA 1234 ', 'AAA-1234']) {
      expect(editLlpin('', raw, raw.length, false, false)).toEqual({ value: 'AAA-1234', caret: 8 });
    }
  });
});

describe('the shared cin column', () => {
  it('is read by entity type', () => {
    expect(identityFromClient({ constitution: 'llp', cin: 'aaa1234' }).llpin).toBe('AAA-1234');
    expect(identityFromClient({ constitution: 'company', cin: CIN }).cin).toBe(CIN);
    expect(identityFromClient({ cin: 'AAA-1234' }).llpin).toBe('AAA-1234');
  });
  it('is written by entity type and keeps its value where no box is shown', () => {
    expect(registrationColumn('company', CIN, 'AAA-1234')).toBe(CIN);
    expect(registrationColumn('llp', CIN, 'aaa1234')).toBe('AAA-1234');
    expect(registrationColumn('other', '', '', 'OLD')).toBe('OLD');
  });
  it('says what a saved client is missing', () => {
    expect(missingIdentity({ constitution: 'company' })).toEqual({ pan: true, cin: true, llpin: false });
    expect(missingIdentity({ constitution: 'llp', pan: 'ABCFE1234F', cin: 'AAA-1234' })).toEqual({ pan: false, cin: false, llpin: false });
    expect(missingIdentity({ constitution: 'trust', pan: 'bad' })).toEqual({ pan: true, cin: false, llpin: false });
  });
});
