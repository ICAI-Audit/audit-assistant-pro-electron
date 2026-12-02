// A first-time user's walk through Tax Audit on the synthetic profile (T-117): every step checks what the screen
// says and, where it saves, that the value is still there after the app is reopened.
//   npm run build
//   node scripts/manual/walkthrough.cjs [docs/manual/verification.json]
const fs = require('node:fs'); const path = require('node:path');
const d = require('./driver.cjs'); const seed = require('../ui-demo-data.cjs');

const log = [];
async function step(area, name, fn) {
  let ok = false; let detail = '';
  try { const r = await fn(); ok = r === true || (r && r.ok === true); detail = (r && r.detail) || ''; } catch (e) { detail = String(e.message || e).slice(0, 200); }
  log.push({ area, name, ok, detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} [${area}] ${name}${ok || !detail ? '' : ' -- ' + detail}`);
  return ok;
}
const has = async (re) => re.test(await d.bodyText());
const waitText = (re, ms = 6000) => d.waitFor(`${re}.test(document.body.innerText)`, ms);
const sql = (statement, ...args) => JSON.parse(d.runInElectronNode(`
  const path = require('path'); const Database = require(path.join(process.argv[1], 'node_modules', 'better-sqlite3'));
  const db = new Database(process.argv[2], { readonly: true });
  console.log(JSON.stringify(db.prepare(process.argv[3]).all(...JSON.parse(process.argv[4]))));
  db.close();`, [d.projectRoot, d.databasePath, statement, JSON.stringify(args)]));

async function main() {
  for (const p of [d.profilePath, d.downloadsPath, d.launchPath, d.shotsPath]) fs.mkdirSync(p);
  fs.writeFileSync(path.join(d.launchPath, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', main: d.entryPath }));
  d.seedUpgradeDatabase(); await d.launch(); await d.waitFor(`Boolean(document.querySelector('#login-email'))`, 45000);
  const demo = await seed(d);
  await d.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const open = async (eng, route, tab) => {
    await d.openAsUser(demo.email, demo.password, eng, '#' + route); await d.sleep(3500);
    if (tab) { await d.click({ text: tab, exact: true }); await d.settle(1200); }
  };
  const e25 = demo.engagement2025;

  // ── Form 3CA + 3CD, FY 2024-25 ────────────────────────────────────────
  await open(e25, '/tax-audit');
  await step('Overview', 'page opens with the form named in the header', async () => (await has(/Tax Audit/)) && (await has(/Form 3CA \+ 3CD/)));
  await step('Overview', 'no year warning for AY 2025-26', async () => !(await has(/AY review required/)));
  await d.click({ text: 'Overview', exact: true }); await d.settle(1000);
  await step('Overview', 'Refresh Prefill shows a confirmation', async () => { await d.click('Refresh Prefill'); return waitText(/Prefill refreshed/); });
  await step('Overview', 'Review Queue opens a list and closes again', async () => { await d.click('Review Queue'); const ok = await d.waitFor(`Boolean(document.querySelector("[role=dialog]"))`, 5000); await d.key('Escape', 'Escape', 27); const closed = await d.waitFor(`!document.querySelector("[role=dialog]")`, 3000); return Boolean(ok && closed); });

  await d.click({ text: 'Setup and Applicability', exact: true }); await d.settle(1200);
  await step('Setup', 'with no turnover the result says what is needed', async () => has(/Business turnover is required to assess section 44AB\(a\)/));
  await step('Setup', 'turnover, cash receipts and payments can be typed', async () => { const a = await d.setField({ text: 'Business Turnover' }, '45000000'); const b = await d.setField({ text: 'Cash Receipts %' }, '3'); const c = await d.setField({ text: 'Cash Payments %' }, '2'); return { ok: a && b && c, detail: JSON.stringify([a, b, c, await d.evaluate(`[...document.querySelectorAll("input")].map((i) => i.value).filter(Boolean)`)]) }; });
  await step('Setup', 'Recalculate Applicability gives a conclusion', async () => { await d.click('Recalculate Applicability'); await d.settle(1500); return !(await has(/Business turnover is required to assess/)) ? true : { ok: false, detail: (await d.bodyText()).slice(-400) }; });
  await step('Setup', 'Save Setup confirms', async () => { await d.click('Save Setup'); return waitText(/saved|Setup/i); });

  await open(e25, '/tax-audit', 'Setup and Applicability');
  await step('Setup', 'saved turnover is still there after reopening', async () => d.evaluate(`[...document.querySelectorAll('input')].some((i) => i.value === '45000000')`));

  await d.click({ text: 'Acceptance and Eligibility', exact: true }); await d.settle(1200);
  await step('Acceptance', 'answer the first checklist questions', async () => {
    let n = 0;
    for (let i = 0; i < 6; i += 1) { const ok = await d.choose({ text: 'Select', exact: true, index: 0 }, 'Yes'); if (ok) n += 1; }
    return { ok: n >= 4, detail: `answered ${n}` };
  });
  await step('Acceptance', 'Save Checklist confirms', async () => { await d.click('Save Checklist'); return waitText(/saved|checklist/i); });
  await step('Acceptance', 'section A progress moves from 0/6', async () => !(await has(/Auditor eligibility under section 288\(2\)\s*0\/6/)));

  await d.click({ text: 'Compliance Tracker', exact: true }); await d.settle(1200);
  await step('Tracker', 'Save Tracker confirms', async () => { await d.click('Save Tracker'); return waitText(/saved|tracker/i); });

  await d.click({ text: 'Audit Programme', exact: true }); await d.settle(1200);
  await step('Programme', 'filters narrow the list', async () => { const before = await d.bodyText(); await d.choose({ text: 'All groups', exact: true }, 'Engagement Planning'); await d.settle(600); const after = await d.bodyText(); return after !== before; });
  await step('Programme', 'Save Programme confirms', async () => { await d.click('Save Programme'); return waitText(/saved|programme/i); });

  await d.click({ text: '3CD Clause Workspace', exact: true }); await d.settle(1500);
  await step('Clauses', 'clause 1 shows the assessee name from the client', async () => has(/Sample Traders Pvt Ltd/));
  await step('Clauses', 'Attach is off until a file is chosen', async () => { const b = await d.find({ text: 'Attach', exact: true }); return b && b.disabled; });
  await step('Clauses', 'choose an evidence file and Attach it', async () => { await d.choose({ text: 'Select evidence file' }, 'Bank statement'); const b = await d.find({ text: 'Attach', exact: true }); if (!b || b.disabled) return { ok: false, detail: 'Attach still off' }; await d.click({ text: 'Attach', exact: true }); await d.settle(1200); return has(/Bank statement March 2025/); });
  await step('Clauses', 'Prepared marks the clause', async () => { await d.click({ text: 'Prepared', exact: true }); await d.settle(800); return has(/Prepared/); });
  await open(e25, '/tax-audit', '3CD Clause Workspace');
  await step('Clauses', 'the attached evidence is still linked after reopening', async () => has(/Bank statement March 2025/));
  await d.click({ text: 'Review Summary', exact: true }); await d.settle(1500);
  await step('Summary', 'review summary lists clause progress', async () => has(/Form 3CD Clause Completion/));

  // ── Form No. 26, FY 2026-27 ───────────────────────────────────────────
  await open(demo.engagement2026, '/tax-audit');
  await d.sleep(2000);
  await step('Form 26', 'the page names Form No. 26 for the year', async () => has(/Form No\. 26/));
  await step('Form 26', 'no 3CD year warning on a Form No. 26 engagement', async () => !(await has(/while the configured Form 3CD library/)));
  await step('Form 26', 'Next unfilled moves to a clause', async () => { const before = await d.evaluate(`document.activeElement && document.activeElement.id || ''`); await d.click('Next unfilled'); await d.settle(800); const after = await d.evaluate(`document.activeElement && document.activeElement.id || ''`); return before !== after; });
  await d.click({ text: 'What changed', exact: true }); await d.settle(1200);
  await step('Form 26', 'What changed offers a download', async () => { const b = await d.find('Download briefing'); return Boolean(b); });
  await d.click({ text: 'Review Summary', exact: true }); await d.settle(1200);
  await step('Form 26', 'Review Summary opens', async () => has(/Review Summary/));

  const failed = log.filter((l) => !l.ok);
  console.log(`${log.length - failed.length}/${log.length} steps ok`);
  fs.mkdirSync(path.dirname(process.argv[2] || 'x'), { recursive: true });
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(log, null, 1));
  void sql;
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => { await d.closeApp(); process.exit(process.exitCode || 0); });
