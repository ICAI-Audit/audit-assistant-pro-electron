import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
import Auth from '@/pages/Auth';
import { Header } from './Header';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: null, loading: false, profile: null, role: 'admin' }),
}));

vi.mock('@/contexts/EngagementContext', () => ({
  useEngagement: () => ({ currentEngagement: null, engagements: [] }),
}));

vi.mock('@/hooks/useNotifications', () => ({
  useNotifications: () => ({ notifications: [], unreadCount: 0 }),
}));

vi.mock('@/hooks/useAutoUpdater', () => ({
  useAutoUpdater: () => ({ currentVersion: '1.0.0', isBeta: false, isCheckingForUpdates: false }),
}));

vi.mock('@/lib/fsrShellBridge', () => ({
  fsrShellBridge: {},
  useFsrShell: () => ({ active: false }),
}));

vi.mock('@/integrations/sqlite/client', () => ({ auth: {} }));

const retiredLabel = /build-info-label|build-details-tooltip|Repository sync:|Welcome to ICAI Audit Tool|CAAT Tools task renumbered/;

describe('startup branding without the developer sync label', () => {
  it('keeps the login branding and form without the development banner', () => {
    const html = renderToStaticMarkup(<StaticRouter location="/auth"><Auth /></StaticRouter>);
    expect(html).toContain('Professional audit management for chartered accountants');
    expect(html).toContain('id="login-email"');
    expect(html).toContain('id="login-password"');
    expect(html).toContain('data-testid="auth-preview"');
    expect(html).not.toMatch(retiredLabel);
  });

  it('keeps the shared header controls without the development badge or tooltip', () => {
    const html = renderToStaticMarkup(<StaticRouter location="/"><Header /></StaticRouter>);
    expect(html).toContain('data-shell="topbar"');
    expect(html).toContain('No engagement selected');
    expect(html).toContain('data-testid="global-search-button"');
    expect(html).toContain('data-testid="module-tour-button"');
    expect(html).not.toMatch(retiredLabel);
  });
});
