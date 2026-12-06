import type { SearchHit, SearchSource } from './types';

export type ScreenEntry = { name: string; group: string; href: string };

const MAX_SCREENS = 8;
const MIN_LETTERS = 2;

// Copied as data from AppSidebar.tsx (navItems, secondaryNavItems, GROUPS); searchModel.test.ts guards against drift.
const sidebar = (group: string, items: [string, string][]): ScreenEntry[] =>
  items.map(([name, href]) => ({ name, group, href }));

const tabs = (group: string, base: string, items: [string, string][]): ScreenEntry[] =>
  items.map(([id, name]) => ({ name, group, href: `${base}?tab=${id}` }));

export const SCREENS: readonly ScreenEntry[] = [
  ...sidebar('Setup', [
    ['Dashboard', '/'],
    ['Assignments', '/engagements'],
    ['Permanent File', '/permanent-file'],
    ['Appointment & Engagement', '/appointment'],
  ]),
  ...sidebar('Plan', [
    ['Compliance Applicability', '/compliance-applicability'],
    ['Materiality & Risk Assessment', '/materiality'],
  ]),
  ...sidebar('Execute', [
    ['Audit Execution', '/audit-execution'],
    ['Financial Statement Review', '/financial-statement-review'],
  ]),
  ...sidebar('Report', [
    ['Audit Report', '/audit-report'],
    ['Tax Audit', '/tax-audit'],
  ]),
  ...sidebar('Support', [
    ['Review Notes', '/review-notes'],
    ['Evidence Vault', '/evidence'],
    ['VERA Tools', '/audit-tools'],
    ['Feedback', '/feedback'],
  ]),
  ...sidebar('Administration', [
    ['Audit Trail', '/audit-trail'],
    ['Completion', '/completion'],
  ]),
  ...sidebar('Application', [['Help Centre', '/help']]),
  ...sidebar('Application', [['Settings', '/settings']]),
  ...tabs('VERA Tools', '/audit-tools', [
    ['ledger', 'Ledger Analysis'],
    ['related-parties', 'Related Parties'],
    ['caat', 'CAAT Tools'],
    ['gst', 'GST Related'],
    ['mca', 'MCA Data'],
    ['incometax', 'Income Tax'],
    ['pdf', 'PDF Tools'],
    ['analytics', 'Analytics'],
  ]),
  ...tabs('Appointment & Engagement', '/appointment', [
    ['eligibility', 'Eligibility Cert'],
    ['decision', 'Acceptance / Continuation Checklist'],
    ['appointment', 'Appointment'],
    ['engagement-letter', 'Engagement Letter'],
    ['declaration', 'Independence & Confidentiality'],
  ]),
];

const words = (text: string) => text.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** Same word rule as the main process: every word typed is found in the name, in any order, ignoring case. */
export function matchScreens(text: string): ScreenEntry[] {
  const typed = text.trim().toLowerCase();
  if (typed.length < MIN_LETTERS) return [];
  const needed = words(text);
  const found = SCREENS.filter((s) => {
    const name = s.name.toLowerCase();
    return needed.every((w) => name.includes(w));
  });
  const starts = found.filter((s) => s.name.toLowerCase().startsWith(typed));
  const rest = found.filter((s) => !s.name.toLowerCase().startsWith(typed));
  return [...starts, ...rest].slice(0, MAX_SCREENS);
}

/** The one typed word a screen's own filter is given: the longest (first on a tie). Every typed word is in the row, so this one is. */
export const longestWord = (typed: string): string =>
  typed.split(/\s+/).filter(Boolean).reduce((best, w) => (w.length > best.length ? w : best), '');

/** Where a chosen result opens. `typed` is the text typed in the search window, trimmed by the caller. */
export function hitRoute(hit: SearchHit, typed: string): string {
  if (hit.kind === 'assignment') return '/';
  const enc = encodeURIComponent;
  const word = enc(longestWord(typed));
  switch (hit.source) {
    case 'review-note':
      return `/review-notes?search=${word}`;
    case 'risk':
      return `/risks?search=${word}`;
    case 'working-paper': {
      // Audit Execution fix round 1: the whole phrase when the result holds it as typed (its name or text excerpt),
      // so the screen's search box shows what was searched; otherwise one word, which the result is sure to hold.
      const phrase = typed.trim();
      const holds = phrase !== '' && `${hit.name}\n${hit.snippet ?? ''}`.toLowerCase().includes(phrase.toLowerCase());
      return `/audit-execution?${hit.programId ? `program=${enc(hit.programId)}&` : ''}search=${holds ? enc(phrase) : word}`;
    }
    case 'tax-remark':
      return hit.clauseKey ? `/tax-audit?clause=${enc(hit.clauseKey)}${word ? `&search=${word}` : ''}` : '/tax-audit';
    case 'evidence':
      return `/evidence?search=${encodeURIComponent(hit.name)}`;
    case 'programme':
      return '/audit-execution';
    case 'caat':
      return '/audit-tools?tab=caat';
    case 'permanent-file':
      return '/permanent-file';
    case 'trial-balance':
      return '/financial-statement-review';
    default:
      return '/';
  }
}

const PLACES: Record<SearchSource, string> = {
  evidence: 'Evidence Vault',
  programme: 'Audit Execution',
  caat: 'CAAT Tools',
  'permanent-file': 'Permanent File',
  'trial-balance': 'Financial Statement Review',
  'review-note': 'Review Notes',
  risk: 'Risk Register',
  'working-paper': 'Audit Execution',
  'tax-remark': 'Tax Audit',
};

export function needsSwitch(hit: SearchHit, currentEngagementId: string | null, currentClientId: string | null): boolean {
  if (hit.kind === 'file' && hit.source === 'permanent-file') return hit.clientId !== currentClientId;
  return hit.engagementId !== currentEngagementId;
}

export function hitDetail(hit: SearchHit, currentEngagementId: string | null, currentClientId: string | null): string {
  if (hit.kind === 'assignment') {
    return [hit.clientName, hit.financialYear].filter(Boolean).join(' · ');
  }
  const place = hit.source ? PLACES[hit.source] : '';
  const parts =
    hit.source === 'permanent-file'
      ? [hit.clientName, place]
      : [hit.clientName, hit.engagementName, place];
  const base = parts.filter(Boolean).join(' · ');
  return needsSwitch(hit, currentEngagementId, currentClientId) ? `${base} · opens this assignment` : base;
}
