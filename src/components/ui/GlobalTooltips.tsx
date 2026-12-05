import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * App-wide tooltips. One delegated listener shows a tooltip for any element that has
 * data-tip, a native title, or (for buttons, links and icon controls) an aria-label.
 * Native titles are moved into data-tip so the browser's own tooltip does not double up.
 */
const SELECTOR = '[data-tip], [title], button[aria-label], a[aria-label], [role="button"][aria-label], [role="tab"], input[placeholder], textarea[placeholder]';

function tipFor(el: HTMLElement): string | null {
  const explicit = el.getAttribute('data-tip');
  if (explicit) return explicit;
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  const ph = el.getAttribute('placeholder');
  if (ph) return `Enter ${ph.replace(/[.…]+$/, '').toLowerCase()}`;
  const text = el.textContent?.trim();
  if (el.getAttribute('role') === 'tab' && text) return `Open the "${text}" section`;
  return null;
}

export function GlobalTooltips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; above: boolean } | null>(null);
  const timer = useRef<number>();
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const hide = () => {
      window.clearTimeout(timer.current);
      current.current = null;
      setTip(null);
    };
    const over = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.(SELECTOR) as HTMLElement | null;
      if (!target || target === current.current) return;
      if (target.closest('[data-no-tip]')) return;
      const title = target.getAttribute('title');
      if (title) {
        target.setAttribute('data-tip', title);
        target.removeAttribute('title');
      }
      const text = tipFor(target);
      hide();
      if (!text) return;
      current.current = target;
      timer.current = window.setTimeout(() => {
        // T-141 third window re-check: a click on a link (the Vault's "Used in") opens another screen and removes the
        // element without a mouseout; a tip for an element no longer on the page is never shown.
        if (!target.isConnected) {
          current.current = null;
          return;
        }
        const r = target.getBoundingClientRect();
        const x = Math.min(Math.max(r.left + r.width / 2, 130), window.innerWidth - 130);
        const below = r.bottom + 48 < window.innerHeight;
        setTip({ text, x, y: below ? r.bottom + 8 : r.top - 8, above: !below });
      }, 450);
    };
    const out = (e: MouseEvent) => {
      if (current.current && !current.current.contains(e.relatedTarget as Node)) hide();
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('mouseout', out);
    document.addEventListener('mousedown', hide);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', hide);
    // Moving to another screen hides any tip of the one left behind.
    window.addEventListener('hashchange', hide);
    window.addEventListener('popstate', hide);
    return () => {
      window.removeEventListener('hashchange', hide);
      window.removeEventListener('popstate', hide);
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mouseout', out);
      document.removeEventListener('mousedown', hide);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', hide);
      window.clearTimeout(timer.current);
    };
  }, []);

  if (!tip) return null;
  return createPortal(
    <div
      role="tooltip"
      style={{ position: 'fixed', left: tip.x, top: tip.y, transform: tip.above ? 'translate(-50%, -100%)' : 'translateX(-50%)', zIndex: 100000, maxWidth: 260, pointerEvents: 'none' }}
      className="rounded-md bg-slate-900 px-3 py-1.5 text-xs leading-snug text-white shadow-lg dark:bg-slate-700"
    >
      {tip.text}
    </div>,
    document.body,
  );
}
