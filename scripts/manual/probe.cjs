// Lists the visible controls of every screen (T-117): the starting point of the user manual's tables.
//   node scripts/manual/probe.cjs out.json
const fs = require('node:fs'); const path = require('node:path');
const h = require('../ui-harness.cjs'); const seed = require('../ui-demo-data.cjs');
const { cdp, evaluate, waitFor, sleep, goto } = h;
const ROUTES = require('./routes.cjs');
const PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[aria-hidden=true]'); };
  const clean = (t) => String(t || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
  const name = (el) => clean(el.getAttribute('aria-label') || el.innerText || el.value || el.title || el.placeholder);
  const labelOf = (el) => clean(el.labels && el.labels[0] ? el.labels[0].innerText : el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.innerText) || el.placeholder);
  const scope = document.querySelector('main') || document.body;
  const out = { buttons: [], tabs: [], fields: [], checks: [] };
  for (const el of scope.querySelectorAll('button, a[href], [role=button]')) if (vis(el) && el.getAttribute('role') !== 'tab' && !el.closest('[role=tablist]')) { const n = name(el).split(' ').length > 9 ? '' : name(el); if (n) out.buttons.push({ n, disabled: el.disabled || el.getAttribute('aria-disabled') === 'true', title: el.title || '' }); }
  for (const el of scope.querySelectorAll('[role=tab]')) if (vis(el)) out.tabs.push({ n: name(el), active: el.getAttribute('aria-selected') === 'true' });
  for (const el of scope.querySelectorAll('input:not([type=checkbox]):not([type=radio]), textarea, select, [role=combobox]')) if (vis(el)) out.fields.push({ n: labelOf(el) || name(el), type: el.getAttribute('role') || el.tagName.toLowerCase() + (el.type ? ':' + el.type : ''), ro: el.readOnly || el.disabled });
  for (const el of scope.querySelectorAll('input[type=checkbox], input[type=radio], [role=checkbox], [role=switch], [role=radio]')) if (vis(el)) out.checks.push({ n: labelOf(el) || name(el) || clean(el.parentElement && el.parentElement.innerText) });
  return out; })()`;
(async () => {
  for (const d of [h.profilePath, h.downloadsPath, h.launchPath, h.shotsPath]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(h.launchPath, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', main: h.entryPath }));
  h.seedUpgradeDatabase(); await h.launch(); await waitFor(`Boolean(document.querySelector('#login-email'))`, 45000);
  const demo = await seed(h);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const result = {};
  let current = null;
  for (const r of ROUTES) {
    const eng = r.engagement === '2026' ? demo.engagement2026 : demo.engagement2025;
    if (current !== eng.id) { await h.openAsUser(demo.email, demo.password, eng, '#/'); current = eng.id; }
    await goto('#/__x'); await goto('#' + r.route); await sleep(r.wait || 2500);
    const tabs = await evaluate(`[...document.querySelectorAll('main [role=tab]')].filter((t) => !t.closest('.fsg-root')).map((t) => t.textContent.replace(/\\s+/g, ' ').trim())`);
    result[r.id] = { route: r.route, tabs, controls: await evaluate(PROBE) };
    if (r.tabs) for (const tab of [...new Set(tabs)].slice(0, 16)) {
      const box = await evaluate(`(() => { const t = [...document.querySelectorAll('main [role=tab]')].find((x) => x.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(tab)}); if (!t) return null; t.scrollIntoView({ block: 'nearest' }); const q = t.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 } })()`);
      if (!box) continue;
      for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
      await sleep(1100);
      result[`${r.id}/${tab}`] = { route: r.route, tab, controls: await evaluate(PROBE) };
    }
  }
  fs.writeFileSync(process.argv[2], JSON.stringify(result, null, 1));
  console.log('screens', Object.keys(result).length);
  await h.closeApp(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
