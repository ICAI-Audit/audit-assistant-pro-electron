// Decorative product preview beside the sign-in form (T-114). Static and illustrative: it reads no data, calls
// nothing and is hidden from assistive technology and the tab order.
import { Check } from 'lucide-react';

const CHECKLIST: readonly [label: string, done: boolean][] = [
  ['Appointment & Engagement', true],
  ['Compliance Applicability', true],
  ['Materiality set', true],
  ['Risk Register entries', true],
  ['Audit Execution started', false],
];

const NOTES: readonly [label: string, count: number, tone: string][] = [
  ['Open', 3, 'auth-open'],
  ['Responded', 5, 'auth-responded'],
  ['Cleared', 12, 'auth-cleared'],
];

const PROGRESS = 68;

export function AuthPreview() {
  return (
    <div className="auth-preview" aria-hidden="true" data-testid="auth-preview">
      <div className="auth-card auth-card-checklist">
        <div className="auth-card-head">
          <span className="auth-card-title">Readiness Checklist</span>
          <span className="auth-chip">4 of 10 done</span>
        </div>
        {CHECKLIST.map(([label, done]) => (
          <div key={label} className="auth-check-row">
            <span className={done ? 'auth-dot auth-dot-done' : 'auth-dot'}>{done && <Check />}</span>
            {label}
          </div>
        ))}
      </div>

      <div className="auth-card auth-card-progress">
        <svg viewBox="0 0 64 64" className="auth-ring" focusable="false">
          <circle cx="32" cy="32" r="27" fill="none" stroke="#e9edf3" strokeWidth="6" />
          <circle cx="32" cy="32" r="27" fill="none" stroke="var(--brand)" strokeWidth="6" strokeLinecap="round"
            pathLength={100} strokeDasharray={`${PROGRESS} 100`} transform="rotate(-90 32 32)" />
          <text x="32" y="36.5" textAnchor="middle" className="auth-ring-text">{PROGRESS}%</text>
        </svg>
        <div>
          <div className="auth-card-title">Audit progress</div>
          <div className="auth-card-text">Execution, evidence and review across the engagement</div>
        </div>
      </div>

      <div className="auth-card auth-card-notes">
        <div className="auth-card-title">Review Notes</div>
        <div className="auth-stats">
          {NOTES.map(([label, count, tone]) => (
            <div key={label} className="auth-stat">
              <div className="auth-stat-label">{label}</div>
              <div className={`auth-stat-value ${tone}`}>{count}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
