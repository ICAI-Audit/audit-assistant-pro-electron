// A box that stands for several rows has three states. "Some, not all" must not look like "all":
// it shows a dash, not a tick (reviewer report, December 2026: a group ticked in part showed a full tick).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Checkbox } from './checkbox';

const markup = (checked: boolean | 'indeterminate') => renderToStaticMarkup(<Checkbox checked={checked} onCheckedChange={() => {}} />);
/** The class of the icon drawn by lucide under the given name, or '' when it is not in the markup. */
const iconClass = (html: string, name: string) => html.match(new RegExp(`<svg[^>]*class="([^"]*lucide-${name}[^"]*)"`))?.[1] ?? '';

describe('Checkbox', () => {
  it('ticked: the tick is shown and no dash', () => {
    const html = markup(true);
    expect(html).toContain('data-state="checked"');
    expect(iconClass(html, 'check')).not.toBe('');
    // the dash is in the markup but shown only in the "some" state
    expect(iconClass(html, 'minus')).toContain('hidden');
    expect(iconClass(html, 'minus')).toContain('group-data-[state=indeterminate]:block');
  });

  it('some, not all: the dash is shown in place of the tick, on the filled box', () => {
    const html = markup('indeterminate');
    expect(html).toContain('data-state="indeterminate"');
    expect(iconClass(html, 'minus')).toContain('group-data-[state=indeterminate]:block');
    expect(iconClass(html, 'check')).toContain('group-data-[state=indeterminate]:hidden');
    // filled like a ticked box, so the dash can be seen
    expect(html).toContain('data-[state=indeterminate]:bg-primary');
    expect(html).toContain('data-[state=indeterminate]:text-primary-foreground');
  });

  it('not ticked: neither mark is drawn', () => {
    const html = markup(false);
    expect(html).toContain('data-state="unchecked"');
    expect(html).not.toContain('<svg');
  });
});
