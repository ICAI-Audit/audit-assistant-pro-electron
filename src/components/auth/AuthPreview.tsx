// The hero beside the sign-in form: the ICAI VERA wordmark and its three values. Static and decorative: it reads no data, calls
// nothing and is hidden from assistive technology and the tab order. (The file keeps its name and test id from the earlier
// product-preview version.)
import { ClipboardCheck, ShieldCheck, FileBarChart2 } from 'lucide-react';
import { VeraMark } from '@/components/brand/VeraLogo';

const PILLARS: readonly [icon: typeof ShieldCheck, label: string, text: string][] = [
  [ClipboardCheck, 'Plan and execute', 'Engagements, checklists and working papers in one place'],
  [ShieldCheck, 'Stay independent', 'Role-based access and a full audit trail'],
  [FileBarChart2, 'Report with confidence', 'Financial statements, notes and Form 3CD drafts'],
];

export function AuthPreview() {
  return (
    <div className="auth-preview" aria-hidden="true" data-testid="auth-preview">
      <div className="auth-wordmark">
        <span className="auth-wordmark-icai">ICAI</span>
        <span className="auth-wordmark-main">
          <VeraMark className="auth-wordmark-v" />
          <span className="auth-wordmark-era">ERA</span>
        </span>
        <span className="auth-values"><i />Excellence, Independence, Integrity<i /></span>
      </div>
      <div className="auth-pillars">
        {PILLARS.map(([Icon, label, text]) => (
          <div key={label} className="auth-pillar">
            <span className="auth-pillar-icon"><Icon /></span>
            <span><strong>{label}</strong><small>{text}</small></span>
          </div>
        ))}
      </div>
    </div>
  );
}
