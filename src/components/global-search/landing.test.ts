import { describe, expect, it } from 'vitest';
import { canGoHigherNow, clauseToOpen, mustBringToTop, opensForSearch, paramFromLocation, remarkTarget, scrolledToEnd, searchFromLocation, topIsVisible } from './landing';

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

describe('mustBringToTop (T-143 closing wave D-2: "Used in" lands with the place at the top)', () => {
  it('scrolls a place already in view near the bottom edge, because it has not been put at the top yet', () => {
    expect(mustBringToTop(606, null)).toBe(true);
  });

  it('stays put once placed, and scrolls again only when the layout has moved the place', () => {
    expect(mustBringToTop(161, 161)).toBe(false);
    expect(mustBringToTop(162, 161)).toBe(false);
    expect(mustBringToTop(590, 161)).toBe(true);
  });

  it('D-C2: a line item near the end, placed while the page could not scroll further, is placed again once it can', () => {
    // 23 of 24: put at y=592 because the page was at its end; the rows below then grow, so it does not move.
    expect(mustBringToTop(592, 592)).toBe(false);
    const placedAtEnd = scrolledToEnd({ scrollTop: 1400, clientHeight: 760, scrollHeight: 2160 });
    expect(placedAtEnd).toBe(true);
    const nowAtEnd = scrolledToEnd({ scrollTop: 1400, clientHeight: 760, scrollHeight: 3100 });
    expect(nowAtEnd).toBe(false);
    expect(canGoHigherNow(placedAtEnd, nowAtEnd)).toBe(true);
    // Still at the end: nothing more to do (it stays shown and marked).
    expect(canGoHigherNow(placedAtEnd, true)).toBe(false);
    // Placed at the top normally: never moved again for this reason.
    expect(canGoHigherNow(false, false)).toBe(false);
  });
});
