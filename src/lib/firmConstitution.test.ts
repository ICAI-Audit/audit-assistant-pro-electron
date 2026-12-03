import { describe, expect, it } from 'vitest';
import { firmVoice, normalizeFirmConstitution } from './firmConstitution';

describe('firmVoice', () => {
  it('uses the singular for a proprietorship', () => {
    expect(firmVoice('Proprietorship')).toMatchObject({ i_we: 'I', me_us: 'me', am_are: 'am', designation: 'Proprietor' });
  });
  it('uses the plural for a partnership and an LLP', () => {
    expect(firmVoice('Partnership')).toMatchObject({ i_we: 'We', me_us: 'us', am_are: 'are', designation: 'Partner' });
    expect(firmVoice('llp').designation).toBe('Partner');
  });
  it('keeps both forms while the constitution is not set', () => {
    expect(firmVoice('')).toMatchObject({ sole: null, i_we: 'I/We', designation: 'Partner / Proprietor' });
  });
  it('normalises stored values', () => {
    expect(normalizeFirmConstitution('LLP')).toBe('LLP');
    expect(normalizeFirmConstitution('company')).toBe('');
  });
});
