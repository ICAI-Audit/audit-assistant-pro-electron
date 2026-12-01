import { describe, expect, it } from 'vitest';
import { findPossibleDuplicateClients, normalizeClientName } from './clientDuplicates';

const existing = [
  { id: '1', name: 'ABC Private Limited', pan: 'ABCDE1234F', cin: 'U12345MH2020PTC123456' },
  { id: '2', name: 'XYZ Traders', pan: null, cin: null },
];

describe('possible duplicate clients', () => {
  it('ignores case, punctuation and Pvt/Private, Ltd/Limited in names', () => {
    expect(normalizeClientName('ABC Pvt. Ltd.')).toBe(normalizeClientName('abc private limited'));
  });

  it('finds a match by name, PAN or CIN / LLPIN', () => {
    expect(findPossibleDuplicateClients({ name: 'abc pvt ltd' }, existing)).toEqual([
      { id: '1', name: 'ABC Private Limited', reasons: ['same name'] },
    ]);
    expect(findPossibleDuplicateClients({ name: 'Other', pan: 'abcde1234f' }, existing)[0].reasons)
      .toEqual(['same PAN ABCDE1234F']);
    expect(findPossibleDuplicateClients({ name: 'Other', cin: 'U12345MH2020PTC123456' }, existing)[0].reasons)
      .toEqual(['same CIN / LLPIN U12345MH2020PTC123456']);
  });

  it('does not match on empty PAN or CIN', () => {
    expect(findPossibleDuplicateClients({ name: 'New Client', pan: '', cin: '' }, existing)).toEqual([]);
  });

  it('skips the client being edited', () => {
    expect(findPossibleDuplicateClients({ id: '2', name: 'XYZ Traders' }, existing)).toEqual([]);
  });
});
