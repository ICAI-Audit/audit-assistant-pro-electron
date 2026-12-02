// Layout audit of every screen at several window widths (T-117). Synthetic profile and data only.
//
//   npm run build
//   node scripts/ui-audit.cjs [outFile.json]
//
// For each route and width it lists text that is cut off (an element wider inside than its box that hides the
// overflow), labels that start left of their box, and horizontal page scroll. Tabs of a screen are visited too.
const fs = require('node:fs');
const path = require('node:path');
const h = require('./ui-harness.cjs');
const seed = require('./ui-demo-data.cjs');

const { cdp, evaluate, waitFor, sleep, goto } = h;
const SIZES = [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]];
const ROUTES = [
  ['dashboard', '/'], ['assignments', '/engagements'], ['permanent-file', '/permanent-file'], ['appointment', '/appointment'],
  ['compliance', '/compliance-applicability'], ['materiality', '/materiality'], ['audit-execution', '/audit-execution'],
  ['fsr', '/financial-statement-review'], ['audit-report', '/audit-report'], ['tax-audit', '/tax-audit'], ['review-notes', '/review-notes'],
  ['evidence', '/evidence'], ['audit-tools', '/audit-tools'], ['feedback', '/feedback'], ['audit-trail', '/audit-trail'], ['completion', '/completion'],
  ['admin', '/admin'], ['admin-settings', '/admin/settings'], ['settings', '/settings'],
];

const PROBE = `(() => {
  const out = [];
  const seen = new Set();
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || el.closest('svg')) continue;
    const s = getComputedStyle(el);
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const hidden = /(hidden|clip)/.test(s.overflowX) || s.textOverflow === 'ellipsis';
    if (hidden && el.scrollWidth > el.clientWidth + 1) {
      const text = el.textContent.trim().replace(/\\s+/g, ' ').slice(0, 70);
      const key = 'clip:' + text; if (seen.has(key)) continue; seen.add(key);
      out.push({ kind: 'cut-off', text, width: el.clientWidth, needs: el.scrollWidth, tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 60) });
    }
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.right > innerWidth + 1) {
      const text = el.textContent.trim().replace(/\\s+/g, ' ').slice(0, 70);
      const key = 'out:' + text; if (seen.has(key)) continue; seen.add(key);
      out.push({ kind: 'outside-window', text, left: Math.round(r.left), right: Math.round(r.right) });
    }
  }
  const page = document.documentElement.scrollWidth - innerWidth;
  if (page > 1) out.push({ kind: 'page-scroll-x', by: page });
  return out;
})()`;

async function main() {
  const outFile = process.argv[2] || path.join(h.runtimeRoot, 'ui-audit.json');
  for (const d of [h.profilePath, h.downloadsPath, h.launchPath, h.shotsPath]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(h.launchPath, 'package.json'), JSON.stringify({ name: 'icai-vera-fsg-ui-harness', version: '1.0.0', main: h.entryPath }));
  h.seedUpgradeDatabase();
  await h.launch();
  await waitFor(`Boolean(document.querySelector('#login-email'))`, 45000);
  const demo = await seed(h);
  await h.openAsUser(demo.email, demo.password, demo.engagement2025, '#/');
  const findings = {};
  for (const [width, height] of SIZES) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(600);
    for (const [name, route] of ROUTES) {
      await goto('#/__x'); await goto(`#${route}`); await sleep(1500);
      const tabs = await evaluate(`[...document.querySelectorAll('main [role=tab]')].filter((t) => !t.closest('.fsg-root')).map((t) => t.textContent.replace(/\\s+/g, ' ').trim())`);
      const views = [['', null], ...[...new Set(tabs)].slice(0, 14).map((t) => [t, t])];
      for (const [label, tab] of views) {
        if (tab) {
          const box = await evaluate(`(() => { const t = [...document.querySelectorAll('main [role=tab]')].find((x) => x.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(tab)}); if (!t) return null; t.scrollIntoView({ block: 'nearest' }); const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`);
          if (!box) continue;
          for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
          await sleep(900);
        }
        const found = await evaluate(PROBE);
        if (found.length) findings[`${width}x${height} ${name}${label ? ' > ' + label : ''}`] = found;
      }
    }
  }
  fs.writeFileSync(outFile, JSON.stringify(findings, null, 1));
  const total = Object.values(findings).reduce((n, f) => n + f.length, 0);
  console.log(`screens with findings: ${Object.keys(findings).length}, findings: ${total}`);
  for (const [k, v] of Object.entries(findings)) { console.log(k); for (const f of v.slice(0, 12)) console.log('   ', JSON.stringify(f)); }
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => { await h.closeApp(); process.exit(process.exitCode || 0); });
