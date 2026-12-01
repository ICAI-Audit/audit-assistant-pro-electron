// Small helpers to drive the real app by what a user sees (T-117): find a control by its visible words,
// click it with a real mouse, type into a box, choose from a dropdown, add numbered callouts for a screenshot.
const fs = require('node:fs');
const path = require('node:path');
const h = require('../ui-harness.cjs');

const { cdp, evaluate, waitFor, sleep } = h;

// Finds the first visible control whose words match: buttons, tabs, dropdowns, boxes (by label or placeholder),
// checkboxes and labels. `spec` is a string (contains, case-insensitive) or { text, exact, index, within }.
const FIND = `((spec) => {
  const s = typeof spec === 'string' ? { text: spec } : spec;
  const want = String(s.text).toLowerCase().replace(/\\s+/g, ' ').trim();
  const clean = (t) => String(t || '').toLowerCase().replace(/\\s+/g, ' ').trim();
  const vis = (el) => { const r = el.getBoundingClientRect(); const c = getComputedStyle(el); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none' && !el.closest('[aria-hidden=true]'); };
  const shown = [...document.querySelectorAll(s.within || '[role=dialog], [role=alertdialog]')].filter(vis);
  const root = shown.at(-1) || document.querySelector('main') || document.body;
  const nodes = [...root.querySelectorAll('button, [role=tab], [role=button], [role=combobox], [role=checkbox], [role=switch], [role=radio], [role=option], a[href], input, textarea, select, label, h1, h2, h3, summary, [data-callout-target]')];
  const hits = nodes.filter((el) => {
    if (!vis(el)) return false;
    const texts = [el.getAttribute('aria-label'), el.title, el.placeholder, el.innerText, el.value && el.tagName !== 'INPUT' ? el.value : '', el.labels && el.labels[0] ? el.labels[0].innerText : ''];
    return texts.some((t) => { const c = clean(t); return c && (s.exact ? c === want : c.includes(want)); });
  });
  let pool = hits;
  if (hits.length <= (s.index || 0)) {
    // Plain text (a tile, a badge, a heading): the smallest visible element holding those words.
    pool = [...root.querySelectorAll('*')].filter((el) => vis(el) && [...el.childNodes].some((n) => n.nodeType === 3 && (s.exact ? clean(n.textContent) === want : clean(n.textContent).includes(want))));
  }
  let el = pool[s.index || 0];
  if (!el) return null;
  // A label that is not tied to its box points at the next box in the same block.
  if (el.tagName === 'LABEL' && el.control) el = el.control;
  else if (el.tagName === 'LABEL') { const next = el.parentElement && el.parentElement.querySelector('input:not([type=checkbox]), textarea, select, [role=combobox]'); if (next) el = next; }
  el.scrollIntoView({ block: 'center', inline: 'nearest' });
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, width: r.width, height: r.height, tag: el.tagName.toLowerCase(), disabled: Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true' };
})`;

const find = (spec) => evaluate(`${FIND}(${JSON.stringify(spec)})`);

async function click(spec) {
  const box = await find(spec);
  if (!box) return false;
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  await sleep(500);
  return true;
}

async function type(text) {
  await cdp('Input.insertText', { text: String(text) });
  await sleep(120);
}

async function key(k, code = k, vk = 0, mods = 0) {
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods });
  await sleep(100);
}

/** Clicks a box, replaces what is in it and types the value (then leaves the box so it saves). */
async function setField(spec, value) {
  if (!(await click(spec))) return false;
  await key('a', 'KeyA', 65, 2);
  await type(value);
  await key('Tab', 'Tab', 9);
  await sleep(300);
  return true;
}

/** Opens a dropdown by its words and chooses the option with the given words. */
async function choose(spec, optionText) {
  if (!(await click(spec))) return false;
  await sleep(300);
  const ok = await click({ text: optionText, within: '[role=listbox]', exact: false });
  if (!ok) await key('Escape', 'Escape', 27);
  await sleep(300);
  return ok;
}

const bodyText = () => evaluate('document.body.innerText');
const toasts = () => evaluate(`[...document.querySelectorAll('[data-sonner-toast], [role=status], [data-state=open][role=alert], li[data-radix-collection-item]')].map((e) => e.innerText.replace(/\\s+/g, ' ').trim()).filter(Boolean)`);

// Controls get the badge on their top-left corner; headings and tiles get it just to their left.
const isControl = (b) => ['button', 'input', 'textarea', 'select', 'a'].includes(b.tag) || b.width < 90;
const placeLeft = (b) => Math.max(2, Math.round(isControl(b) ? b.left - 10 : b.left - 28));
const placeTop = (b) => Math.max(2, Math.round(isControl(b) ? b.top - 10 : b.top + b.height / 2 - 11));

/** Draws numbered callouts on the page: [{ n, spec }]. Returns the ones that could not be found. */
async function addCallouts(list) {
  const missing = [];
  await evaluate(`(() => { document.querySelectorAll('[data-manual-callout]').forEach((e) => e.remove()); return true })()`);
  for (const { n, spec } of list) {
    const box = await evaluate(`(() => { const b = ${FIND}(${JSON.stringify(spec)}); if (!b) return null; document.documentElement.style.scrollBehavior = 'auto'; return b })()`);
    if (!box) { missing.push({ n, spec }); continue; }
    await evaluate(`(() => {
      const el = document.createElement('div'); el.setAttribute('data-manual-callout', ${n});
      el.textContent = ${JSON.stringify(String(n))};
      Object.assign(el.style, { position: 'fixed', left: ${placeLeft(box)} + 'px', top: ${placeTop(box)} + 'px', width: '22px', height: '22px', borderRadius: '50%', background: '#2265c3', color: '#fff', font: '700 12px Inter, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: '2147483647', boxShadow: '0 0 0 2px #fff, 0 2px 6px rgba(15,23,42,.35)', pointerEvents: 'none' });
      document.body.appendChild(el); return true })()`);
  }
  return missing;
}
const clearCallouts = () => evaluate(`(() => { document.querySelectorAll('[data-manual-callout]').forEach((e) => e.remove()); return true })()`);

async function screenshotTo(file, { scale = 1.5 } = {}) {
  await sleep(500);
  const r = await Promise.race([cdp('Page.captureScreenshot', { format: 'png' }), sleep(20000).then(() => null)]);
  if (!r || !r.data) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  void scale;
  return true;
}

/** Waits for the page to be quiet (no spinners). */
const settle = async (ms = 1200) => { await sleep(ms); await waitFor(`!document.querySelector('.animate-spin')`, 8000); };

module.exports = { ...h, FIND, find, click, type, key, setField, choose, bodyText, toasts, addCallouts, clearCallouts, screenshotTo, settle };
