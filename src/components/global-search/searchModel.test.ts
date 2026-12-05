import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCREENS, hitDetail, hitRoute, matchScreens, needsSwitch } from './searchModel';
import type { SearchHit, SearchSource } from './types';

const file = (source: SearchSource, over: Partial<SearchHit> = {}): SearchHit => ({
  kind: 'file',
  id: 'f1',
  name: 'Bank statement.pdf',
  source,
  clientId: 'c1',
  clientName: 'ABC Ltd',
  engagementId: 'e1',
  engagementName: 'Audit 2025-26',
  financialYear: '2025-26',
  snippet: '',
  programId: null,
  clauseKey: null,
  ...over,
});

const assignment: SearchHit = {
  kind: 'assignment',
  id: 'e2',
  name: 'Statutory audit',
  source: null,
  clientId: 'c2',
  clientName: 'Bankim Traders',
  engagementId: 'e2',
  engagementName: 'Statutory audit',
  financialYear: '2025-26',
  snippet: '',
  programId: null,
  clauseKey: null,
};

describe('SCREENS', () => {
  it('has unique hrefs and the sidebar names', () => {
    const hrefs = SCREENS.map((s) => s.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const names = SCREENS.map((s) => s.name);
    for (const n of ['Evidence Vault', 'VERA Tools', 'Audit Trail', 'Settings', 'Help Centre']) expect(names).toContain(n);
  });

  it('includes every sidebar item of AppSidebar.tsx (drift guard)', () => {
    const src = readFileSync(new URL('../layout/AppSidebar.tsx', import.meta.url), 'utf8');
    const start = src.indexOf('const navItems');
    const end = src.indexOf('const GROUPS');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = src.slice(start, end);
    const pairs = [...block.matchAll(/name:\s*'([^']+)',\s*href:\s*'([^']+)'/g)].map((m) => [m[1], m[2]]);
    expect(pairs.length).toBeGreaterThanOrEqual(16);
    for (const [name, href] of pairs) {
      expect(SCREENS.some((s) => s.name === name && s.href === href), `${name} ${href}`).toBe(true);
    }

    // And the other way round: every sidebar-group entry of SCREENS is a real sidebar item, in the group AppSidebar.tsx gives it.
    const groupsBlock = src.slice(end, src.indexOf('];', end));
    const groups = [...groupsBlock.matchAll(/label:\s*'([^']+)'[^\n]*?items:\s*\[([^\]]*)\]/g)].map((m) => ({
      label: m[1],
      items: [...m[2].matchAll(/'([^']+)'/g)].map((i) => i[1]),
    }));
    expect(groups.length).toBe(6);
    const labels = new Set(groups.map((g) => g.label));
    const sidebarScreens = SCREENS.filter((s) => labels.has(s.group) && !s.href.includes('?tab='));
    expect(sidebarScreens.length).toBeGreaterThanOrEqual(16);
    for (const s of sidebarScreens) {
      expect(pairs.some(([n, h]) => n === s.name && h === s.href), `${s.name} ${s.href} is not a sidebar item`).toBe(true);
      expect(groups.find((g) => g.label === s.group)?.items, `${s.name} is not in ${s.group}`).toContain(s.name);
    }
  });

  it('gives the sidebar group labels', () => {
    const g = (n: string) => SCREENS.find((s) => s.name === n)?.group;
    expect(g('Evidence Vault')).toBe('Support');
    expect(g('Audit Trail')).toBe('Administration');
    expect(g('Dashboard')).toBe('Setup');
  });
});

describe('matchScreens', () => {
  it('puts names starting with the text first', () => {
    const r = matchScreens('pdf');
    expect(r[0].name).toBe('PDF Tools');
    expect(r[0].href).toBe('/audit-tools?tab=pdf');
  });
  it('needs 2 characters', () => {
    expect(matchScreens('p')).toEqual([]);
    expect(matchScreens('  p ')).toEqual([]);
  });
  it('matches words in any order, ignoring case', () => {
    expect(matchScreens('tools vera').map((s) => s.name)).toContain('VERA Tools');
    expect(matchScreens('EVIDENCE').map((s) => s.name)).toContain('Evidence Vault');
  });
  it('puts a prefix match before an earlier name that only contains the text', () => {
    const names = SCREENS.map((s) => s.name);
    expect(names.indexOf('Tax Audit')).toBeLessThan(names.indexOf('Audit Trail')); // list order alone would put Tax Audit first
    const r = matchScreens('audit').map((s) => s.name);
    expect(r).toContain('Tax Audit');
    expect(r.indexOf('Audit Trail')).toBeLessThan(r.indexOf('Tax Audit'));
    expect(r.slice(0, 3).every((n) => n.toLowerCase().startsWith('audit'))).toBe(true);
  });
  it('returns exactly 8 when more than 8 screens match', () => {
    expect(SCREENS.filter((s) => s.name.toLowerCase().includes('en')).length).toBeGreaterThan(8);
    expect(matchScreens('en')).toHaveLength(8);
  });
  it('returns at most 8', () => {
    expect(matchScreens('a').length).toBe(0);
    expect(matchScreens('au').length).toBeLessThanOrEqual(8);
    expect(matchScreens('ta').length).toBeLessThanOrEqual(8);
  });
  it('finds nothing for unknown text', () => {
    expect(matchScreens('zzzqq')).toEqual([]);
  });
});

