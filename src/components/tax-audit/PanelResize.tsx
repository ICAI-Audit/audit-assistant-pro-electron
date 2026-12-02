/**
 * Resizable side panels for the Tax Audit workbenches (presentation only).
 *
 * `usePanelWidth` keeps one panel width (64 to 300px) and remembers it per user in localStorage under the
 * module-scoped key `vera.taxAudit.panelWidth.<user>.<panel>`. Audit data is never involved.
 * `PanelResizeHandle` is the 14px separator: pointer events with pointer capture, double-click to reset,
 * Left/Right arrows in 16px steps.
 */
import { KeyboardEvent, PointerEvent, useCallback, useEffect, useRef, useState } from 'react';
import { PanelLeftOpen } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';

export const PANEL_MIN = 64;
/** Left rails and lists: 64 to 300px. Right-hand panels: 64 to 420px. */
export const PANEL_MAX = 300;
export const PANEL_MAX_RIGHT = 420;
/** The centre panel never gets narrower than this. */
export const CENTRE_MIN = 360;
export const PANEL_STEP = 16;
/** Up to this width a panel shows its collapsed (icon-only) form. */
export const PANEL_COLLAPSED_MAX = 88;

const clampTo = (value: number, max: number) => Math.min(max, Math.max(PANEL_MIN, Math.round(value)));
const keyFor = (userId: string | undefined, panel: string) => `vera.taxAudit.panelWidth.${userId || 'local'}.${panel}`;

function readStored(key: string, max: number): number | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? clampTo(value, max) : null;
  } catch {
    return null;
  }
}

export function usePanelWidth(
  panel: string,
  defaultWidth: number | (() => number),
  { max = PANEL_MAX, floor = 0 }: { max?: number; floor?: number } = {}
) {
  const { user } = useAuth();
  const storageKey = keyFor(user?.id, panel);
  const defaultRef = useRef(defaultWidth);
  defaultRef.current = defaultWidth;
  const getDefault = useCallback(() => clampTo(typeof defaultRef.current === 'function' ? defaultRef.current() : defaultRef.current, max), [max]);
  const [width, setWidthState] = useState<number>(() => readStored(storageKey, max) ?? getDefault());

  useEffect(() => {
    setWidthState(readStored(storageKey, max) ?? getDefault());
  }, [storageKey, getDefault, max]);

  const setWidth = useCallback(
    (next: number, remember = true) => {
      const value = clampTo(next, max);
      setWidthState(value);
      if (!remember) return;
      try {
        localStorage.setItem(storageKey, String(value));
      } catch {
        /* not remembered */
      }
    },
    [storageKey, max]
  );

  const reset = useCallback(() => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      /* not remembered */
    }
    setWidthState(getDefault());
  }, [storageKey, getDefault]);

  const collapsed = width <= PANEL_COLLAPSED_MAX;
  // A panel that is open is never narrower than its floor (the collapsed form is the only smaller one).
  const shown = collapsed ? width : Math.max(width, floor);
  return { width: shown, setWidth, reset, collapsed, max };
}

/** Default rail width by window width: 220, 240 (from 1440) or 250 (from 1800). */
export const defaultRailWidth = () => (typeof window === 'undefined' ? 220 : window.innerWidth >= 1800 ? 250 : window.innerWidth >= 1440 ? 240 : 220);

/** 300px, or 240px when the window is narrower than 1280px. */
export const defaultLeftWidth = () => (typeof window !== 'undefined' && window.innerWidth < 1280 ? 240 : 300);

export function PanelResizeHandle({
  width,
  onChange,
  onCommit,
  onReset,
  label = 'Resize clause list',
  edge = 'right',
  className,
  max = PANEL_MAX,
  maxAllowed,
}: {
  /** Largest width this panel may have (300 for a left rail, 420 for a right panel). */
  max?: number;
  /** Largest width the room allows right now (keeps the centre panel at its minimum). */
  maxAllowed?: () => number;
  width: number;
  /** Called while dragging (not remembered yet). */
  onChange: (width: number) => void;
  /** Called when a drag or key press ends (remember). */
  onCommit: (width: number) => void;
  onReset: () => void;
  label?: string;
  /** Which edge of the panel the handle sits on: 'right' for a left-hand panel, 'left' for a right-hand panel. */
  edge?: 'right' | 'left';
  className?: string;
}) {
  const drag = useRef<{ startX: number; startWidth: number; last: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const sign = edge === 'right' ? 1 : -1;
  const limit = (value: number) => {
    const room = maxAllowed ? Math.max(PANEL_MIN, maxAllowed()) : max;
    return Math.min(room, Math.min(max, Math.max(PANEL_MIN, Math.round(value))));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: width, last: width };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const next = limit(drag.current.startWidth + sign * (event.clientX - drag.current.startX));
    drag.current.last = next;
    onChange(next);
  };
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    onCommit(drag.current.last);
    drag.current = null;
    setDragging(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = width + sign * PANEL_STEP;
    else if (event.key === 'ArrowLeft') next = width - sign * PANEL_STEP;
    else if (event.key === 'Home') next = PANEL_MIN;
    else if (event.key === 'End') next = max;
    if (next === null) return;
    event.preventDefault();
    onCommit(limit(next));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={max}
      tabIndex={0}
      data-dragging={dragging}
      data-edge={edge}
      title="Drag to resize. Double-click to reset."
      className={cn('ta-resize', className)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    >
      <span className="ta-resize-track" aria-hidden="true" />
      <span className="ta-resize-grip" aria-hidden="true" />
    </div>
  );
}

/** What a right-hand panel shows at the collapsed width: one button that brings it back to its default width. */
export function CollapsedStrip({ label, onExpand }: { label: string; onExpand: () => void }) {
  return (
    <div className="flex h-full flex-col items-center gap-2 p-2">
      <button
        type="button"
        aria-label={`Expand ${label}`}
        title={`Expand ${label}`}
        onClick={onExpand}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
      >
        <PanelLeftOpen className="h-4 w-4" />
      </button>
    </div>
  );
}
