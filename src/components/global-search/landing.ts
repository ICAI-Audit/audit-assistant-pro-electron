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
 * Brings the element `find` returns to the top of its scrolling area and keeps doing so while its place is not yet
 * right (it may still be growing or its neighbours still laying out), for about `ms`. Stops at once when the user scrolls,
 * types or clicks. Returns a function that stops it.
 */
export function bringIntoView(find: () => Element | null, ms = 2000): () => void {
  let stopped = false;
  const stop = () => {
    stopped = true;
    for (const type of ['wheel', 'keydown', 'pointerdown']) window.removeEventListener(type, stop, true);
  };
  for (const type of ['wheel', 'keydown', 'pointerdown']) window.addEventListener(type, stop, true);
  const end = Date.now() + ms;
  const step = () => {
    if (stopped) return;
    if (Date.now() > end) return stop();
    const el = find();
    if (el) {
      const area = scrollableAncestor(el)?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
      if (!topIsVisible(el.getBoundingClientRect().top, area.top, area.bottom)) el.scrollIntoView({ block: 'start' });
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return stop;
}