describe('hitRoute', () => {
  it('routes each source', () => {
    expect(hitRoute(file('evidence', { name: 'A & B.pdf' }), 'ignored')).toBe('/evidence?search=A%20%26%20B.pdf');
    expect(hitRoute(file('programme'), 'x')).toBe('/audit-execution');
    expect(hitRoute(file('caat'), 'x')).toBe('/audit-tools?tab=caat');
    expect(hitRoute(file('permanent-file'), 'x')).toBe('/permanent-file');
    expect(hitRoute(file('trial-balance'), 'x')).toBe('/financial-statement-review');
    expect(hitRoute(assignment, 'x')).toBe('/');
  });
});

const note = (source: SearchSource, over: Partial<SearchHit> = {}): SearchHit => file(source, { kind: 'note', name: 'Heading', snippet: '…text…', ...over });

describe('hitRoute for notes and working papers', () => {
  it('opens each screen on the typed text', () => {
    expect(hitRoute(note('review-note'), 'a&b')).toBe('/review-notes?search=a%26b');
    expect(hitRoute(note('risk'), 'a&b')).toBe('/risks?search=a%26b');
    expect(hitRoute(note('working-paper', { programId: 'p 1' }), 'a&b')).toBe('/audit-execution?program=p%201&search=a%26b');
    expect(hitRoute(note('tax-remark', { clauseKey: 'f26_c14' }), 'a&b')).toBe('/tax-audit?clause=f26_c14&search=a%26b');
  });
  it('leaves out what the hit does not carry', () => {
    expect(hitRoute(note('working-paper'), 'cash')).toBe('/audit-execution?search=cash');
    expect(hitRoute(note('tax-remark'), 'cash')).toBe('/tax-audit');
  });
});

describe('hitRoute multi-word text', () => {
  it('sends the longest word to the screen filters, the first on a tie', () => {
    expect(hitRoute(note('review-note'), 'bank  reconciliation old')).toBe('/review-notes?search=reconciliation');
    expect(hitRoute(note('risk'), 'cash fund')).toBe('/risks?search=cash');
    expect(hitRoute(note('working-paper', { programId: 'p1' }), 'a & b&c')).toBe('/audit-execution?program=p1&search=b%26c');
    expect(hitRoute(file('evidence', { name: 'My File.pdf' }), 'my file')).toBe('/evidence?search=My%20File.pdf');
  });

  it('gives Audit Execution the whole phrase when the result holds it as typed', () => {
    const paper = note('working-paper', { programId: 'p1', snippet: '…the bank reconciliation was…' });
    expect(hitRoute(paper, 'Bank reconciliation')).toBe('/audit-execution?program=p1&search=Bank%20reconciliation');
    // Words found apart: one word, which the result is sure to hold.
    expect(hitRoute(paper, 'reconciliation bank')).toBe('/audit-execution?program=p1&search=reconciliation');
  });
});

describe('hitDetail and needsSwitch for notes', () => {
  it('names the place, and the switch when it is another assignment', () => {
    expect(hitDetail(note('review-note'), 'e1', 'c1')).toBe('ABC Ltd · Audit 2025-26 · Review Notes');
    expect(hitDetail(note('risk'), 'e1', 'c1')).toBe('ABC Ltd · Audit 2025-26 · Risk Register');
    expect(hitDetail(note('working-paper'), 'e1', 'c1')).toBe('ABC Ltd · Audit 2025-26 · Audit Execution');
    expect(hitDetail(note('tax-remark'), 'e7', 'c1')).toBe('ABC Ltd · Audit 2025-26 · Tax Audit · opens this assignment');
  });
  it('compares the assignment, never the client', () => {
    expect(needsSwitch(note('risk'), 'e1', 'c9')).toBe(false);
    expect(needsSwitch(note('risk'), 'e2', 'c1')).toBe(true);
    expect(needsSwitch(note('risk'), null, null)).toBe(true);
  });
});

describe('needsSwitch', () => {
  it('compares the assignment for files and assignments, the client for Permanent File', () => {
    expect(needsSwitch(file('evidence'), 'e1', 'c1')).toBe(false);
    expect(needsSwitch(file('evidence'), 'e9', 'c1')).toBe(true);
    expect(needsSwitch(file('evidence'), null, null)).toBe(true);
    expect(needsSwitch(file('permanent-file'), 'e9', 'c1')).toBe(false);
    expect(needsSwitch(file('permanent-file'), 'e1', 'c9')).toBe(true);
    expect(needsSwitch(assignment, 'e2', 'c2')).toBe(false);
    expect(needsSwitch(assignment, 'e1', 'c2')).toBe(true);
  });
});

describe('hitDetail', () => {
  it('shows file in the current assignment without suffix', () => {
    expect(hitDetail(file('evidence'), 'e1', 'c1')).toBe('ABC Ltd · Audit 2025-26 · Evidence Vault');
    expect(hitDetail(file('programme'), 'e1', 'c1')).toBe('ABC Ltd · Audit 2025-26 · Audit Execution');
    expect(hitDetail(file('caat'), 'e1', 'c1')).toBe('ABC Ltd · Audit 2025-26 · CAAT Tools');
    expect(hitDetail(file('trial-balance'), 'e1', 'c1')).toBe('ABC Ltd · Audit 2025-26 · Financial Statement Review');
  });
  it('adds the suffix for another assignment', () => {
    expect(hitDetail(file('evidence'), 'e7', 'c1')).toBe('ABC Ltd · Audit 2025-26 · Evidence Vault · opens this assignment');
  });
  it('handles Permanent File by client', () => {
    expect(hitDetail(file('permanent-file'), 'e9', 'c1')).toBe('ABC Ltd · Permanent File');
    expect(hitDetail(file('permanent-file'), 'e1', 'c9')).toBe('ABC Ltd · Permanent File · opens this assignment');
  });
  it('shows an assignment as client and year', () => {
    expect(hitDetail(assignment, 'e1', 'c1')).toBe('Bankim Traders · 2025-26');
  });
});
