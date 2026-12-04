import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  Building2,
  FileSpreadsheet,
  Calculator,
  FileCheck,
  MessageSquare,
  Lock,
  History,
  Settings,
  ClipboardList,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Wrench,
  Briefcase,
  Shield,
  FileText,
  FileSignature,
  Landmark,
  Search,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useEngagement } from '@/contexts/EngagementContext';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { reservedShortcutKeys } from '@/hooks/useKeyboardShortcuts';
import { VeraLogo, VeraMark } from '@/components/brand/VeraLogo';
import './sidebar.css';

type SidebarItem = {
  name: string;
  href: string;
  icon: any;
  requiresEngagement?: boolean;
  adminOnly?: boolean;
  children?: SidebarItem[];
};

const navItems: SidebarItem[] = [
  { name: 'Dashboard', href: '/', icon: LayoutDashboard },
  { name: 'Assignments', href: '/engagements', icon: Briefcase },
  { name: 'Permanent File', href: '/permanent-file', icon: Building2, requiresEngagement: true },
  { name: 'Appointment & Engagement', href: '/appointment', icon: FileSignature, requiresEngagement: true },
  { name: 'Compliance Applicability', href: '/compliance-applicability', icon: Shield },
  {
    name: 'Materiality & Risk Assessment',
    href: '/materiality',
    icon: Calculator,
    requiresEngagement: true,
  },
  { name: 'Audit Execution', href: '/audit-execution', icon: ClipboardList, requiresEngagement: true },
  { name: 'Financial Statement Review', href: '/financial-statement-review', icon: FileSpreadsheet, requiresEngagement: true },
  { name: 'Audit Report', href: '/audit-report', icon: FileText, requiresEngagement: true },
  { name: 'Tax Audit', href: '/tax-audit', icon: Landmark, requiresEngagement: true },
  { name: 'Review Notes', href: '/review-notes', icon: MessageSquare, requiresEngagement: true },
  { name: 'Evidence Vault', href: '/evidence', icon: FileCheck, requiresEngagement: true },
  { name: 'VERA Tools', href: '/audit-tools', icon: Wrench, requiresEngagement: true },
  { name: 'Feedback', href: '/feedback', icon: MessageSquare, requiresEngagement: true },
];

const secondaryNavItems: SidebarItem[] = [
  { name: 'Audit Trail', href: '/audit-trail', icon: History, requiresEngagement: true },
  { name: 'Completion', href: '/completion', icon: Lock, requiresEngagement: true },
];

// The menu is shown in colour-coded stages. Items keep their order and links; only the grouping and colours are new.
const GROUPS: { id: string; label: string; color: string; items: string[] }[] = [
  { id: 'setup', label: 'Setup', color: '#60A5FA', items: ['Dashboard', 'Assignments', 'Permanent File', 'Appointment & Engagement'] },
  { id: 'plan', label: 'Plan', color: '#A78BFA', items: ['Compliance Applicability', 'Materiality & Risk Assessment'] },
  { id: 'execute', label: 'Execute', color: '#FBBF24', items: ['Audit Execution', 'Financial Statement Review'] },
  { id: 'report', label: 'Report', color: '#34D399', items: ['Audit Report', 'Tax Audit'] },
  { id: 'support', label: 'Support', color: '#94A3B8', items: ['Review Notes', 'Evidence Vault', 'VERA Tools', 'Feedback'] },
  { id: 'admin', label: 'Administration', color: '#F472B6', items: ['Audit Trail', 'Completion'] },
];

/**
 * STATIC PLACEHOLDERS. The app has no ready count of pending review notes or flag of evidence needing attention, and
 * this redesign adds no data fetching. Both stay hidden (0 and false). To preview them set `reviewNotes` above 0 or
 * `evidenceAttention` to true; to make them live, feed them from the review-notes and evidence queries.
 */
const SIDEBAR_PLACEHOLDERS: { reviewNotes: number; evidenceAttention: boolean } = { reviewNotes: 0, evidenceAttention: false };

