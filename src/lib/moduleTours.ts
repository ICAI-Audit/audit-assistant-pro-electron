/**
 * Module tours (T-114): one animated GIF per module, shown from the header's Module tour button or F1.
 *
 * The GIFs live in src/assets/help-tours and are bundled by Vite into dist/assets, so the packaged app
 * carries one copy. They were recorded on a throw-away profile with invented data only
 * (Demo Industries Private Limited, FY 2024-25); see docs/project/MODULE_TOURS.md for how to re-record them.
 */

export interface ModuleTour {
  /** Stable id, also the GIF's file name without the number prefix. */
  id: string;
  /** Name shown in the help window, the same as the left-menu entry. */
  title: string;
  /** Position in the left menu (the audit workflow); also the file-name prefix. */
  order: number;
  /** Number of steps in the GIF. */
  steps: number;
  /** Routes (path prefixes) that open this tour. '/' matches only the Dashboard itself. */
  routes: string[];
}

export const MODULE_TOURS: ModuleTour[] = [
  { id: 'getting-started', title: 'Getting Started', order: 1, steps: 17, routes: ['/select-engagement', '/auth', '/settings'] },
  { id: 'dashboard', title: 'Dashboard', order: 2, steps: 13, routes: ['/'] },
  { id: 'assignments', title: 'Assignments', order: 3, steps: 16, routes: ['/engagements'] },
  { id: 'permanent-file', title: 'Permanent File', order: 4, steps: 16, routes: ['/permanent-file'] },
  { id: 'appointment', title: 'Appointment & Engagement', order: 5, steps: 19, routes: ['/appointment'] },
  { id: 'compliance', title: 'Compliance Applicability', order: 6, steps: 13, routes: ['/compliance-applicability'] },
  { id: 'materiality-risk', title: 'Materiality & Risk Assessment', order: 7, steps: 23, routes: ['/materiality', '/risks'] },
  { id: 'audit-execution', title: 'Audit Execution', order: 8, steps: 13, routes: ['/audit-execution', '/programs-new', '/procedures'] },
  { id: 'fsr', title: 'Financial Statement Review', order: 9, steps: 28, routes: ['/financial-statement-review', '/financial-review', '/trial-balance'] },
  { id: 'audit-report', title: 'Audit Report', order: 10, steps: 18, routes: ['/audit-report'] },
  { id: 'tax-audit', title: 'Tax Audit', order: 11, steps: 12, routes: ['/tax-audit'] },
  { id: 'review-notes', title: 'Review Notes', order: 12, steps: 7, routes: ['/review-notes'] },
  { id: 'evidence-vault', title: 'Evidence Vault', order: 13, steps: 9, routes: ['/evidence'] },
  { id: 'vera-tools', title: 'VERA Tools', order: 14, steps: 15, routes: ['/audit-tools', '/caat-tools', '/gstr1-integration', '/gstzen-login', '/gstin'] },
  { id: 'feedback', title: 'Feedback', order: 15, steps: 5, routes: ['/feedback'] },
  { id: 'audit-trail', title: 'Audit Trail', order: 16, steps: 6, routes: ['/audit-trail'] },
  { id: 'completion', title: 'Completion', order: 17, steps: 8, routes: ['/completion', '/misstatements'] },
  { id: 'admin', title: 'Admin', order: 18, steps: 6, routes: ['/admin'] },
  { id: 'admin-settings', title: 'Admin Settings', order: 19, steps: 11, routes: ['/admin/settings'] },
];

/** GIF file name, e.g. "05-appointment.gif". */
export function tourFileName(tour: ModuleTour): string {
  return `${String(tour.order).padStart(2, '0')}-${tour.id}.gif`;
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

export function tourById(id: string): ModuleTour | undefined {
  return MODULE_TOURS.find((tour) => tour.id === id);
}

/** Roughly how long a tour plays once: 7.05 s per step, as recorded. */
export function tourMinutes(tour: ModuleTour): number {
  return Math.max(1, Math.round((tour.steps * 7.05) / 60));
}
