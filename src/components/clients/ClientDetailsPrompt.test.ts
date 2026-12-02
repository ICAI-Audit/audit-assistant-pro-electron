// Which clients are asked, and what the "Complete client details" form shows. Opening, "Remind me later" and Save
// are driven in the real application by scripts/test-client-fields-ui.cjs.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', { electronAPI: {} });
const { ClientDetailsForm, needsClientDetails } = await import('./ClientDetailsPrompt');

const client = (constitution: string, pan: string | null = null, cin: string | null = null) => ({ id: '1', name: 'Invented Client', constitution, pan, cin });
const html = (c: ReturnType<typeof client>, blocking = false) => renderToStaticMarkup(createElement(ClientDetailsForm, {
  client: c, blocking, onSaved: () => {}, onLater: () => {}, save: async () => {},
}));

describe('needsClientDetails', () => {
  it('asks only for a client without a valid PAN', () => {
    expect(needsClientDetails(client('company'))).toBe(true);
    expect(needsClientDetails(client('trust', 'bad'))).toBe(true);
    expect(needsClientDetails(client('company', 'abcce1234f'))).toBe(false);
  });
});

describe('ClientDetailsForm', () => {
  it('offers the CIN or LLPIN only where it is missing', () => {
    expect(html(client('company'))).toContain('data-testid="client-cin"');
    expect(html(client('llp'))).toContain('data-testid="client-llpin"');
    expect(html(client('llp', null, 'AAA-1234'))).not.toContain('data-testid="client-llpin"');
    expect(html(client('trust'))).not.toMatch(/client-(cin|llpin)/);
  });
  it('has "Remind me later" unless the PAN must be entered first', () => {
    expect(html(client('company'))).toContain('Remind me later');
    expect(html(client('company'), true)).not.toContain('Remind me later');
  });
});
