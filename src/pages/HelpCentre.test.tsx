import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import HelpCentre from './HelpCentre';
import { MODULE_TOURS } from '@/lib/moduleTours';

const render = (location: string) => renderToStaticMarkup(<StaticRouter location={location}><HelpCentre /></StaticRouter>);

describe('Help Centre (T-124)', () => {
  it('lists every module tour, grouped like the left menu', () => {
    const html = render('/help');
    for (const tour of MODULE_TOURS) expect(html).toContain(`data-testid="help-tour-${tour.id}"`);
    for (const label of ['Start here', 'Setup', 'Plan', 'Execute', 'Report', 'Support', 'Administration']) {
      expect(html).toContain(label);
    }
  });

  it('opens Getting Started by default and plays its GIF', () => {
    const html = render('/help');
    expect(html).toMatch(/data-testid="help-centre-title">01 Getting Started</);
    expect(html).toMatch(/data-testid="help-tour-getting-started"[^>]*aria-current="true"|aria-current="true"[^>]*data-testid="help-tour-getting-started"/);
    expect(html).toMatch(/src="[^"]*01-getting-started\.gif\?play=1"/);
  });

  it('opens the tour named in ?tour=', () => {
    const html = render('/help?tour=tax-audit');
    expect(html).toMatch(/data-testid="help-centre-title">11 Tax Audit</);
    expect(html).toMatch(/src="[^"]*11-tax-audit\.gif\?play=1"/);
    expect(html).toContain('Next: Review Notes');
    expect(html).toContain('Previous: Audit Report');
  });

  it('ignores an unknown tour id', () => {
    expect(render('/help?tour=nope')).toMatch(/data-testid="help-centre-title">01 Getting Started</);
  });
});
