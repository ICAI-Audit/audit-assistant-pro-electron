// The hero beside the sign-in form: the ICAI VERA wordmark and its three values. Static and decorative: it reads no data, calls
// nothing and is hidden from assistive technology and the tab order. (The file keeps its name and test id from the earlier
// product-preview version.)
import { ClipboardCheck, ShieldCheck, FileBarChart2 } from 'lucide-react';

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
          <svg className="auth-wordmark-v" viewBox="0 0 270 200" fill="none">
            <defs>
              <linearGradient id="vera-v" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0" stopColor="#15803d" />
                <stop offset="0.55" stopColor="#22a447" />
                <stop offset="1" stopColor="#4ade80" />
              </linearGradient>
            </defs>
            {/* the V of the logo: a short thick left stroke, the vertex, and one long right stroke that sweeps up and thins to a tail */}
            <path d="M6 64 L48 64 L94 138 C132 72 192 32 250 16 C196 48 142 100 108 180 C104 190 90 192 84 182 Z" fill="url(#vera-v)" />
            {/* the four-point star at the end of the tail */}
            <path d="M244 2 L248 17 L263 22 L248 27 L244 42 L240 27 L225 22 L240 17 Z" fill="#16a34a" />
            <circle cx="244" cy="22" r="14" fill="#4ade80" opacity="0.28" />
          </svg>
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
