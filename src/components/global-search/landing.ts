/** Reads one parameter from a location's query string ('' when absent). `search` is `location.search`. */
export function paramFromLocation(search: string, name: string): string {
  return new URLSearchParams(search).get(name) ?? '';
}

/** The `?search=` text a Global Search result passes to a screen ('' when absent). */
export const searchFromLocation = (search: string): string => paramFromLocation(search, 'search');

/** Whether a section should be open for the page search: it is, when the page search is non-empty and the section holds a match. */
export const opensForSearch = (query: string, sectionMatches: boolean): boolean => query.trim() !== '' && sectionMatches;

/** The clause a ?clause= link may open: the key when this screen has it, else null (nothing is selected). */
export const clauseToOpen = (key: string, known: { has(key: string): boolean }): string | null =>
  key && known.has(key) ? key : null;

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').toLowerCase();

/** Which Tax Audit text holds the typed word: the auditor remarks (also the default) or the qualification text. */
export function remarkTarget(word: string, remarksHtml: string | null, qualificationHtml: string | null): 'remarks' | 'qualification' {
  const w = word.trim().toLowerCase();
  if (!w || plain(remarksHtml ?? '').includes(w)) return 'remarks';
  return plain(qualificationHtml ?? '').includes(w) ? 'qualification' : 'remarks';
}

/** Whether a top edge sits where the user can see it: from the area's top to a little above its bottom. */
export const topIsVisible = (top: number, areaTop: number, areaBottom: number, slack = 40): boolean =>
  top >= areaTop - 2 && top <= Math.max(areaTop, areaBottom - slack);

/** The nearest ancestor that scrolls (by computed overflow), or null when only the window does. */
export function scrollableAncestor(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll' || o === 'overlay') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * T-143 closing wave (D-2): whether a landing that puts its place at the top must scroll (again): it has not been put
 * there yet, or the layout has moved it since (`placedTop` is where it stood right after the last scroll).
 */
export const mustBringToTop = (top: number, placedTop: number | null, slack = 2): boolean =>
  placedTop === null || Math.abs(top - placedTop) > slack;

/** Whether a scrolling area is scrolled as far down as it goes (so a place near the end cannot go higher). */
export const scrolledToEnd = (area: { scrollTop: number; clientHeight: number; scrollHeight: number }, slack = 2): boolean =>
  area.scrollTop + area.clientHeight >= area.scrollHeight - slack;

/**
 * T-143 last fixes (D-C2): a place near the end of a long list was put as high as the page then allowed (the rows below
 * still had no height), and was never moved up once they grew. It is placed again when the area could not scroll
 * further then (`placedAtEnd`) and now can.
 */
export const canGoHigherNow = (placedAtEnd: boolean, atEndNow: boolean): boolean => placedAtEnd && !atEndNow;

/** Marks a landed place for a moment with the theme's focus ring (light and dark), once at a time. */
function markLanded(el: Element, ms = 2500): void {
  if (!(el instanceof HTMLElement) || el.dataset.landed) return;
  el.dataset.landed = 'true';
  const { outline, outlineOffset } = el.style;
  el.style.outline = '2px solid hsl(var(--ring))';
  el.style.outlineOffset = '2px';
  window.setTimeout(() => {
    el.style.outline = outline;
    el.style.outlineOffset = outlineOffset;
    delete el.dataset.landed;
  }, ms);
}

/**
 * Brings the element `find` returns to the top of its scrolling area and keeps doing so while its place is not yet
 * right (it may still be growing or its neighbours still laying out), for about `ms`. Stops at once when the user scrolls,
 * types or clicks. Returns a function that stops it. With `toTop` (closing wave D-2: "Used in" and the Review Notes
 * links) the element goes to the top even when it is already in view near the bottom edge.
 */
export function bringIntoView(find: () => Element | null, ms = 2000, { toTop = false }: { toTop?: boolean } = {}): () => void {
  let stopped = false;
  const stop = () => {
    stopped = true;
    for (const type of ['wheel', 'keydown', 'pointerdown']) window.removeEventListener(type, stop, true);
  };
  for (const type of ['wheel', 'keydown', 'pointerdown']) window.addEventListener(type, stop, true);
  const end = Date.now() + ms;
  let placedTop: number | null = null;
  let placed: Element | null = null;
  let placedAtEnd = false;
  const scroller = (el: Element) => scrollableAncestor(el) ?? document.scrollingElement ?? document.documentElement;
  const step = () => {
    if (stopped) return;
    if (Date.now() > end) return stop();
    const el = find();
    if (el && toTop) {
      if (el !== placed) placedTop = null;
      const area = scroller(el);
      if (mustBringToTop(el.getBoundingClientRect().top, placedTop) || canGoHigherNow(placedAtEnd, scrolledToEnd(area))) {
        el.scrollIntoView({ block: 'start' });
        placed = el;
        placedTop = el.getBoundingClientRect().top;
        placedAtEnd = scrolledToEnd(area);
        // Near the end of the list its top cannot reach the top: it is shown whole and marked for a moment instead.
        if (placedAtEnd) markLanded(el);
      }
    } else if (el) {
      const area = scrollableAncestor(el)?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
      if (!topIsVisible(el.getBoundingClientRect().top, area.top, area.bottom)) el.scrollIntoView({ block: 'start' });
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return stop;
}