const initialsOf = (name: string) => {
  const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
};

export function AppSidebar() {
  // Collapsed to the icon rail by the user's choice, or automatically below 1440px wide. The Collapse button always wins.
  const [manualCollapsed, setManualCollapsed] = useState<boolean | null>(null);
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 1439px)').matches);
  const collapsed = manualCollapsed ?? narrow;
  const [altHeld, setAltHeld] = useState(false);
  // Section headers fold their items away. The choice is remembered on this computer; the section that holds the open page
  // always keeps that page showing.
  const [closedGroups, setClosedGroups] = useState<string[]>(() => {
    try { const v = JSON.parse(localStorage.getItem('vera-sidebar-closed') || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
  });
  const toggleGroup = (id: string) => setClosedGroups((prev) => {
    const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
    try { localStorage.setItem('vera-sidebar-closed', JSON.stringify(next)); } catch { /* not remembered */ }
    return next;
  });
  const location = useLocation();
  const navigate = useNavigate();
  const { role, user, profile } = useAuth();
  const { currentEngagement, engagements } = useEngagement();
  const isAdmin = role === 'partner' || role === 'manager' || role === 'admin';
  const hasEngagement = !!currentEngagement;

  // Open assignments: not closed (Assignments page Open / Closed status).
  const openAssignments = (engagements ?? []).filter((e) => !(e as { closed_at?: string | null }).closed_at).length;
  const badgeFor = (name: string): number => (name === 'Assignments' ? openAssignments : name === 'Review Notes' ? SIDEBAR_PLACEHOLDERS.reviewNotes : 0);
  const dotFor = (name: string) => name === 'Evidence Vault' && SIDEBAR_PLACEHOLDERS.evidenceAttention;

  useEffect(() => {
    setManualCollapsed(null);
  }, [user?.id]);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 1439px)');
    const onChange = () => setNarrow(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  // Access-key underlines are shown only while Alt is held.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Alt') setAltHeld(event.type === 'keydown');
    };
    const onBlur = () => setAltHeld(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const handleLogoClick = () => {
    navigate('/');
  };

  const renderName = (name: string) => {
    if (!name) return name;
    const firstLetter = name[0];
    const useDoubleUnderline = reservedShortcutKeys.has(firstLetter.toLowerCase());

    return (
      <>
        <span
          className={cn(
            altHeld && 'underline underline-offset-2',
            altHeld && useDoubleUnderline && 'decoration-double'
          )}
        >
          {firstLetter}
        </span>
        <span>{name.slice(1)}</span>
      </>
    );
  };

  const renderItem = (item: SidebarItem, color: string) => {
    const isActive = location.pathname === item.href || Boolean(item.children?.some((child) => location.pathname === child.href));
    const disabled = Boolean(item.requiresEngagement && !hasEngagement);
    const count = badgeFor(item.name);
    const dot = dotFor(item.name);
    const style = { ['--g' as string]: color };
    const tile = <span className="sb-tile" aria-hidden="true"><item.icon /></span>;
    const badges = (
      <>
        {count > 0 && <span className="sb-badge" aria-label={`${count} ${item.name === 'Assignments' ? 'open' : 'pending'}`}>{count}</span>}
        {dot && <span className="sb-dot" aria-label="Needs attention" />}
      </>
    );

    let row: JSX.Element;
    if (disabled) {
      row = (
        <div className="sb-item sb-disabled" style={style} aria-disabled="true" title={collapsed ? undefined : `${item.name} - select an engagement first`}>
          {tile}
          {collapsed ? <span className="sr-only">{item.name}</span> : <span className="sb-name">{renderName(item.name)}</span>}
        </div>
      );
    } else {
      row = (
        <NavLink to={item.href} title={collapsed ? undefined : item.name} aria-label={item.name} style={style} className={cn('sb-item', isActive && 'active')}>
          {tile}
          {collapsed ? <span className="sr-only" aria-hidden="true">{item.name}</span> : <span className="sb-name">{renderName(item.name)}</span>}
        </NavLink>
      );
    }

    const wrapped = (
      <div className="sb-row" key={item.name}>
        {row}
        {badges}
      </div>
    );
    if (!collapsed) return wrapped;
    return (
      <Tooltip key={item.name}>
        <TooltipTrigger asChild>{wrapped}</TooltipTrigger>
        <TooltipContent side="right" sideOffset={14} className="sb-tooltip">
          {item.name}{disabled ? ' - select an engagement first' : ''}
        </TooltipContent>
      </Tooltip>
    );
  };

  const all = [...navItems, ...secondaryNavItems.filter((item) => (item.adminOnly ? isAdmin : true))];
  const displayName = profile?.full_name || user?.email || 'Signed in';
  const roleLabel = role ? role.charAt(0).toUpperCase() + role.slice(1) : '';

  return (
    <TooltipProvider delayDuration={100}>
      <aside data-shell="sidebar" data-collapsed={collapsed ? 'true' : 'false'} className="vera-sidebar">
        {/* Brand */}
        <div className="sb-brand">
          <button type="button" onClick={handleLogoClick} aria-label={collapsed ? 'Go to dashboard' : undefined} className="sb-brand-button">
            {collapsed ? (
              <VeraMark className="sb-mark" />
            ) : (
              <span className="sb-brand-text">
                <VeraLogo className="sb-brand-logo" onDark />
                <span className="sb-brand-sub">Audit Management</span>
              </span>
            )}
          </button>
        </div>

        {/* Search: visual only (there is no global search yet) */}
        {!collapsed && (
          <div className="sb-search" role="presentation">
            <Search aria-hidden="true" />
            <span className="sb-search-text">Search anything…</span>
            <kbd>Ctrl K</kbd>
          </div>
        )}

        {/* Menu */}
        <nav className="sb-nav" aria-label="Main">
          {GROUPS.map((group) => {
            const items = group.items.map((n) => all.find((i) => i.name === n)).filter(Boolean) as SidebarItem[];
            if (items.length === 0) return null;
            const folded = !collapsed && closedGroups.includes(group.id);
            const shown = folded ? items.filter((item) => location.pathname === item.href || Boolean(item.children?.some((child) => location.pathname === child.href))) : items;
            const panelId = `sb-group-${group.id}`;
            return (
              <div className="sb-group" key={group.id} data-folded={folded ? 'true' : 'false'} style={{ ['--g' as string]: group.color }}>
                {collapsed ? <div className="sb-divider" aria-hidden="true" /> : (
                  <button type="button" className="sb-label" onClick={() => toggleGroup(group.id)} aria-expanded={!folded} aria-controls={panelId}
                    title={folded ? `Show ${group.label}` : `Hide ${group.label}`}>
                    <span className="sb-label-dot" aria-hidden="true" />
                    <span className="sb-label-text">{group.label}</span>
                    {folded && <span className="sb-label-count" aria-hidden="true">{items.length}</span>}
                    <ChevronDown className="sb-label-chevron" aria-hidden="true" />
                  </button>
                )}
                <div id={panelId} className="sb-group-items">
                  {shown.map((item) => renderItem(item, group.color))}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Profile and collapse */}
        <div className="sb-footer">
          <div className="sb-profile">
            <span className="sb-avatar" aria-hidden="true">{initialsOf(displayName)}<i className="sb-online" /></span>
            {!collapsed && (
              <>
                <span className="sb-profile-text">
                  <span className="sb-profile-name">{displayName}</span>
                  {roleLabel && <span className="sb-profile-role">{roleLabel}</span>}
                </span>
                <NavLink to="/settings" aria-label="Settings" title="Settings" className="sb-gear"><Settings aria-hidden="true" /></NavLink>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setManualCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="sb-collapse"
          >
            {collapsed ? <ChevronRight aria-hidden="true" /> : <><ChevronLeft aria-hidden="true" /><span>Collapse</span></>}
          </button>
        </div>
      </aside>
    </TooltipProvider>
  );
}
