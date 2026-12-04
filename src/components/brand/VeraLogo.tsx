// The ICAI VERA logo: "ICAI" above a green tick that stands for the V, then "ERA". Sized by the font-size of the parent class.
import { useId } from 'react';
import './veraLogo.css';

export function VeraMark({ className }: { className?: string }) {
  const gradient = useId();
  return (
    <svg className={className} viewBox="0 0 270 200" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#15803d" />
          <stop offset="0.55" stopColor="#22a447" />
          <stop offset="1" stopColor="#4ade80" />
        </linearGradient>
      </defs>
      {/* the V of the logo: a short thick left stroke, the vertex, and one long right stroke that sweeps up and thins to a tail */}
      <path d="M6 64 L48 64 L94 138 C132 72 192 32 250 16 C196 48 142 100 108 180 C104 190 90 192 84 182 Z" fill={`url(#${gradient})`} />
      {/* the four-point star at the end of the tail */}
      <path d="M244 2 L248 17 L263 22 L248 27 L244 42 L240 27 L225 22 L240 17 Z" fill="#16a34a" />
      <circle cx="244" cy="22" r="14" fill="#4ade80" opacity="0.28" />
    </svg>
  );
}

/** `onDark` draws the lettering in white for dark backgrounds. */
export function VeraLogo({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <span className={['vera-logo', onDark ? 'vera-logo-on-dark' : '', className ?? ''].filter(Boolean).join(' ')} role="img" aria-label="ICAI VERA">
      <span className="vera-logo-icai" aria-hidden="true">ICAI</span>
      <span className="vera-logo-main" aria-hidden="true">
        <VeraMark className="vera-logo-v" />
        <span className="vera-logo-era">ERA</span>
      </span>
    </span>
  );
}
