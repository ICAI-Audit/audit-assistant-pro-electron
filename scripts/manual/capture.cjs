// Takes the manual's screenshots on the synthetic profile (T-117): 1440x900 at 100%, sidebar open, one dummy client.
//   npm run build
//   node scripts/manual/capture.cjs <outDir> [raw|final] [onlyIds,comma-separated]
// "final" draws the numbered callouts defined in screens.cjs; "raw" draws none (used to read a screen first).
const fs = require('node:fs'); const path = require('node:path');
const d = require('./driver.cjs'); const seed = require('../ui-demo-data.cjs');
const SCREENS = require('./screens.cjs');

const outDir = path.resolve(process.argv[2] || 'docs/screenshots');
const mode = process.argv[3] || 'final';
const only = process.argv[4] ? process.argv[4].split(',') : null;
const report = { missing: [], taken: [] };

/** Fills a few things in so the screens look lived in (dummy figures only). */
async function prepare(demo) {
  const open = async (eng, hash, tab) => { await d.openAsUser(demo.email, demo.password, eng, hash); await d.sleep(3500); if (tab) { await d.click({ text: tab, exact: true }); await d.settle(1200); } };
  const e25 = demo.engagement2025;
  await open(e25, '#/tax-audit', 'Setup and Applicability');
  await d.setField({ text: 'Business Turnover' }, '120000000');
  await d.setField({ text: 'Cash Receipts %' }, '3');
  await d.setField({ text: 'Cash Payments %' }, '2');
  await d.click('Recalculate Applicability'); await d.settle(1200);
  await d.click('Save Setup'); await d.settle(1200);
  await d.click({ text: 'Acceptance and Eligibility', exact: true }); await d.settle(1200);
  for (let i = 0; i < 9; i += 1) await d.choose({ text: 'Select', exact: true, index: 0 }, i === 4 ? 'NA' : 'Yes');
  await d.click('Save Checklist'); await d.settle(1000);
  await d.click({ text: 'Audit Programme', exact: true }); await d.settle(1200);
  await d.click('Save Programme'); await d.settle(1000);
  await d.click({ text: '3CD Clause Workspace', exact: true }); await d.settle(1500);
  await d.choose({ text: 'Select evidence file' }, 'Bank statement');
  await d.click({ text: 'Attach', exact: true }); await d.settle(1000);
  await d.click({ text: 'Prepared', exact: true }); await d.settle(800);
}

async function main() {
  for (const p of [d.profilePath, d.downloadsPath, d.launchPath, d.shotsPath]) fs.mkdirSync(p);
  fs.writeFileSync(path.join(d.launchPath, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', main: d.entryPath }));
  d.seedUpgradeDatabase(); await d.launch(); await d.waitFor(`Boolean(document.querySelector('#login-email'))`, 45000);
  const demo = await seed(d);
  await d.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1.5, mobile: false });
  await prepare(demo);
  let current = null;
  for (const s of SCREENS) {
    if (only && !only.includes(s.id)) continue;
    const eng = s.engagement === '2026' ? demo.engagement2026 : demo.engagement2025;
    if (current !== eng.id || s.fresh) { await d.openAsUser(demo.email, demo.password, eng, '#/'); current = eng.id; }
    await d.goto('#/__x'); await d.goto('#' + s.route); await d.sleep(s.wait || 3000);
    if (s.tab) { await d.click({ text: s.tab, exact: true }); await d.settle(1300); }
    if (s.view) { await d.click({ text: s.view, exact: true }); await d.settle(1300); }
    if (s.prep) await s.prep(d);
    let missing = [];
    if (mode === 'final' && s.callouts) {
      missing = await d.addCallouts(s.callouts.map((c, i) => ({ n: i + 1, spec: c.spec })));
      if (missing.length) report.missing.push({ id: s.id, missing: missing.map((m) => `${m.n}:${JSON.stringify(m.spec)}`) });
    }
    const file = path.join(outDir, `${s.id}.png`);
    const ok = await d.screenshotTo(file);
    await d.clearCallouts();
    report.taken.push({ id: s.id, ok });
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${s.id}${missing.length ? '  (callouts not found: ' + missing.map((m) => m.n).join(',') + ')' : ''}`);
    if (s.after) await s.after(d);
  }
  fs.writeFileSync(path.join(outDir, '_report.json'), JSON.stringify(report, null, 1));
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => { await d.closeApp(); process.exit(process.exitCode || 0); });
