// Interactive exploration helper (T-117): node scripts/manual/explore.cjs <engagement 2025|2026> <route> [tab] [outPng]
// Opens the synthetic app on a screen and prints its visible text, so the walkthrough steps can be written.
const fs = require('node:fs'); const path = require('node:path');
const d = require('./driver.cjs'); const seed = require('../ui-demo-data.cjs');
(async () => {
  const [year, route, tab, png] = process.argv.slice(2);
  for (const p of [d.profilePath, d.downloadsPath, d.launchPath, d.shotsPath]) fs.mkdirSync(p);
  fs.writeFileSync(path.join(d.launchPath, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', main: d.entryPath }));
  d.seedUpgradeDatabase(); await d.launch(); await d.waitFor(`Boolean(document.querySelector('#login-email'))`, 45000);
  const demo = await seed(d);
  await d.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await d.openAsUser(demo.email, demo.password, year === '2026' ? demo.engagement2026 : demo.engagement2025, '#/' + route.replace(/^.*[\/:](?=[^\/:]*$)/, ''));
  await d.sleep(4000);
  if (tab) { await d.click({ text: tab, exact: true }); await d.settle(1500); }
  console.log((await d.bodyText()).slice(0, 6000));
  if (png) await d.screenshotTo(png);
  await d.closeApp(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
