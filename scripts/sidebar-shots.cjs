// Sidebar screenshots and checks (T-118): expanded and collapsed, 1536x864 and 1280x720 (and 2560x1440), synthetic data.
//   node scripts/sidebar-shots.cjs <outDir>
const fs = require('node:fs'); const path = require('node:path');
const d = require('./manual/driver.cjs'); const seed = require('./ui-demo-data.cjs');
(async () => {
  const out = path.resolve(process.argv[2]); fs.mkdirSync(out, { recursive: true });
  for (const p of [d.profilePath, d.downloadsPath, d.launchPath, d.shotsPath]) fs.mkdirSync(p);
  fs.writeFileSync(path.join(d.launchPath, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', main: d.entryPath }));
  d.seedUpgradeDatabase(); await d.launch(); await d.waitFor(`Boolean(document.querySelector('#login-email'))`, 45000);
  const demo = await seed(d);
  await d.openAsUser(demo.email, demo.password, demo.engagement2025, '#/tax-audit'); await d.sleep(3500);
  const report = {};
  for (const [w, h] of [[1536, 864], [1280, 720], [2560, 1440]]) {
    await d.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await d.sleep(900);
    for (const state of ['expanded', 'collapsed']) {
      const isCollapsed = await d.evaluate(`document.querySelector('aside').getBoundingClientRect().width < 120`);
      if ((state === 'collapsed') !== isCollapsed) {
        await d.evaluate(`(document.querySelector('[aria-label="Collapse sidebar"], [aria-label="Expand sidebar"]').click(), true)`);
        await d.sleep(900);
      }
      const m = await d.evaluate(`(() => { const a = document.querySelector('aside'); const r = a.getBoundingClientRect();
        const nav = a.querySelector('nav'); const foot = a.querySelector('.sb-footer, button[aria-label$="sidebar"]') ; const links = [...a.querySelectorAll('a')].map((x) => x.getAttribute('aria-label') || x.textContent.trim()).filter(Boolean);
        const last = [...a.querySelectorAll('a')].filter((x) => x.getAttribute('aria-label') === 'Admin Settings' || /Admin Settings/.test(x.textContent)).at(-1);
        const lr = last && last.getBoundingClientRect(); const navR = nav ? nav.getBoundingClientRect() : null; const fr = a.querySelector('.sb-footer') ? a.querySelector('.sb-footer').getBoundingClientRect() : null;
        return { width: Math.round(r.width), height: Math.round(r.height), links, navScrolls: nav ? nav.scrollHeight > nav.clientHeight + 1 : null, adminBottom: lr && Math.round(lr.bottom), navBottom: navR && Math.round(navR.bottom), footerTop: fr && Math.round(fr.top), pageScrollX: document.documentElement.scrollWidth - innerWidth } })()`);
      report[`${w}x${h} ${state}`] = m;
      await d.screenshotTo(path.join(out, `sidebar-${state}-${w}x${h}.png`));
      if (state === 'collapsed' && w === 1536) {
        const box = await d.find({ text: 'Tax Audit', exact: true, within: 'aside' });
        if (box) { await d.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y }); await d.sleep(700); await d.screenshotTo(path.join(out, `sidebar-tooltip-${w}x${h}.png`)); await d.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 500 }); }
      }
    }
  }
  fs.writeFileSync(path.join(out, 'metrics.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, (k, v) => (k === 'links' ? `${v.length} links` : v)));
  await d.closeApp(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
