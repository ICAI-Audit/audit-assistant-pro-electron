import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import { resolveSection, settingsPath, visibleSections, type SettingsSectionId } from '@/components/settings/settingsSections';
import { MyAccountSection } from '@/components/settings/MyAccountSection';
import { FirmProfileSection } from '@/components/settings/FirmProfileSection';
import { TeamSection } from '@/components/settings/TeamSection';
import { DesignationsSection } from '@/components/settings/DesignationsSection';
import { ClientsSection } from '@/components/settings/ClientsSection';
import { FinancialYearsSection } from '@/components/settings/FinancialYearsSection';
import { DataSecuritySection } from '@/components/settings/DataSecuritySection';
import { ActivityLogSection } from '@/components/settings/ActivityLogSection';
import { PartnersTabContent } from '@/components/admin/PartnersTabContent';
import { EngagementLetterTemplateManager } from '@/components/admin/EngagementLetterTemplateManager';
import { CAROTemplatesTab } from '@/components/admin/CAROTemplatesTab';
import './admin-compact.css';

const SECTION_CONTENT: Record<SettingsSectionId, () => JSX.Element> = {
  'my-account': MyAccountSection,
  'firm-profile': FirmProfileSection,
  partners: () => <PartnersTabContent />,
  team: TeamSection,
  designations: DesignationsSection,
  clients: ClientsSection,
  'financial-years': FinancialYearsSection,
  'letter-templates': () => <EngagementLetterTemplateManager />,
  'caro-wording': () => <CAROTemplatesTab />,
  'data-security': DataSecuritySection,
  'activity-log': ActivityLogSection,
};

export default function Settings() {
  const { role, permissionOverrides } = useAuth();
  const [params] = useSearchParams();
  const sections = visibleSections(role, permissionOverrides);
  const current = resolveSection(params.get('section'), role, permissionOverrides);
  const Content = SECTION_CONTENT[current];
  const groups = [...new Set(sections.map((section) => section.group))];

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Settings</h1>
        <p className="text-muted-foreground mt-1">Your account, the firm and application settings</p>
      </div>
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav aria-label="Settings" className="w-full flex-none space-y-4 md:w-52">
          {groups.map((group) => (
            <div key={group}>
              <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</p>
              <ul className="space-y-0.5">
                {sections.filter((section) => section.group === group).map((section) => (
                  <li key={section.id}>
                    <Link
                      to={settingsPath(section.id)}
                      aria-current={section.id === current ? 'page' : undefined}
                      className={cn(
                        'block rounded-md px-3 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                        section.id === current ? 'bg-primary/10 font-medium text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                      )}
                    >
                      {section.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="admin-compact min-w-0 flex-1 space-y-4">
          <Content />
        </div>
      </div>
    </div>
  );
}
