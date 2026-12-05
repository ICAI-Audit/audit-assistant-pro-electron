// Role rules of the Settings area, on made-up data. The main process rules are tested in scripts/test-t003-authorization.cjs.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { resolveSection, visibleSections } from './settingsSections';
import { FirmProfileSection } from './FirmProfileSection';

const auth = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ role: auth.role, user: { id: 'u1' } }) }));
vi.mock('@/hooks/useFirmSettings', () => {
  const firmSettings = {
    id: 'f1', firm_name: 'Synthetic & Co', firm_registration_no: null, icai_unique_sl_no: '123456W',
    constitution: 'LLP', no_of_partners: 2, address: 'Synthetic Road', place: 'Pune',
  };
  return { useFirmSettings: () => ({ firmSettings, loading: false, saveFirmSettings: vi.fn() }) };
});

const ids = (role: string | null) => visibleSections(role).map((s) => s.id);
const EVERYONE = ['my-account', 'firm-profile'];

describe('Settings menu by role', () => {
  it('gives an Admin every section', () => {
    expect(ids('admin')).toEqual(['my-account', 'firm-profile', 'partners', 'team', 'designations', 'clients',
      'financial-years', 'letter-templates', 'caro-wording', 'data-security', 'activity-log']);
  });
  it.each(['partner', 'manager'])('gives a %s client setup but no firm setup', (role) => {
    expect(ids(role)).toEqual([...EVERYONE, 'clients']);
  });
  it.each(['senior', 'staff', 'viewer', null])('gives %s only their account and the firm profile', (role) => {
    expect(ids(role)).toEqual(EVERYONE);
  });
  it('falls back to My account for a section the role may not see', () => {
    expect(resolveSection('team', 'manager')).toBe('my-account');
    expect(resolveSection('nonsense', 'admin')).toBe('my-account');
    expect(resolveSection('clients', 'manager')).toBe('clients');
  });
});

describe('Firm profile', () => {
  // Drawn without a browser, so effects (which fill the boxes) do not run: this checks who may edit.
  const draw = (role: string) => { auth.role = role; return renderToStaticMarkup(<FirmProfileSection />); };
  it('is editable by an Admin', () => {
    const html = draw('admin');
    expect(html).toContain('Save Firm Settings');
    expect(html).not.toMatch(/<fieldset disabled/);
    expect(html).toContain('id="admin-firm-place"');
  });
  it.each(['partner', 'manager', 'staff'])('is read-only for a %s', (role) => {
    const html = draw(role);
    expect(html).not.toContain('Save Firm Settings');
    expect(html).toMatch(/<fieldset disabled/);
    expect(html).toContain('Only an Admin can change the firm details.');
  });
});
