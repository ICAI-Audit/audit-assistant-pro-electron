import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'module';
import { applyTallyProfile, fetchTallyCompanyProfile, guessConstitution, matchState, missingTallyFields, RESTART_MESSAGE, type TallyCompanyProfile } from './clientTally';

const require = createRequire(import.meta.url);
const tallyXml = require('../../electron/ledger-analysis/tally-xml.cjs');

const EMPTY = {
  name: '', constitution: 'company', contact_person: 'Kept Person', contact_email: '', contact_phone: '',
  address: '', pan: '', cin: '', state: '', pin: '',
};

const profile = (p: Partial<TallyCompanyProfile>): TallyCompanyProfile => ({
  name: '', formalName: '', address: '', state: '', country: '', pin: '', email: '', phone: '', pan: '', gstin: '', cin: '', ...p,
});

describe('matchState', () => {
  it('matches Tally state names, aliases and GSTIN codes', () => {
    expect(matchState('Maharashtra')).toBe('Maharashtra');
    expect(matchState('Orissa')).toBe('Odisha');
    expect(matchState('', '27AAACX1234F1Z5')).toBe('Maharashtra');
    expect(matchState('Atlantis')).toBe('');
  });
});

describe('guessConstitution', () => {
  it('reads CIN / LLPIN first, then the PAN 4th character', () => {
    expect(guessConstitution('U72200MH2015PTC123456', '')).toBe('private_limited_company');
    expect(guessConstitution('U72200MH2015PLC123456', '')).toBe('unlisted_public_company');
    expect(guessConstitution('L72200MH2015PLC123456', '')).toBe('company');
    expect(guessConstitution('AAB-1234', '')).toBe('llp');
    expect(guessConstitution('', 'AAAHX1234F')).toBe('huf');
    expect(guessConstitution('', 'AAAFX1234F')).toBe(''); // firm or LLP: left to the user
  });
});

describe('applyTallyProfile', () => {
  it('fills what Tally holds and leaves the rest untouched', () => {
    const { form, filled } = applyTallyProfile(EMPTY, profile({
      name: 'ABC Pvt Ltd (2025-26)', formalName: 'ABC Private Limited', address: '12 MG Road, Pune',
      state: 'Maharashtra', pin: '411001', email: 'accounts@abc.example', pan: 'AAACA1234F',
      cin: 'U72200MH2015PTC123456', gstin: '27AAACA1234F1Z5',
    }));
    expect(form).toMatchObject({
      name: 'ABC Private Limited', address: '12 MG Road, Pune', state: 'Maharashtra', pin: '411001',
      contact_email: 'accounts@abc.example', pan: 'AAACA1234F', cin: 'U72200MH2015PTC123456',
      constitution: 'private_limited_company', contact_person: 'Kept Person', contact_phone: '',
    });
    expect(filled).not.toContain('contact_phone');
    expect(filled).not.toContain('contact_person');
  });

  it('lists the details the Tally company leaves blank', () => {
    // As seen on a real TallyPrime company: email, mobile, state and PIN entered; no address, PAN, GSTIN or CIN.
    const { filled } = applyTallyProfile(EMPTY, profile({ name: 'Demo', state: 'Delhi', pin: '110001', email: 'a@b.example', phone: '9800000000' }));
    expect(missingTallyFields(filled)).toEqual(['address', 'pan', 'cin']);
  });

  it('ignores malformed PAN and PIN', () => {
    const { form, filled } = applyTallyProfile(EMPTY, profile({ name: 'X', pan: 'NOTAPAN', pin: '4110' }));
    expect(form.pan).toBe('');
    expect(form.pin).toBe('');
    expect(filled).toEqual(['name']);
  });
});

describe('tally-xml parseCompanyProfile', () => {
  const { parseCompanyProfile, blocks } = tallyXml._internal;
  const xml = `<ENVELOPE><BODY><DATA><COLLECTION>
    <COMPANY NAME="ABC Pvt Ltd (2025-26)">
      <BASICCOMPANYFORMALNAME>ABC Private Limited</BASICCOMPANYFORMALNAME>
      <ADDRESS.LIST TYPE="String"><ADDRESS>12 MG Road</ADDRESS><ADDRESS>Pune</ADDRESS></ADDRESS.LIST>
      <STATENAME>Maharashtra</STATENAME><PINCODE>411 001</PINCODE>
      <EMAIL>accounts@abc.example</EMAIL><PHONENUMBER>020-1234567</PHONENUMBER>
      <INCOMETAXNUMBER></INCOMETAXNUMBER>
    </COMPANY></COLLECTION></DATA></BODY></ENVELOPE>`;

  it('reads the company master and derives PAN / CIN from the extra fetch', () => {
    const [b] = blocks(xml, 'COMPANY');
    const extra = '<GSTREGISTRATIONNUMBER>27AAACA1234F1Z5</GSTREGISTRATIONNUMBER><CINNUMBER>U72200MH2015PTC123456</CINNUMBER>';
    const p = parseCompanyProfile(b.open, b.inner, extra);
    expect(p).toMatchObject({
      name: 'ABC Pvt Ltd (2025-26)', formalName: 'ABC Private Limited', address: '12 MG Road, Pune',
      state: 'Maharashtra', pin: '411001', email: 'accounts@abc.example', phone: '020-1234567',
      gstin: '27AAACA1234F1Z5', pan: 'AAACA1234F', cin: 'U72200MH2015PTC123456',
    });
  });
});

describe('fetchTallyCompanyProfile when the app was updated while open', () => {
  const w = globalThis as unknown as { window?: unknown };
  afterEach(() => { delete w.window; });

  it('asks for a restart instead of showing the missing IPC handler', async () => {
    w.window = { electronAPI: { clientTally: {
      companies: async () => ({ success: true, companies: [] }),
      companyProfile: async () => { throw new Error("Error invoking remote method 'clients:tally-company-profile': Error: No handler registered for 'clients:tally-company-profile'"); },
    } } };
    await expect(fetchTallyCompanyProfile('localhost', '9000', 'X')).rejects.toThrow(RESTART_MESSAGE);
  });

  it('passes other errors through unchanged', async () => {
    w.window = { electronAPI: { clientTally: {
      companies: async () => ({ success: true, companies: [] }),
      companyProfile: async () => ({ success: false, error: 'Company "X" is not open in Tally. Open it and try again.' }),
    } } };
    await expect(fetchTallyCompanyProfile('localhost', '9000', 'X')).rejects.toThrow('is not open in Tally');
  });
});

describe('tally-xml GSTIN from a GST registration (Tax Unit)', () => {
  const { parseCompanyProfile, blocks } = tallyXml._internal;
  it('takes the GSTIN, and PAN from it, when the company itself has neither', () => {
    const [b] = blocks('<COMPANY NAME="Demo"><INCOMETAXNUMBER></INCOMETAXNUMBER><GSTREGISTRATIONNUMBER></GSTREGISTRATIONNUMBER></COMPANY>', 'COMPANY');
    const taxUnits = '<TAXUNIT NAME="Demo Registration"><GSTREGISTRATIONDETAILS.LIST><GSTIN>07AAACD1234E1Z9</GSTIN></GSTREGISTRATIONDETAILS.LIST></TAXUNIT>';
    const p = parseCompanyProfile(b.open, b.inner, '', taxUnits);
    expect(p.gstin).toBe('07AAACD1234E1Z9');
    expect(p.pan).toBe('AAACD1234E');
    expect(p.cin).toBe('');
  });
});
