import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MODULE_TOURS,
  TOUR_GROUPS,
  adjacentTour,
  tourById,
  tourDuration,
  tourFileName,
  tourForPath,
  tourLength,
  tourSeconds,
  toursInGroup,
} from './moduleTours';

const ASSETS = path.resolve(__dirname, '../assets/help-tours');

describe('module tours (T-114, T-120)', () => {
  it('lists 19 tours in left-menu order with unique ids', () => {
    expect(MODULE_TOURS).toHaveLength(19);
    expect(MODULE_TOURS.map((tour) => tour.order)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
    expect(new Set(MODULE_TOURS.map((tour) => tour.id)).size).toBe(19);
  });

  it('has a bundled GIF for every tour', () => {
    for (const tour of MODULE_TOURS) {
      const file = path.join(ASSETS, tourFileName(tour));
      expect(fs.existsSync(file), file).toBe(true);
      const head = fs.readFileSync(file).subarray(0, 6).toString('latin1');
      expect(head).toBe('GIF89a');
    }
  });

  it('names files with a two-digit position', () => {
    expect(tourFileName(tourById('appointment')!)).toBe('05-appointment.gif');
    expect(tourFileName(tourById('admin-settings')!)).toBe('19-admin-settings.gif');
  });

  it('puts every tour in exactly one Help Centre group, in menu order', () => {
    const grouped = TOUR_GROUPS.flatMap((group) => toursInGroup(group.id));
    expect(grouped.map((tour) => tour.id)).toEqual(MODULE_TOURS.map((tour) => tour.id));
    expect(TOUR_GROUPS.every((group) => toursInGroup(group.id).length > 0)).toBe(true);
  });

  it('gives play times at about 3.5 seconds a step', () => {
    const fsr = tourById('fsr')!;
    expect(tourSeconds(fsr)).toBe(Math.round(fsr.steps * 3.53));
    expect(tourLength({ ...fsr, steps: 17 })).toBe('1:00');
    expect(tourLength({ ...fsr, steps: 5 })).toBe('0:18');
    expect(tourDuration({ ...fsr, steps: 28 })).toBe('1 min 39 s');
    expect(tourDuration({ ...fsr, steps: 17 })).toBe('1 min');
    expect(tourDuration({ ...fsr, steps: 5 })).toBe('18 s');
  });

  it('steps to the previous and next tour, wrapping round', () => {
    expect(adjacentTour('dashboard', 1).id).toBe('assignments');
    expect(adjacentTour('dashboard', -1).id).toBe('getting-started');
    expect(adjacentTour('admin-settings', 1).id).toBe('getting-started');
    expect(adjacentTour('getting-started', -1).id).toBe('admin-settings');
  });

  it.each([
    ['/', 'dashboard'],
    ['', 'dashboard'],
    ['/engagements', 'assignments'],
    ['/permanent-file', 'permanent-file'],
    ['/appointment', 'appointment'],
    ['/appointment/engagement-letter', 'appointment'],
    ['/compliance-applicability', 'compliance'],
    ['/materiality', 'materiality-risk'],
    ['/risks', 'materiality-risk'],
    ['/audit-execution', 'audit-execution'],
    ['/procedures/abc/workpaper', 'audit-execution'],
    ['/financial-statement-review', 'fsr'],
    ['/trial-balance', 'fsr'],
    ['/audit-report', 'audit-report'],
    ['/tax-audit', 'tax-audit'],
    ['/review-notes', 'review-notes'],
    ['/evidence', 'evidence-vault'],
    ['/audit-tools', 'vera-tools'],
    ['/gstin/123/gstr1', 'vera-tools'],
    ['/feedback', 'feedback'],
    ['/audit-trail', 'audit-trail'],
    ['/completion', 'completion'],
    ['/admin', 'admin'],
    ['/admin/settings', 'admin-settings'],
    ['/select-engagement', 'getting-started'],
    ['/settings', 'getting-started'],
    ['/help', 'getting-started'],
  ])('opens the right tour for %s', (pathname, id) => {
    expect(tourForPath(pathname).id).toBe(id);
  });

  it('does not let the Dashboard route swallow other screens', () => {
    expect(tourForPath('/engagements/extra').id).toBe('assignments');
    expect(tourForPath('/audit-trailing').id).toBe('getting-started');
  });

  it('falls back to Getting Started for an unknown screen', () => {
    expect(tourForPath('/no-such-screen').id).toBe('getting-started');
    expect(tourById('no-such-tour')).toBeUndefined();
    expect(tourById(null)).toBeUndefined();
  });
});
