/**
 * Module tours (T-114, T-120): one animated GIF per module, shown from the header's Help button (or F1) and on the
 * Help Centre page (/help).
 *
 * The GIFs live in src/assets/help-tours and are bundled by Vite into dist/assets, so the packaged app
 * carries one copy. They were recorded on a throw-away profile with invented data only
 * (Demo Industries Private Limited, FY 2024-25); see docs/project/MODULE_TOURS.md for how to re-record them.
 */

/** The left menu's colour-coded stages (src/components/layout/AppSidebar.tsx GROUPS), plus Start here for Getting Started. */
export type TourGroupId = 'start' | 'setup' | 'plan' | 'execute' | 'report' | 'support' | 'admin';

export interface TourGroup {
  id: TourGroupId;
  label: string;
  /** Same colour as the stage in the left menu. */
  color: string;
}

export const TOUR_GROUPS: TourGroup[] = [
  { id: 'start', label: 'Start here', color: '#22D3EE' },
  { id: 'setup', label: 'Setup', color: '#60A5FA' },
  { id: 'plan', label: 'Plan', color: '#A78BFA' },
  { id: 'execute', label: 'Execute', color: '#FBBF24' },
  { id: 'report', label: 'Report', color: '#34D399' },
  { id: 'support', label: 'Support', color: '#94A3B8' },
  { id: 'admin', label: 'Administration', color: '#F472B6' },
];

export interface ModuleTour {
  /** Stable id, also the GIF's file name without the number prefix. */
  id: string;
  /** Name shown in the help window, the same as the left-menu entry. */
  title: string;
  /** Position in the left menu (the audit workflow); also the file-name prefix. */
  order: number;
  /** Number of steps in the GIF. */
  steps: number;
  /** Stage of the left menu the module sits in. */
  group: TourGroupId;
  /** Routes (path prefixes) that open this tour. '/' matches only the Dashboard itself. */
  routes: string[];
}

export const MODULE_TOURS: ModuleTour[] = [
  { id: 'getting-started', title: 'Getting Started', order: 1, steps: 17, group: 'start', routes: ['/select-engagement', '/auth', '/settings', '/help'] },
  { id: 'dashboard', title: 'Dashboard', order: 2, steps: 13, group: 'setup', routes: ['/'] },
  { id: 'assignments', title: 'Assignments', order: 3, steps: 16, group: 'setup', routes: ['/engagements'] },
  { id: 'permanent-file', title: 'Permanent File', order: 4, steps: 16, group: 'setup', routes: ['/permanent-file'] },
  { id: 'appointment', title: 'Appointment & Engagement', order: 5, steps: 19, group: 'setup', routes: ['/appointment'] },
  { id: 'compliance', title: 'Compliance Applicability', order: 6, steps: 13, group: 'plan', routes: ['/compliance-applicability'] },
  { id: 'materiality-risk', title: 'Materiality & Risk Assessment', order: 7, steps: 23, group: 'plan', routes: ['/materiality', '/risks'] },
  { id: 'audit-execution', title: 'Audit Execution', order: 8, steps: 13, group: 'execute', routes: ['/audit-execution', '/programs-new', '/procedures'] },
  { id: 'fsr', title: 'Financial Statement Review', order: 9, steps: 28, group: 'execute', routes: ['/financial-statement-review', '/financial-review', '/trial-balance'] },
  { id: 'audit-report', title: 'Audit Report', order: 10, steps: 18, group: 'report', routes: ['/audit-report'] },
  { id: 'tax-audit', title: 'Tax Audit', order: 11, steps: 12, group: 'report', routes: ['/tax-audit'] },
  { id: 'review-notes', title: 'Review Notes', order: 12, steps: 7, group: 'support', routes: ['/review-notes'] },
  { id: 'evidence-vault', title: 'Evidence Vault', order: 13, steps: 9, group: 'support', routes: ['/evidence'] },
  { id: 'vera-tools', title: 'VERA Tools', order: 14, steps: 15, group: 'support', routes: ['/audit-tools', '/caat-tools', '/gstr1-integration', '/gstzen-login', '/gstin'] },
  { id: 'feedback', title: 'Feedback', order: 15, steps: 5, group: 'support', routes: ['/feedback'] },
  { id: 'audit-trail', title: 'Audit Trail', order: 16, steps: 6, group: 'admin', routes: ['/audit-trail'] },
  { id: 'completion', title: 'Completion', order: 17, steps: 8, group: 'admin', routes: ['/completion', '/misstatements'] },
  { id: 'admin', title: 'Admin', order: 18, steps: 6, group: 'admin', routes: ['/admin'] },
  { id: 'admin-settings', title: 'Admin Settings', order: 19, steps: 11, group: 'admin', routes: ['/admin/settings'] },
];

/** Seconds one step stays on screen, as recorded: 180 + 50 + 50 + 3,250 ms (the arrow grows, then the step holds). */
export const STEP_SECONDS = 3.53;

/** GIF file name, e.g. "05-appointment.gif". */
export function tourFileName(tour: ModuleTour): string {
  return `${String(tour.order).padStart(2, '0')}-${tour.id}.gif`;
}

/** Two-digit position, e.g. "05". */
export function tourNumber(tour: ModuleTour): string {
  return String(tour.order).padStart(2, '0');
}

function matches(pathname: string, route: string): boolean {
  if (route === '/') return pathname === '/' || pathname === '';
  return pathname === route || pathname.startsWith(`${route}/`);
}

/** The tour for the screen at `pathname` (the hash route); the longest matching route wins. */
export function tourForPath(pathname: string): ModuleTour {
  const path = (pathname || '/').split('?')[0].split('#')[0];
  let best: { tour: ModuleTour; length: number } | null = null;
  for (const tour of MODULE_TOURS) {
    for (const route of tour.routes) {
      if (matches(path, route) && (!best || route.length > best.length)) {
        best = { tour, length: route.length };
      }
    }
  }
  return best ? best.tour : MODULE_TOURS[0];
}

export function tourById(id: string | null | undefined): ModuleTour | undefined {
  return id ? MODULE_TOURS.find((tour) => tour.id === id) : undefined;
}

/** The tours of one stage, in menu order. */
export function toursInGroup(group: TourGroupId): ModuleTour[] {
  return MODULE_TOURS.filter((tour) => tour.group === group);
}

/** How long a tour plays once, in whole seconds. */
export function tourSeconds(tour: ModuleTour): number {
  return Math.round(tour.steps * STEP_SECONDS);
}

/** Play time as m:ss, e.g. "1:39". */
export function tourLength(tour: ModuleTour): string {
  const seconds = tourSeconds(tour);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Play time in words, e.g. "1 min 39 s", "1 min" or "46 s". */
export function tourDuration(tour: ModuleTour): string {
  const seconds = tourSeconds(tour);
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${rest} s`;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

/** The tour before or after `id` in menu order, wrapping round. */
export function adjacentTour(id: string, step: 1 | -1): ModuleTour {
  const index = MODULE_TOURS.findIndex((tour) => tour.id === id);
  const next = (Math.max(index, 0) + step + MODULE_TOURS.length) % MODULE_TOURS.length;
  return MODULE_TOURS[next];
}
