// The dropdown's filtering, and its markup before it is opened. Opening, keyboard use, clearing and unknown saved
// values are driven in the real application by scripts/test-client-fields-ui.cjs.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StateSelect, UNKNOWN_STATE_HINT, filterStates } from './StateSelect';

const names = (query: string) => filterStates(query).map((o) => o.value);
const html = (value: string, clearable = false) => renderToStaticMarkup(createElement(StateSelect, { value, onChange: () => {}, clearable, 'aria-label': 'State' }));

describe('filterStates', () => {
  it('lists all 36, States first, when nothing is typed', () => {
    expect(names('')).toHaveLength(36);
    expect(filterStates('')[28].group).toBe('Union Territories');
  });
  it('filters by any part, names starting with the text first within each group', () => {
    expect(names('tam')).toEqual(['Tamil Nadu']);
    expect(names('pra').slice(0, 1)).toEqual(['Andhra Pradesh']);
    expect(names('nad')).toContain('Tamil Nadu');
  });
  it('finds a State by an old spelling, code or "&"', () => {
    expect(names('Orissa')).toEqual(['Odisha']);
    expect(names('TN')[0]).toBe('Tamil Nadu');
    expect(names('jammu & k')).toEqual(['Jammu and Kashmir']);
  });
});

describe('StateSelect markup', () => {
  it('is a closed combobox with the placeholder', () => {
    const out = html('');
    expect(out).toContain('role="combobox"');
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain('placeholder="Select state"');
    expect(out).not.toContain(UNKNOWN_STATE_HINT);
  });
  it('shows the stored text unchanged, with the hint only when it is not recognised', () => {
    expect(html('Orissa')).toContain('value="Orissa"');
    expect(html('Orissa')).not.toContain(UNKNOWN_STATE_HINT);
    expect(html('Bombay')).toContain('value="Bombay"');
    expect(html('Bombay')).toContain(UNKNOWN_STATE_HINT);
  });
  it('offers clear only on an optional field with a value', () => {
    expect(html('Goa', true)).toContain('aria-label="Clear state"');
    expect(html('Goa')).not.toContain('Clear state');
    expect(html('', true)).not.toContain('Clear state');
  });
});
