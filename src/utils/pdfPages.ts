/**
 * Lays report HTML out in pages before jsPDF draws it. jsPDF moves a line that crosses the end of a page to the next one
 * and shifts all later text, but not the table lines and cell edges, so words ended up beside or outside their cells.
 * Here nothing is left across a page end: a paragraph or table row moves to the next page, a table goes on there under
 * its heading row, and a long paragraph is divided between two lines.
 */
const GAP = 8; // px kept free at both ends of a page

const spacer = (height: number) => {
  const div = document.createElement('div');
  div.style.height = `${height}px`;
  return div;
};

/** The first character drawn below `limit` (px from the top of the window). */
function firstBelow(block: Element, limit: number): { node: Text; offset: number } | null {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    range.selectNodeContents(node);
    if (range.getBoundingClientRect().bottom <= limit) continue;
    for (let offset = 0; offset < node.length; offset += 1) {
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      const box = range.getBoundingClientRect();
      if (box.height && box.bottom > limit) return { node, offset };
    }
  }
  return null;
}

export function fitToPages(container: HTMLElement, pageHeight: number) {
  const top = () => container.getBoundingClientRect().top;
  const usable = pageHeight - 2 * GAP;
  const queue = Array.from(container.querySelectorAll<HTMLElement>('.page-break, p, li, tr'))
    .filter((el) => el.matches('tr') || !el.closest('td, th')) // a row moves as a whole
    .filter((el) => !el.matches('li') || !el.querySelector('p, li'));
  for (const el of queue) {
    // Each pass leaves the page it started on, so a long paragraph ends after as many passes as it has pages.
    for (let pass = 0; pass < 50; pass += 1) {
      const box = el.getBoundingClientRect();
      const from = box.top - top();
      const page = Math.floor((from + 1) / pageHeight);
      const next = (page + 1) * pageHeight + GAP;
      if (el.matches('.page-break')) {
        if (from > 0) el.style.height = `${next - from}px`;
        break;
      }
      const end = next - 2 * GAP;
      if (box.bottom - top() <= end) break;
      if (el.matches('tr')) {
        if (box.height > usable) break;
        const table = el.closest('table')!;
        const rows = Array.from(table.rows);
        const at = rows.indexOf(el as HTMLTableRowElement);
        const heading = rows[0].querySelector('th') && !rows[0].querySelector('td') ? rows[0] : null;
        if (at <= (heading ? 1 : 0)) {
          table.before(spacer(next - (table.getBoundingClientRect().top - top())));
        } else {
          const rest = table.cloneNode(false) as HTMLTableElement;
          const body = document.createElement('tbody');
          if (heading) body.append(heading.cloneNode(true));
          body.append(...rows.slice(at));
          rest.append(body);
          table.style.marginBottom = '0';
          table.after(rest);
          rest.style.marginTop = '0';
          rest.before(spacer(next - (rest.getBoundingClientRect().top - top())));
        }
        break;
      }
      if (box.height <= pageHeight / 4) {
        el.before(spacer(next - from));
        break;
      }
      // A long paragraph, or what is left of one: divided before the first line that does not fit.
      let page2 = page;
      let limit = end;
      while (page2 < 200 && firstBelow(el, top() + limit) && el.querySelector(`[data-page="${page2}"]`)) {
        page2 += 1;
        limit = (page2 + 1) * pageHeight - GAP;
      }
      const cut = firstBelow(el, top() + limit);
      if (!cut) break;
      const range = document.createRange();
      range.setStart(cut.node, cut.offset);
      range.setEnd(cut.node, Math.min(cut.offset + 1, cut.node.length));
      const line = range.getBoundingClientRect().top - top();
      const gap = document.createElement('span');
      gap.dataset.page = String(page2);
      gap.style.display = 'block';
      gap.style.height = `${(page2 + 1) * pageHeight + GAP - line}px`;
      range.collapse(true);
      range.insertNode(gap);
    }
  }
}
