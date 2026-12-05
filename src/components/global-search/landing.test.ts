import { describe, expect, it } from 'vitest';
import { clauseToOpen, opensForSearch, paramFromLocation, remarkTarget, searchFromLocation, topIsVisible } from './landing';

describe('landing parameters', () => {
  it('reads and decodes the search text', () => {
    expect(searchFromLocation('?search=a%20%26%20b')).toBe('a & b');
    expect(searchFromLocation('?program=p1&search=cash')).toBe('cash');
  });
  it('is empty when absent', () => {
    expect(searchFromLocation('')).toBe('');
    expect(searchFromLocation('?program=p1')).toBe('');
  });
  it('reads other parameters', () => {
    expect(paramFromLocation('?clause=3%28a%29', 'clause')).toBe('3(a)');
    expect(paramFromLocation('?clause=x', 'program')).toBe('');
  });
  it('opens a section only for a non-blank search that matches', () => {
    expect(opensForSearch('cash', true)).toBe(true);
    expect(opensForSearch('cash', false)).toBe(false);
    expect(opensForSearch('  ', true)).toBe(false);
  });
  it('opens a clause only when this screen has its key', () => {
    const form26 = new Set(['f26_c14']);
    expect(clauseToOpen('f26_c14', form26)).toBe('f26_c14');
    expect(clauseToOpen('clause_4', form26)).toBeNull();
    expect(clauseToOpen('', form26)).toBeNull();
  });
  it('picks the text that holds the word, remarks by default', () => {
    expect(remarkTarget('cash', '<p>The <b>Cash</b> book</p>', '<p>cash</p>')).toBe('remarks');
    expect(remarkTarget('cash', '<p>nothing</p>', '<p>Cash</p>')).toBe('qualification');
    expect(remarkTarget('cash', '', null)).toBe('remarks');
    expect(remarkTarget('', '<p>x</p>', '<p>cash</p>')).toBe('remarks');
    expect(remarkTarget('b', '<b>a</b>', '<p>b</p>')).toBe('qualification');
  });
  it('tells when a top edge is visible in its area', () => {
    expect(topIsVisible(100, 100, 254)).toBe(true);
    expect(topIsVisible(681, 100, 254)).toBe(false);
    expect(topIsVisible(60, 100, 254)).toBe(false);
    expect(topIsVisible(220, 100, 254)).toBe(false);
  });
});
