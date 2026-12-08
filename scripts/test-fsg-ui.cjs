// T-019 end-to-end check of Financial Statement Review in the real application.
//
//   npm run test:fsg-ui     (builds the renderer, then runs this file with Node)
//
// 1. Seeds a throw-away profile with a database built from the schema files
//    committed at HEAD (an "upgrade" database, including the legacy
//    schedule_iii_config / tb_new_* tables and one existing client).
// 2. Launches the production main process (electron/main.cjs) on that profile
//    through scripts/fsg-electron-entry.cjs and drives the real renderer over
//    the Chrome DevTools Protocol, with synthetic users and data only.
// 3. Checks start-up, the new tab, a trial balance -> mapping -> statements
//    flow, the old route, other VERA screens, then restarts the app and checks
//    the data persisted. Finally inspects the database file.
// Screenshots are written to the runtime folder printed at the end.

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const electronPath = require('electron');
const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'icai-vera-fsg-ui-'));
const profilePath = path.join(runtimeRoot, 'user-data');
const downloadsPath = path.join(runtimeRoot, 'downloads');
const launchPath = path.join(runtimeRoot, 'electron-app');
const shotsPath = path.join(runtimeRoot, 'screenshots');
const databasePath = path.join(profilePath, 'audit_assistant.db');
const entryPath = path.join(__dirname, 'fsg-electron-entry.cjs');

const results = [];
function check(name, condition, detail) {
  results.push({ name, pass: Boolean(condition) });
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${name}${condition || detail === undefined ? '' : ` -- ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── Database helpers (Electron as Node: better-sqlite3 is built for Electron) ─
function runInElectronNode(code, args = []) {
  const result = spawnSync(electronPath, ['-e', code, ...args], {
    cwd: projectRoot,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(`Electron-as-Node script failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

function seedUpgradeDatabase() {
  const files = ['01_core_tables.sql', '02_audit_workflow_tables.sql', '03_audit_program_tables.sql', '04_audit_report_tables.sql',
    '05_trial_balance_tables.sql', '06_going_concern_tables.sql', '07_rule_engine_tables.sql', '08_template_system_tables.sql',
    '09_tax_audit_tables.sql']
  const dir = path.join(runtimeRoot, 'head-schema');
  fs.mkdirSync(dir);
  for (const file of files) {
    const sql = spawnSync('git', ['show', `HEAD:sqlite/schema/${file}`], { cwd: projectRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    // 06 and 07 were retired from the schema by the T-118 fix register; a file HEAD no longer has is left out of the seed.
    if (sql.status !== 0 && /does not exist in/.test(sql.stderr)) continue;
    if (sql.status !== 0) throw new Error(`git show failed for ${file}: ${sql.stderr}`);
    fs.writeFileSync(path.join(dir, file), sql.stdout);
  }
  runInElectronNode(`
    const path = require('path'); const fs = require('fs');
    const Database = require(path.join(process.argv[1], 'node_modules', 'better-sqlite3'));
    const db = new Database(process.argv[2]);
    db.pragma('foreign_keys = ON');
    for (const f of fs.readdirSync(process.argv[3]).sort()) db.exec(fs.readFileSync(path.join(process.argv[3], f), 'utf8'));
    // The legacy tables no longer exist in HEAD's schema, so recreate empty stand-ins of an older install.
    db.exec(\`
      CREATE TABLE schedule_iii_config (id TEXT PRIMARY KEY, engagement_id TEXT);
      CREATE TABLE tb_new_entity_info (id TEXT PRIMARY KEY, engagement_id TEXT);
      CREATE TABLE tb_new_ledgers (id TEXT PRIMARY KEY, entity_info_id TEXT REFERENCES tb_new_entity_info(id));
      CREATE TABLE tb_new_stock_items (id TEXT PRIMARY KEY, entity_info_id TEXT REFERENCES tb_new_entity_info(id));
      CREATE TABLE tb_new_classification_mappings (id TEXT PRIMARY KEY, entity_info_id TEXT REFERENCES tb_new_entity_info(id));
      CREATE TABLE tb_new_sessions (id TEXT PRIMARY KEY, engagement_id TEXT);
    \`);
    // HEAD's schema already includes firm_settings.place (T-023), so remove it to
    // reproduce a pre-T-023 install; start-up must back up and re-add it (T-034).
    db.exec('ALTER TABLE firm_settings DROP COLUMN place');
    db.prepare("INSERT INTO clients (id, name, constitution) VALUES ('existing-client', 'Existing Client Before Upgrade', 'company')").run();
    db.close();
  `, [projectRoot, databasePath, dir]);
}

function inspectDatabase() {
  return JSON.parse(runInElectronNode(`
    const path = require('path');
    const Database = require(path.join(process.argv[1], 'node_modules', 'better-sqlite3'));
    const db = new Database(process.argv[2], { readonly: true });
    const has = (t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t));
    const out = {
      legacyTables: ['schedule_iii_config','tb_new_entity_info','tb_new_ledgers','tb_new_stock_items','tb_new_classification_mappings','tb_new_sessions'].filter(has),
      sharedTables: ['trial_balance_lines','engagement_trial_balance_header','engagement_trial_balance_lines'].filter(has),
      existingClient: Boolean(db.prepare("SELECT 1 FROM clients WHERE id='existing-client'").get()),
      fsgTables: db.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name IN ('entities','entity_periods','trial_balances','tb_rows','mapped_tb','level_format')").get().c,
      tbRows: has('tb_rows') ? db.prepare('SELECT COUNT(*) c FROM tb_rows').get().c : -1,
      mappedRows: has('mapped_tb') ? db.prepare('SELECT COUNT(*) c FROM mapped_tb').get().c : -1,
      fk: db.prepare('PRAGMA foreign_key_check').all().length,
      integrity: db.prepare('PRAGMA integrity_check').get().integrity_check,
    };
    db.close();
    console.log(JSON.stringify(out));
  `, [projectRoot, databasePath]));
}

// ── Electron + CDP plumbing (as in scripts/test-t003-authorization.cjs) ─────
let child; let socket; let nextId = 0; const pending = new Map(); let stdout = ''; let stderr = '';
const rendererErrors = [];

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}
function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } }); }).on('error', reject);
  });
}
async function launch() {
  const port = await freePort();
  stdout = ''; stderr = '';
  // Electron treats ELECTRON_RUN_AS_NODE as set even when empty: remove it.
  const env = { ...process.env, NODE_ENV: 'production', FSG_TEST_PROJECT_ROOT: projectRoot, FSG_TEST_USER_DATA: profilePath, FSG_TEST_DOWNLOADS: downloadsPath };
  delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(electronPath, ['--disable-gpu', `--remote-debugging-port=${port}`, launchPath], {
    cwd: projectRoot,
    windowsHide: true,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', (c) => { stdout += c; }); child.stderr.on('data', (c) => { stderr += c; });
  const end = Date.now() + 45000;
  let page;
  while (!page && Date.now() < end) {
    try { page = (await getJson(`http://127.0.0.1:${port}/json/list`)).find((t) => t.type === 'page' && t.webSocketDebuggerUrl); } catch { /* not yet */ }
    if (!page) await sleep(200);
  }
  if (!page) throw new Error(`No renderer page. stdout=${stdout}\nstderr=${stderr}`);
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.addEventListener('open', () => { socket = ws; resolve(); });
    ws.addEventListener('close', () => {
      for (const p of pending.values()) p.reject(new Error('CDP connection closed'));
      pending.clear();
    });
    ws.addEventListener('error', () => reject(new Error('CDP connection failed')), { once: true });
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
      if (msg.method === 'Runtime.exceptionThrown') {
        rendererErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        rendererErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 1500));
      }
    });
  });
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  // The page behaves as focused even when another window (VS Code, a dev copy of the app) is in front: without
  // this, Chromium fires no blur event and a typed Reason of Variance is never saved in an unfocused test window.
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await waitFor('Boolean(globalThis.electronAPI)', 20000, 'electronAPI');
}
function cdp(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expression, timeoutMs = 20000, label = expression) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    try { last = await evaluate(expression); if (last) return last; } catch (e) { last = e.message; }
    await sleep(250);
  }
  return false;
}
// A screenshot of the hidden test window can wait for a frame that never comes (the page stopped repainting); it is
// evidence, not a check, so after 15 s it is skipped and noted instead of hanging the whole run.
async function screenshot(name) {
  const r = await Promise.race([cdp('Page.captureScreenshot', { format: 'png' }), sleep(15000).then(() => null)]);
  if (!r?.data) { console.log(`note screenshot ${name} skipped: no frame within 15 s`); return; }
  fs.writeFileSync(path.join(shotsPath, `${name}.png`), Buffer.from(r.data, 'base64'));
}
async function closeApp() {
  // Browser.close may never answer: the connection closes as the app exits.
  try { socket.send(JSON.stringify({ id: ++nextId, method: 'Browser.close', params: {} })); } catch { /* closed */ }
  const end = Date.now() + 15000;
  while (child && child.exitCode === null && Date.now() < end) await sleep(100);
  if (child && child.exitCode === null) child.kill();
}
const bodyText = () => evaluate('document.body.innerText');
const fsg = (channel, ...args) => evaluate(`globalThis.electronAPI.fsg.invoke(${JSON.stringify(`fsg:${channel}`)}, ...${JSON.stringify(args)})`);
async function goto(hash) {
  await evaluate(`(location.hash = ${JSON.stringify(hash)}, true)`);
  await sleep(1500);
}
// VERA signs out whenever the renderer loads (AuthContext), so a screen is
// opened by reloading, signing in through the real login form, then routing.
// The saved engagement is restored by EngagementContext when the user signs in.
async function openAsUser(email, password, engagement, hash) {
  // Just after a relaunch the window can still be on its blank start page, where localStorage is denied.
  await waitFor(`(() => { try { return /^(http|file|app)/.test(location.protocol) && !!localStorage } catch (_) { return false } })()`, 30000, 'app page loaded');
  await evaluate(`(localStorage.setItem('auditpro_current_engagement', ${JSON.stringify(JSON.stringify(engagement))}), location.hash = '#/auth', location.reload(), true)`);
  await sleep(2000);
  await waitFor(`Boolean(document.querySelector('#login-email'))`, 30000);
  await evaluate(`(() => {
    const set = (el, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set(document.querySelector('#login-email'), ${JSON.stringify(email)});
    set(document.querySelector('#login-password'), ${JSON.stringify(password)});
    document.querySelector('#login-email').closest('form').requestSubmit();
    return true;
  })()`);
  const signedIn = await waitFor(`!location.hash.includes('/auth')`, 20000);
  await sleep(1000);
  await evaluate(`(location.hash = ${JSON.stringify(hash)}, true)`);
  await sleep(1500);
  return signedIn;
}

// T-088: tabs and menu items show full names (Balance Sheet, Trial Balance, ...) and carry their key in data-key;
// a key is matched first, then the visible text.
async function clickFsgButton(label) {
  return evaluate(`(() => { const all = [...document.querySelectorAll('.fsg-root button')]; const b = all.find((x) => x.dataset.key === ${JSON.stringify(label)}) || all.find((x) => x.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(label)}); if (b) { b.click(); return true } return false })()`);
}

async function setInputValue(selector, value) {
  await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(250);
}

const firmPlace = () => evaluate(`globalThis.electronAPI.sqliteQuery({table:'firm_settings',action:'select',columns:'*'}).then(r => r.data?.[0]?.place)`);

async function openSigningDialog() {
  await waitFor(`(() => {
    const b = [...document.querySelectorAll('.fsg-root button')].find(x => x.textContent.trim() === 'Download Excel (.xlsx)');
    return b && !b.disabled;
  })()`);
  await clickFsgButton('Download Excel (.xlsx)');
  return waitFor(`Boolean(document.querySelector('#fsg-signing-place'))`);
}

// ── Test flow ───────────────────────────────────────────────────────────────
async function main() {
  fs.mkdirSync(profilePath); fs.mkdirSync(downloadsPath); fs.mkdirSync(launchPath); fs.mkdirSync(shotsPath);
  fs.writeFileSync(path.join(launchPath, 'package.json'), JSON.stringify({ name: 'icai-vera-fsg-ui-harness', version: '1.0.0', main: entryPath }));
  seedUpgradeDatabase();

  // ── First launch: upgrade an existing database ──────────────────────────
  await launch();
  // The application signs out while it starts (AuthContext) and shows the login form when that is done.
  // Signing up before then lost the session to that sign-out ("Authentication required").
  check('login screen shown after start-up', await waitFor(`Boolean(document.querySelector('#login-email'))`, 45000));
  check('start-up applied the schema without errors', !/Error in 10_fsg_tables\.sql|Database Initialization Error/.test(stdout), stdout.split('\n').filter((l) => /Error|❌/.test(l)).join(' | '))
  check('Financial Statement Review module started', /\[FSG\] Financial Statement Review ready: \d+ channels/.test(stdout), stdout.slice(-2000));
  check('empty legacy tables were removed after a backup', /Legacy trial balance tables removed/.test(stdout));
  const backups = fs.existsSync(path.join(profilePath, 'backups')) ? fs.readdirSync(path.join(profilePath, 'backups')) : [];
  check('database backup written before the legacy-table removal', backups.some((f) => f.startsWith('audit_assistant-before-T019-legacy-tb-cleanup-')), backups);
  check('existing database receives a backup before the firm Place upgrade', backups.some((f) => f.startsWith('audit_assistant-before-T023-firm-place-')), backups);

  const password = 'Synthetic-FSG-Password-Not-For-Use';
  const signup = await evaluate(`globalThis.electronAPI.sqliteAuth(${JSON.stringify({ action: 'signup', email: 'fsg-admin@example.invalid', password, fullName: 'Synthetic FSG Admin' })})`);
  check('synthetic admin signed up', !signup.error && signup.data.role === 'admin', signup);
  const insert = async (table, data) => {
    const r = await evaluate(`globalThis.electronAPI.sqliteQuery(${JSON.stringify({ table, action: 'insert', data })})`);
    if (r.error) throw new Error(`${table}: ${r.error.message}`);
    return r.data[0];
  };
  const client = await insert('clients', { name: 'Synthetic Manufacturing Private Limited', constitution: 'company', pan: 'AAACS1234A', cin: 'U12345KA2020PTC000001', address: '1 Example Road, Bengaluru' });
  await insert('firm_settings', { firm_name: 'Synthetic Auditor Firm', firm_registration_no: '123456W', place: 'Kolkata' });
  await insert('partners', { name: 'Settings Partner T088', membership_number: '987654', pan: 'AAAPS1234A', is_active: 1 });
  const engagement = await insert('engagements', { name: 'Statutory audit FY 2024-25', client_id: client.id, client_name: client.name, financial_year: '2024-25', engagement_type: 'statutory', created_by: signup.data.user_id });

  const signedIn = await openAsUser('fsg-admin@example.invalid', password, engagement, '#/financial-statement-review');
  check('signed in through the login screen', signedIn);
  const t149People = [
    { kind: 'director', name: 'Synthetic Director A T149', designation: 'Managing Director', din: '01234567', signs_accounts: true, effectiveUntil: null, subjectId: 'director-t149-a' },
    { kind: 'director', name: 'Synthetic Director B T149', designation: 'Director', din: '01234568', signs_accounts: true, effectiveUntil: null, subjectId: 'director-t149-b' },
    { kind: 'director', name: 'Former Director T149', designation: 'Director', din: '01234569', signs_accounts: true, effectiveUntil: '2025-01-01', subjectId: 'director-t149-former' },
  ];
  const t149SeededPeople = await evaluate(`Promise.all(${JSON.stringify(t149People)}.map(p => globalThis.electronAPI.permanentFile.request({
    action: 'addHistory', clientId: ${JSON.stringify(client.id)},
    entry: { kind: p.kind, subjectId: p.subjectId, effectiveFrom: '2024-01-01', effectiveUntil: p.effectiveUntil,
      attributes: { name: p.name, designation: p.designation, din: p.din, signs_accounts: p.signs_accounts } }
  })))`);
  check('T-149 synthetic client register directors are available to FSR', t149SeededPeople.every(r => r?.success), t149SeededPeople);
  await goto('#/settings?section=firm-profile');
  await waitFor(`document.querySelector('#admin-firm-place')?.value === 'Kolkata'`);
  await setInputValue('#admin-firm-place', 'Bengaluru');
  await evaluate(`([...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Firm Settings').click(), true)`);
  await waitFor(`globalThis.electronAPI.sqliteQuery({table:'firm_settings',action:'select',columns:'*'}).then(r => r.data?.[0]?.place === 'Bengaluru')`);
  check('Settings saves the firm Place', await firmPlace() === 'Bengaluru');
  await goto('#/__x'); await goto('#/admin/settings');
  await waitFor(`document.querySelector('#admin-firm-place')?.value === 'Bengaluru'`);
  check('the old Admin Settings address opens the same firm Place', await evaluate(`document.querySelector('#admin-firm-place')?.value === 'Bengaluru'`));
  await setInputValue('#admin-firm-place', 'Chennai');
  await evaluate(`([...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Firm Settings').click(), true)`);
  await waitFor(`globalThis.electronAPI.sqliteQuery({table:'firm_settings',action:'select',columns:'*'}).then(r => r.data?.[0]?.place === 'Chennai')`);
  check('the saved firm Place is the shared one', await firmPlace() === 'Chennai');
  await evaluate(`(localStorage.setItem('fsg.signPlace', 'Siliguri'), true)`);
  await goto('#/financial-statement-review');
  const opened = await waitFor(`document.querySelector('.fsg-root') && document.body.innerText.includes('Statutory audit FY 2024-25') && document.body.innerText.includes('Review Financials')`, 30000);
  await screenshot('01-financial-statement-review-opened');
  check('Financial Statement Review tab opens for the engagement', opened, (await bodyText()).slice(0, 800));
  if (!opened) {
    console.log(`  location: ${await evaluate('location.href')}; html length: ${await evaluate('document.getElementById("root")?.innerHTML.length')}`);
    for (const e of rendererErrors.slice(0, 10)) console.log(`  renderer error: ${String(e).split('\n').slice(0, 6).join(' | ')}`);
  }
  const sidebar = await evaluate(`[...document.querySelectorAll('nav a, aside a')].map((a) => a.textContent.trim()).filter(Boolean)`);
  const idxExec = sidebar.indexOf('Audit Execution');
  const idxFsr = sidebar.indexOf('Financial Statement Review');
  check('sidebar shows Financial Statement Review right after Audit Execution', idxExec >= 0 && idxFsr === idxExec + 1 && !sidebar.includes('Financial Review'), sidebar);

  // Trial balance -> mapping -> statements through the same bridge the screens use
  const ctx = await fsg('context:open', engagement.id);
  check('engagement context opened', ctx.ok && ctx.result.entity.name === client.name, ctx);
  const entityId = ctx.result.entity.id;
  const periodId = ctx.result.entityPeriodId;
  const ledger = (name, parent, primary, closing) => ({ period: name === 'ABC Traders' ? '' : '2024-25', name, opening_balance: 0, debit: closing < 0 ? -closing : 0, credit: closing > 0 ? closing : 0, closing_balance: closing, parent, group_parent: primary, group_parent_1: primary });
  const up = await fsg('tb:uploadRealBooks', { entityId, entityPeriodId: periodId, period: '2024-04-01 To 2025-03-31', fileName: 'synthetic-tb.xlsx', tbRows: [
    ledger('Equity Share Capital', 'Capital Account', 'Capital Account', 500000),
    ledger('Plant and Machinery', 'Fixed Assets', 'Fixed Assets', -300000),
    ledger('Cash', 'Cash-in-Hand', 'Current Assets', -90000),
    ledger('ABC Traders', 'Sundry Debtors', 'Current Assets', -160000),
    ledger('XYZ Suppliers', 'Sundry Creditors', 'Current Liabilities', 70000),
    ledger('Sales', 'Sales Accounts', 'Sales Accounts', 400000),
    ledger('Purchases', 'Purchase Accounts', 'Purchase Accounts', -250000),
    ledger('Office Rent', 'Indirect Expenses', 'Indirect Expenses', -60000),
    ledger('Salaries', 'Indirect Expenses', 'Indirect Expenses', -110000),
  ] });
  check('trial balance uploaded', up.ok && up.result.rowCount === 9, up);
  const ruleSets = await fsg('mapping:ruleSets', entityId);
  const rs = ruleSets.ok ? (ruleSets.result.find((r) => r.is_default) || ruleSets.result[0]) : null;
  const run = await fsg('mappedTB:run', up.result.tb.id, rs && rs.id, {});
  check('mapping engine ran', run.ok, run);

  await openAsUser('fsg-admin@example.invalid', password, engagement, '#/financial-statement-review');
  await waitFor(`document.querySelector('.fsg-root') && document.body.innerText.includes('Review Financials')`, 30000);
  await sleep(1500);
  // T-036: the Dep menu lists only Dep (Books) and Dep (Income Tax).
  const openDepMenu = () => evaluate(`(document.querySelector('.fsg-root [role=tablist] > button[data-key="Dep"]')?.click(), true)`);
  await openDepMenu();
  const depItems = () => evaluate(`[...document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]')].map(x => x.dataset.key || x.textContent.replace(/\\s+/g, ' ').trim())`);
  await waitFor(`document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]').length > 0`, 5000);
  const depMenu = await depItems();
  check('T-036 Dep menu shows only Dep (Books) and Dep (Income Tax)', JSON.stringify(depMenu) === JSON.stringify(['Dep (Books)', 'Dep (Income Tax)']), depMenu);
  for (const item of ['Dep (Books)', 'Dep (Income Tax)']) {
    if (!(await depItems()).length) await openDepMenu();
    await waitFor(`document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]').length > 0`, 5000);
    await evaluate(`([...document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]')].find(x => x.dataset.key === ${JSON.stringify(item)})?.click(), true)`);
    await sleep(800);
    check(`T-036 ${item} screen opens without an error`, await evaluate(`!/Something went wrong|coming soon/i.test(document.querySelector('.fsg-root')?.innerText || '') && /depreciation|block|asset/i.test(document.querySelector('.fsg-root')?.innerText || '')`));
  }
  // T-038: General Notes is shown as Policy (Ctrl+Shift+O) and Features has no PPE.
  const topLabels = await evaluate(`[...document.querySelectorAll('.fsg-root [role=tablist] > button, .fsg-root nav button')].map(b => b.textContent.replace(/[\\u25b4\\u25be\\s]+/g, ' ').trim())`);
  check('T-038 the menu shows A/c Policy instead of General Notes (T-057)', topLabels.includes('A/c Policy') && !topLabels.includes('General Notes'), topLabels);
  await evaluate(`([...document.querySelectorAll('.fsg-root button')].find(x => x.textContent.replace(/[\\u25b4\\u25be\\s]+/g, ' ').trim() === 'Features')?.click(), true)`);
  await waitFor(`document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]').length > 0`, 5000);
  const featureItems = await evaluate(`[...document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]')].map(x => x.textContent.replace(/[\\u25b4\\u25be\\u25b8\\u203a\\s]+/g, ' ').trim())`);
  check('T-038 the Features menu no longer lists PPE', featureItems.length > 0 && !featureItems.some(t => /^PPE\\b/.test(t)), featureItems);
  // T-045: renamed and reordered menu bar; the reconciliation is Features > Reco.
  // T-088 (owner, 27 Nov 2026): no Master tab (its page opens from the Auditee button in the top bar); tabs carry their key
  // in data-key while showing full names.
  const T045_ORDER = ['TB', 'Inventory', 'Mapping', 'Dep', 'BS', 'PL', 'CFS', 'Notes', 'A/c Policy', 'Annex', 'Features', 'Check Control', 'Review Financials'];
  const tabLabels = await evaluate(`[...document.querySelectorAll('.fsg-root [role=tablist] > button')].map(b => b.dataset.key)`);
  check('T-045 the menu bar reads TB > Inventory > ... > Annex > Features > Check Control > Review Financials', JSON.stringify(tabLabels) === JSON.stringify(T045_ORDER), tabLabels);
  check('T-045 every menu fits on screen at 1280 px wide or more, even with the VERA sidebar open', await evaluate(`(() => { const n = document.querySelector('.fsg-root [role=tablist]'); return window.innerWidth < 1280 || n.scrollWidth <= n.clientWidth + 1 })()`),
    await evaluate(`(() => { const n = document.querySelector('.fsg-root [role=tablist]'); return { scroll: n.scrollWidth, client: n.clientWidth, window: window.innerWidth } })()`));
  check('T-045 the Features menu lists Reco', featureItems.includes('Reco'), featureItems);
  await evaluate(`([...document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]')].find(x => x.textContent.trim() === 'Reco')?.click(), true)`);
  check('T-045 Features > Reco opens the Trade Payables / Receivables reconciliation', await waitFor(`/Reconciliation — Trade Payables and Trade Receivables/.test(document.querySelector('.fsg-root')?.innerText || '') && !/Detailed Annexures by Note/i.test(document.querySelector('.fsg-root').innerText)`, 15000));
  await screenshot('02a-reco');
  await evaluate(`(document.activeElement?.blur?.(), document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true)`);
  await sleep(300);
  // T-049: Features > Ratio has three screens; Form 3CD is shown as Form 26 (Old Name - 3CD).
  const RATIO_ITEMS = ['Form 26 (Old Name - 3CD)', 'Company Additional Disclosure Ratio', 'Analytical Ratios'];
  const RATIO_HEADS = [/Form 26 \(Old Name - 3CD\) : Details regarding turnover/, /Company Additional Disclosure Ratio/, /Analytical Ratios[\s\S]*Liquidity ratios[\s\S]*Profitability ratios/];
  const subItems = `[...document.querySelectorAll('.fsg-root [role=menu] [role=menu] [role=menuitem]')].map(x => x.textContent.replace(/\\s+/g, ' ').trim())`;
  const key = (k, mods = {}) => evaluate(`(document.activeElement?.blur?.(), document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, code: ${JSON.stringify('Key' + k.toUpperCase())}, bubbles: true, cancelable: true, ctrlKey: ${!!mods.ctrl}, shiftKey: ${!!mods.shift} })), true)`);
  const openRatioMenu = async () => {
    await key('U', { ctrl: true, shift: true });          // Features
    await waitFor(`document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]').length > 0`, 5000);
    await sleep(150);
    await key('r');                                       // Ratio
    return waitFor(`document.querySelectorAll('.fsg-root [role=menu] [role=menu] [role=menuitem]').length > 0`, 5000);
  };
  await openRatioMenu();
  const ratioItems = await evaluate(subItems);
  check('T-054 the Ratio submenu is fully on screen', await evaluate(`(() => { const m = document.querySelector('.fsg-root [role=menu] [role=menu]'); if (!m) return false; const r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth })()`),
    await evaluate(`(() => { const m = document.querySelector('.fsg-root [role=menu] [role=menu]'); const r = m && m.getBoundingClientRect(); return r ? { left: r.left, right: r.right, window: window.innerWidth, flip: m.dataset.flip } : null })()`));
  check('T-049 Features > Ratio lists Form 26 (Old Name - 3CD), Company Additional Disclosure Ratio and Analytical Ratios', JSON.stringify(ratioItems) === JSON.stringify(RATIO_ITEMS),
    { ratioItems, menu: await evaluate(`[...document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]')].map(x => x.textContent + '|' + x.getAttribute('aria-expanded'))`) });
  for (let i = 0; i < RATIO_ITEMS.length; i++) {
    if (i > 0) await openRatioMenu();
    await key(['f', 'c', 'a'][i]);
    check(`T-049 Ratio > ${RATIO_ITEMS[i]} opens`, await waitFor(`${RATIO_HEADS[i]}.test(document.querySelector('.fsg-root')?.innerText || '') && !/Something went wrong/i.test(document.querySelector('.fsg-root').innerText)`, 15000),
      (await evaluate(`document.querySelector('.fsg-root')?.innerText || ''`)).slice(0, 600));
    if (i === 2) await screenshot('02b-analytical-ratios');
  }
  check('T-049 the Form 3CD name is no longer shown', await evaluate(`!/Form 3CD/.test(document.querySelector('.fsg-root')?.innerText || '')`) && !ratioItems.some(x => /^Form 3CD/.test(x)));
  // T-048: Variance Analysis adds Amount / % / Reason of Variance after the Previous Year column.
  const changeHeads = `['Amount of Variance', '% of Variance', 'Reason of Variance'].every(h => [...document.querySelectorAll('.fsg-root th')].some(t => t.textContent.trim() === h))`;
  const analyseChange = async (screen, reasonText) => {
    await evaluate(`(document.querySelector('.fsg-root [data-testid=analyse-change]')?.click(), true)`);
    check(`T-048 ${screen}: Variance Analysis shows the three change columns`, await waitFor(changeHeads, 10000));
    check(`T-048 ${screen}: the change columns come right after the Previous Year column`, await evaluate(`(() => { const r = [...document.querySelectorAll('.fsg-root thead tr')].find(tr => [...tr.children].some(t => t.textContent.trim() === 'Amount of Variance')); const cells = [...r.children].map(t => t.textContent.trim()); const i = cells.indexOf('Amount of Variance'); return i > 0 && cells[i - 1].endsWith('31-Mar-24') && cells[i + 1] === '% of Variance' && cells[i + 2] === 'Reason of Variance' })()`));
    check(`T-050 ${screen}: every column heading of that row sits on the bottom line`, await evaluate(`(() => { const r = [...document.querySelectorAll('.fsg-root thead tr')].find(tr => [...tr.children].some(t => t.textContent.trim() === 'Amount of Variance')); return [...r.children].every(t => getComputedStyle(t).verticalAlign === 'bottom') })()`));
    check(`T-048 ${screen}: amounts and percentages are filled in`, await evaluate(`[...document.querySelectorAll('.fsg-root td.fsg-change-col')].some(td => /%$|N\\.A\\./.test(td.textContent.trim()))`));
    const box = `document.querySelector('.fsg-root td.fsg-change-col input[type=text]')`;
    const key = await evaluate(`${box}?.getAttribute('aria-label') || ''`);
    await evaluate(`(() => { const i = ${box}; i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(reasonText)}); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); return true })()`);
    // Wait until the reason is in the database (a fixed 1.2 s pause raced the save on a busy machine), then hide / show.
    const savedKey = String(key).replace(/^Reason of variance: /, '');
    check(`T-048 ${screen}: the typed reason reaches the database`, await waitFor(`(async () => { const r = await window.electronAPI.fsg.invoke('fsg:remarks:listByTB', 1); return !!r?.ok && (r.result || []).some(x => /_change$/.test(x.scope) && x.scope_key === ${JSON.stringify(savedKey)} && x.remark === ${JSON.stringify(reasonText)}) })()`, 15000), savedKey);
    await sleep(300);
    await evaluate(`(document.querySelector('.fsg-root [data-testid=analyse-change]')?.click(), true)`);
    check(`T-048 ${screen}: Variance Analysis again hides the columns`, await waitFor(`!(${changeHeads})`, 5000));
    await evaluate(`(document.querySelector('.fsg-root [data-testid=analyse-change]')?.click(), true)`);
    await waitFor(changeHeads, 10000);
    check(`T-048 ${screen}: the typed reason is saved and shown again`, await waitFor(`[...document.querySelectorAll('.fsg-root td.fsg-change-col input[type=text]')].some(i => i.getAttribute('aria-label') === ${JSON.stringify(key)} && i.value === ${JSON.stringify(reasonText)})`, 10000), key);
    await screenshot(`03x-analyse-change-${screen.toLowerCase()}`);
    await evaluate(`(document.querySelector('.fsg-root [data-testid=analyse-change]')?.click(), true)`);
    await waitFor(`!(${changeHeads})`, 5000);
  };
  check('BS tab can be opened', await clickFsgButton('BS'));
  const bs = await waitFor(`/Balance Sheet/i.test(document.querySelector('.fsg-root')?.innerText || '') && /Share capital|Shareholders/i.test(document.querySelector('.fsg-root').innerText)`, 30000);
  check('T-027 Balance Sheet columns show reporting dates', await waitFor(`[...document.querySelectorAll('th')].some(t=>t.textContent.trim()==='As at 31-Mar-25') && [...document.querySelectorAll('th')].some(t=>t.textContent.trim()==='As at 31-Mar-24')`));
  check('T-091 the Balance Sheet title and columns share DD-Mmm-YY dates', await evaluate(`/BALANCE SHEET AS AT 31-MAR-25/i.test(document.querySelector('.fsg-root h2')?.textContent || '') && ![...document.querySelectorAll('.fsg-root th')].some(t=>/31 March/.test(t.textContent))`));
  await screenshot('02-balance-sheet');
  check('Balance Sheet renders mapped figures', bs, (await evaluate(`document.querySelector('.fsg-root')?.innerText || ''`)).slice(0, 1200));
  await analyseChange('BS', 'Capital infusion of Rs 5 lakh in FY 2024-25');
  check(`T-050 ${'BS'}: the toolbar is one line with every button in view`, await evaluate(`(() => { const t = document.querySelector('.fsg-root .fsg-stmt-toolbar'); const r = t && t.getBoundingClientRect(); return !!t && t.scrollWidth <= t.clientWidth + 1 && r.height < 48 && [...t.querySelectorAll('button, select')].every(b => { const x = b.getBoundingClientRect(); return x.height <= 32 && x.left >= r.left - 1 && x.right <= r.right + 1 }) })()`),
    await evaluate(`(() => { const t = document.querySelector('.fsg-root .fsg-stmt-toolbar'); return t ? { scroll: t.scrollWidth, client: t.clientWidth, height: t.getBoundingClientRect().height, window: window.innerWidth } : null })()`));
  check('T-060 BS: the toolbar no longer repeats "Balance Sheet" (the statement heading says it)', await evaluate(`!document.querySelector('.fsg-root .fsg-stmt-title') && !/^(Balance Sheet|Profit & Loss|Cash Flow Statement)/.test((document.querySelector('.fsg-root .fsg-stmt-toolbar')?.innerText || '').trim())`));
  check('T-056 BS: both grand totals read TOTAL', await evaluate(`(() => { const t = [...document.querySelectorAll('.fsg-root tfoot td')].map(td => td.textContent.trim()); return t.filter(x => x === 'TOTAL').length >= 2 && !t.some(x => /^TOTAL (EQUITY|ASSETS)/.test(x)) })()`));
  check('T-050 BS: (i)-(iv) under (a) sit one step right, inside Particulars', await evaluate(`[...document.querySelectorAll('.fsg-root td')].some(td => /^i\\s*Tangible assets/.test(td.textContent.trim()) && td.querySelector('span.inline-block'))`));
  check('PL tab can be opened', await clickFsgButton('PL'));
  const pl = await waitFor(`/Profit/i.test(document.querySelector('.fsg-root')?.innerText || '') && /Revenue from operations/i.test(document.querySelector('.fsg-root').innerText)`, 30000);
  check('T-027 P&L columns show year-ended dates', await waitFor(`[...document.querySelectorAll('th')].some(t=>t.textContent.trim()==='For the year ended 31-Mar-25') && [...document.querySelectorAll('th')].some(t=>t.textContent.trim()==='For the year ended 31-Mar-24')`));
  await screenshot('03-profit-and-loss');
  await analyseChange('PL', 'Sales up 12% - new dealer B2');
  check(`T-050 ${'PL'}: the toolbar is one line with every button in view`, await evaluate(`(() => { const t = document.querySelector('.fsg-root .fsg-stmt-toolbar'); const r = t && t.getBoundingClientRect(); return !!t && t.scrollWidth <= t.clientWidth + 1 && r.height < 48 && [...t.querySelectorAll('button, select')].every(b => { const x = b.getBoundingClientRect(); return x.height <= 32 && x.left >= r.left - 1 && x.right <= r.right + 1 }) })()`),
    await evaluate(`(() => { const t = document.querySelector('.fsg-root .fsg-stmt-toolbar'); return t ? { scroll: t.scrollWidth, client: t.clientWidth, height: t.getBoundingClientRect().height, window: window.innerWidth } : null })()`));
  check('T-060 PL: the toolbar no longer repeats "Profit & Loss"', await evaluate(`!document.querySelector('.fsg-root .fsg-stmt-title') && !/^(Balance Sheet|Profit & Loss|Cash Flow Statement)/.test((document.querySelector('.fsg-root .fsg-stmt-toolbar')?.innerText || '').trim())`));
  await clickFsgButton('Notes');
  check('T-027 BS and PL notes show their respective dated column headings', await waitFor(`[...document.querySelectorAll('.fsg-root th')].some(t=>t.textContent.trim()==='As at 31-Mar-25') && [...document.querySelectorAll('.fsg-root th')].some(t=>t.textContent.trim()==='For the year ended 31-Mar-25') && ![...document.querySelectorAll('.fsg-root th')].some(t=>/^(Current Year|Previous Year)$/.test(t.textContent.trim()))`),
    await evaluate(`[...new Set([...document.querySelectorAll('.fsg-root th')].map(t=>t.textContent.trim()).filter(t=>/Year|As at|For the year/.test(t)))].slice(0, 20)`));
  await evaluate(`([...document.querySelectorAll('.fsg-root button')].find(b=>b.textContent.trim()==='Reviewed, Close')?.click(),true)`);
  await screenshot('03b-notes-dated');
  // T-060: the Notes header in the statement-toolbar style - each group on one line, buttons of one height, one Previous Year TB selector.
  check('T-060 Notes: the toolbar groups sit on one line each, one button height, nothing cut off', await evaluate(`(() => {
    const t = document.querySelector('.fsg-root .fsg-notes-toolbar'); if (!t) return false; const r = t.getBoundingClientRect();
    const groups = [...t.querySelectorAll('.fsg-stmt-group')];
    return groups.length === 3 && groups.every(g => g.getBoundingClientRect().height <= 36) && t.scrollWidth <= t.clientWidth + 1
      && [...t.querySelectorAll('button, select')].every(b => { const x = b.getBoundingClientRect(); return x.height <= 32 && x.right <= r.right + 1 }) })()`),
    await evaluate(`(() => { const t = document.querySelector('.fsg-root .fsg-notes-toolbar'); return t ? { h: t.getBoundingClientRect().height, groups: [...t.querySelectorAll('.fsg-stmt-group')].map(g => Math.round(g.getBoundingClientRect().height)), w: window.innerWidth } : null })()`));
  check('T-060 Notes: the Previous Year TB selector is drawn at most once (it was twice for a branch)', await evaluate(`document.querySelectorAll('.fsg-root .fsg-notes-toolbar select').length <= 2`),
    await evaluate(`document.querySelectorAll('.fsg-root .fsg-notes-toolbar select').length`));
  await screenshot('03d-notes-toolbar');
  await analyseChange('Notes', 'Reclassified 3 ledgers from Other expenses');
  await clickFsgButton('Annex');
  await waitFor(`document.querySelector('.fsg-root')?.innerText.includes('Each note with its individual ledger')`);
  check('T-045 Annex no longer shows the Trade Payables / Receivables reconciliation', await evaluate(`!/Books vs Balance Sheet Reconciliation/.test(document.querySelector('.fsg-root')?.innerText || '') && !document.querySelector('.fsg-root .fsg-reco')`));
  await evaluate(`([...document.querySelectorAll('.fsg-root button')].filter(b=>/^Note [0-9]+:/.test(b.textContent.trim())).forEach(b=>b.click()),true)`);
  check('T-027 BS and PL ledger annexures show matching dates', await waitFor(`[...document.querySelectorAll('.fsg-root th')].some(t=>t.textContent.includes('As at 31-Mar-25 - Ledger')) && [...document.querySelectorAll('.fsg-root th')].some(t=>t.textContent.includes('For the year ended 31-Mar-25 - Ledger'))`));
  check('T-027 long dated annexure headings stay within their note card', await evaluate(`(document.querySelectorAll('.fsg-root table.table-fixed').length>0 && [...document.querySelectorAll('.fsg-root table.table-fixed')].every(t=>t.getBoundingClientRect().right<=t.parentElement.getBoundingClientRect().right+1 && [...t.querySelectorAll('th.fsg-dated-heading')].every(h=>getComputedStyle(h).whiteSpace==='normal' && h.scrollWidth<=h.clientWidth+1)))`));
  await screenshot('03c-annexures-dated');

  // T-039: a ledger's categorisation can be changed from the Annexure itself.
  const editButtons = `[...document.querySelectorAll('.fsg-root button.fsg-annex-edit')]`;
  check('T-039 every annexure ledger offers a change-categorisation button', await waitFor(`${editButtons}.length > 0`, 10000));
  const editLabel = await evaluate(`${editButtons}[0]?.getAttribute('aria-label') || ''`);
  await evaluate(`(${editButtons}[0]?.click(), true)`);
  const modalOpen = `[...document.querySelectorAll('.fsg-root .modal-box h2')].some(h => h.textContent.trim() === 'Override Mapping')`;
  check('T-039 the Mapped TB categorisation dialog opens from the Annexure', await waitFor(modalOpen, 5000));
  check('T-039 the dialog starts from the ledger\'s current Mapping 1', await evaluate(`(() => { const s = document.querySelector('.fsg-root .modal-box select'); return !!(s && s.value) })()`));
  // T-127: ALIE is asked first, Mapping 1 lists that side, and required levels carry an asterisk.
  const t127 = await evaluate(`(() => { const g = l => document.querySelector('.fsg-root .modal-box select[aria-label^="' + l + '"]'); const a = g('ALIE'), m = g('Mapping 1'); return { alie: a?.value, m1: m?.value, first: document.querySelector('.fsg-root .modal-box select') === a, marks: document.querySelectorAll('.fsg-root .modal-box .fsg-required').length, n: m?.options.length } })()`);
  check('T-127 the dialog asks ALIE first and marks the required levels', t127.first && !!t127.alie && !!t127.m1 && t127.marks >= 2, t127);
  const t127b = await evaluate(`(async () => { const a = document.querySelector('.fsg-root .modal-box select[aria-label="ALIE"]'); const set = async v => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(a, v); a.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 300)) }; const m = () => document.querySelector('.fsg-root .modal-box select[aria-label^="Mapping 1"]'); const list = () => [...m().options].map(o => o.value).filter(Boolean); await set('Income'); const inc = list(), blank = m().value; await set('ASSETS'); const as = list(); return { inc, as, blank } })()`);
  check('T-127 changing ALIE clears Mapping 1 and lists only that side', t127b.blank === '' && t127b.inc.length > 0 && t127b.as.length > 0 && !t127b.inc.some(x => t127b.as.includes(x)), t127b);
  await evaluate(`([...document.querySelectorAll('.fsg-root .modal-box button')].find(b => b.textContent.trim() === 'Cancel')?.click(), true)`);
  await waitFor(`!(${modalOpen})`, 5000);
  await evaluate(`(${editButtons}[0]?.click(), true)`);
  await waitFor(modalOpen, 5000);
  await waitFor(`!!document.querySelector('.fsg-root .modal-box select[aria-label="ALIE"]')?.value`, 5000);
  await evaluate(`(() => { const t = document.querySelector('.fsg-root .modal-box textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'T-039 annexure recategorisation'); t.dispatchEvent(new Event('input', { bubbles: true })); return true })()`);
  await evaluate(`([...document.querySelectorAll('.fsg-root .modal-box button')].find(b => b.textContent.trim() === 'Save Override')?.click(), true)`);
  check('T-039 saving closes the dialog', await waitFor(`!(${modalOpen})`, 10000));
  await sleep(1500);
  if (!(await evaluate(`${editButtons}.length > 0`))) await evaluate(`([...document.querySelectorAll('.fsg-root button')].filter(b=>/^Note [0-9]+:/.test(b.textContent.trim())).forEach(b=>b.click()),true)`);
  await waitFor(`${editButtons}.length > 0`, 10000);
  await evaluate(`(${editButtons}.find(b => b.getAttribute('aria-label') === ${JSON.stringify(editLabel)})?.click(), true)`);
  await waitFor(modalOpen, 5000);
  check('T-039 the annexure change is saved and read back after the refresh', await evaluate(`document.querySelector('.fsg-root .modal-box textarea')?.value === 'T-039 annexure recategorisation'`));
  await evaluate(`([...document.querySelectorAll('.fsg-root .modal-box button')].find(b => b.textContent.trim() === 'Cancel')?.click(), true)`);
  await waitFor(`!(${modalOpen})`, 5000);

  // T-121: clicking an annexure ledger's name opens Recategorisation too, and the dialog can open that one ledger on
  // the full Rectification / Recategorisation screen.
  {
    const ledgerLinks = `[...document.querySelectorAll('.fsg-root button.fsg-annex-ledger')]`;
    check('T-121 annexure ledger names are clickable', await waitFor(`${ledgerLinks}.length > 0`, 10000));
    const linkName = await evaluate(`${ledgerLinks}[0]?.textContent.trim() || ''`);
    await evaluate(`(${ledgerLinks}[0]?.click(), true)`);
    check('T-121 clicking the ledger name opens the categorisation dialog', await waitFor(modalOpen, 5000));
    check('T-121 the dialog offers the full Rectification / Recategorisation screen',
      await waitFor(`!!document.querySelector('.fsg-root .modal-box button.fsg-override-secondary')`, 3000));
    await evaluate(`(document.querySelector('.fsg-root .modal-box button.fsg-override-secondary')?.click(), true)`);
    check('T-121 the full screen opens with just that ledger',
      await waitFor(`!(${modalOpen}) && /Showing\\s+1\\s+of\\s+1\\s+rows/.test(document.querySelector('.fsg-root')?.innerText || '') && (document.querySelector('.fsg-root')?.innerText || '').includes(${JSON.stringify(linkName)})`, 20000),
      await evaluate(`(document.querySelector('.fsg-root')?.innerText || '').match(/Showing[^.]*\\./)?.[0] || 'no Showing line'`));
  }

  // T-038: run after the Notes checks, since opening Policy saves its default text
  // (whose ratio and useful-life tables still use Current/Previous Year headings).
  await evaluate(`(document.activeElement?.blur?.(), true)`);
  // Real key presses are cancelable, which is how FSG's handler keeps VERA's Ctrl+O (VERA Tools) from also firing.
  await evaluate(`(document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'O', code: 'KeyO', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })), true)`);
  check('T-038 Ctrl+Shift+O stays inside Financial Statement Review', await evaluate(`location.hash.includes('financial-statement-review') && !!document.querySelector('.fsg-root')`), await evaluate('location.hash'));
  check('T-038 Ctrl+Shift+O opens A/c Policy', await waitFor(`[...document.querySelectorAll('.fsg-root button.tab-active')].some(b => b.textContent.replace(/[\\u25b4\\u25be\\s]+/g, ' ').trim() === 'A/c Policy')`, 5000),
    await evaluate(`[...document.querySelectorAll('.fsg-root button.tab-active')].map(b => b.textContent.trim())`));
  check('T-043 Policy offers the blank / filled Excel format and its upload', await waitFor(`!!document.querySelector('.fsg-root .fsg-policy-blank') && !!document.querySelector('.fsg-root .fsg-policy-filled') && !!document.querySelector('.fsg-root .fsg-policy-upload')`, 10000));

  check('Company default shows 18 accounting policies from the supplied workbook', await waitFor(`document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]').length === 18 && document.querySelector('.fsg-root .fsg-policy-points')?.innerText.includes('Companies (Accounting Standards) Rules, 2021')`, 15000));
  await evaluate(`([...document.querySelectorAll('.fsg-root button')].find(b => b.textContent.startsWith('Additional Regulatory Information'))?.click(), true)`);
  check('Company default shows 23 regulatory disclosures including Financial Ratios and Related Parties', await waitFor(`(() => { const p = document.querySelector('.fsg-root .fsg-policy-points'); const h = [...(p?.querySelectorAll('input[type=text]') || [])].map(el => el.value); return p?.querySelectorAll('[data-point-id]').length === 23 && h.includes('Financial Ratios') && h.includes('Related Party Disclosure') && p.querySelectorAll('table').length >= 3 })()`, 10000));
  await screenshot('company-default-regulatory');
  await evaluate(`([...document.querySelectorAll('.fsg-root button')].find(b => b.textContent.startsWith('Significant Accounting Policies') && /18/.test(b.textContent))?.click(), true)`);
  await waitFor(`document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]').length === 18`, 10000);

  // ── A/c Policy index (left pane, as the Tax Audit clause list): one entry per point, search by letter, number or text,
  // choosing an entry brings its point into view. ──────────────────────────────────────────────────────────────────────
  {
    const idx = `document.querySelector('.fsg-root .fsg-policy-index')`;
    const entries = `[...${idx}.querySelectorAll('[data-policy-entry]')]`;
    const setSearch = (value) => evaluate(`(() => { const el = ${idx}.querySelector('input.fsg-policy-search'); if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`);
    check('PI the index lists every policy point, lettered as printed',
      await waitFor(`!!${idx} && ${entries}.length > 3 && ${entries}.length === document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]').length && ${entries}[2].innerText.startsWith('(c)')`, 10000),
      await evaluate(`${idx} ? ${entries}.slice(0, 4).map(e => e.innerText.replace(/\\s+/g, ' ')) : 'no index'`));
    await setSearch('(c)');
    check('PI "(c)" finds only point (c)', await waitFor(`${entries}.length === 1 && ${entries}[0].innerText.startsWith('(c)')`, 3000), await evaluate(`${entries}.map(e => e.innerText)`));
    await setSearch('4');
    check('PI "4" finds the fourth point first', await waitFor(`${entries}.length >= 1 && ${entries}[0].innerText.startsWith('(d)')`, 3000), await evaluate(`${entries}.map(e => e.innerText)`));
    const secondHeading = await evaluate(`(() => { const h = document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]')[1]?.querySelector('input[type=text]')?.value || ''; return h.split(/\\s+/).filter(w => w.length > 3)[0] || h })()`);
    await setSearch(String(secondHeading).toUpperCase());
    check('PI text search matches headings case-insensitively', await waitFor(`${entries}.some(e => e.innerText.startsWith('(b)'))`, 3000), { secondHeading, got: await evaluate(`${entries}.map(e => e.innerText)`) });
    await setSearch('zzqq no such policy');
    check('PI a search with no match says so', await waitFor(`${entries}.length === 0 && ${idx}.innerText.includes('No policy matches')`, 3000));
    await setSearch('');
    check('PI clearing the search lists every point again', await waitFor(`${entries}.length === document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]').length`, 3000));
    const lastId = await evaluate(`${entries}.at(-1)?.dataset.policyEntry`);
    await evaluate(`(${entries}.at(-1)?.click(), true)`);
    check('PI choosing an entry marks it and brings its point into view',
      await waitFor(`(() => { const pane = document.querySelector('.fsg-root .fsg-policy-points'); const el = pane?.querySelector('[data-point-id="${lastId}"]');
        if (!el) return false; const r = el.getBoundingClientRect(), p = pane.getBoundingClientRect();
        return r.top < p.bottom && r.bottom > p.top && ${idx}.querySelector('[aria-current="true"]')?.dataset.policyEntry === '${lastId}' })()`, 3000));
    // ▲ / ▼ beside an entry move that point in A/c Policy; the index and the points follow the new order.
    const order = `[...document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]')].map(e => e.dataset.pointId)`;
    const before = await evaluate(order);
    check('PI each entry has move up / move down, up disabled on the first and down on the last',
      await evaluate(`(() => { const ups = [...${idx}.querySelectorAll('[data-policy-move="up"]')], downs = [...${idx}.querySelectorAll('[data-policy-move="down"]')];
        return ups.length === ${entries}.length && downs.length === ups.length && ups[0].disabled && !ups[1].disabled && downs.at(-1).disabled && !downs[0].disabled })()`));
    await evaluate(`(${idx}.querySelectorAll('[data-policy-move="down"]')[0].click(), true)`);
    check('PI ▼ moves the first point down: index and points swap the first two',
      await waitFor(`(() => { const o = ${order}; const e = ${entries}.map(x => x.dataset.policyEntry); return o[0] === ${JSON.stringify(before[1])} && o[1] === ${JSON.stringify(before[0])} && e.join() === o.join() && ${entries}[0].innerText.startsWith('(a)') })()`, 5000),
      await evaluate(order));
    await evaluate(`(${idx}.querySelectorAll('[data-policy-move="up"]')[1].click(), true)`);
    check('PI ▲ moves it back up', await waitFor(`${order}.join() === ${JSON.stringify(before.join())}`, 5000), await evaluate(order));
    await sleep(800);
    const savedOrder = await fsg('generalNotes:get', entityId, periodId);
    check('PI the order is saved', (savedOrder?.result?.points || []).map((x) => x.id).join() === before.join(), (savedOrder?.result?.points || []).map((x) => x.header));
    await screenshot('policy-index');
    await evaluate(`(document.activeElement?.blur?.(), document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })), true)`);
    check('PI "/" opens the index search', await waitFor(`document.activeElement?.classList.contains('fsg-policy-search')`, 2000));
    await evaluate(`(document.activeElement?.blur?.(), true)`);
  }

  // ── Related Parties (VERA Tools > Related Parties, 2nd tab): mark a TB ledger; step 2 gets the day book from Tally by
  // itself (pointed at a closed port here, so it fails in plain words without touching any real Tally); worksheet with
  // the year-end balance, relationship and a decrease with its basis; Post to Notes into A/c Policy. ──────────────────
  {
    check('RP is no longer inside A/c Policy', await evaluate(`!document.querySelector('.fsg-root .fsg-rp-open')`));
    // Port 1 has no Tally: the automatic fetch must fail fast and be explained, never reach a real company.
    await evaluate(`(localStorage.setItem('vera-rp-tally', JSON.stringify({ host: '127.0.0.1', port: '1', company: '' })), true)`);
    await goto('#/audit-tools?tab=related-parties');
    const rpBox = `document.querySelector('.fsg-rp-working')`;
    const rpClick = (text) => evaluate(`(() => { const b = [...${rpBox}.querySelectorAll('button')].find(x => x.textContent.replace(/\\s+/g, ' ').trim().startsWith(${JSON.stringify(text)})); if (b && !b.disabled) { b.click(); return true } return false })()`);
    const rpSet = (selector, value) => evaluate(`(() => { const el = ${rpBox}.querySelector(${JSON.stringify(selector)}); if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`);
    // The flow must not need a browser confirm() any more: count any that appear.
    await evaluate(`(window.__rpConfirm = window.confirm, window.__rpConfirmCalls = 0, window.confirm = () => { window.__rpConfirmCalls++; return true }, true)`);
    const vtTabs = await evaluate(`[...document.querySelectorAll('[role="tab"]')].map((t) => ({ name: t.textContent.trim(), active: t.getAttribute('data-state') === 'active' }))`);
    check('RP is the 2nd VERA Tools tab, right after Ledger Analysis, and opens from ?tab=related-parties',
      vtTabs[0]?.name === 'Ledger Analysis' && vtTabs[1]?.name === 'Related Parties' && vtTabs[1]?.active && vtTabs[2]?.name === 'CAAT Tools', vtTabs);
    check('RP step 1 lists every Trial Balance ledger', await waitFor(`${rpBox}?.innerText.includes('ABC Traders') && ${rpBox}.innerText.includes('Office Rent')`, 15000),
      await evaluate(`document.querySelector('main')?.innerText.slice(0, 600)`));
    await rpSet('input[aria-label="Search ledgers"]', 'ABC');
    await sleep(300);
    await evaluate(`(${rpBox}.querySelector('input[aria-label="Select ABC Traders"]')?.click(), true)`);
    check('RP a selected ledger moves to Related Parties', await rpClick('Move to RP') && await waitFor(`${rpBox}.innerText.includes('Related Parties (1)')`, 5000));
    await screenshot('rp-ledgers');
    await rpClick('Next: Summary');
    check('RP step 2 tries Tally by itself and explains in plain words when Tally is not reachable',
      await waitFor(`${rpBox}.querySelector('.fsg-rp-tally-error')?.innerText.includes('Open Tally')`, 20000)
        && await evaluate(`!/Error invoking remote method|No handler registered/.test(${rpBox}.innerText) && !${rpBox}.innerText.includes('Ledger Analysis has')`),
      await evaluate(`${rpBox}?.innerText.slice(0, 1200)`));
    check('RP step 2 offers Get from Tally with the Trial Balance year', await evaluate(`[...${rpBox}.querySelectorAll('button')].some(b => b.textContent.trim() === 'Get from Tally') && ${rpBox}.innerText.includes('01-Apr-24 to 31-Mar-25')`),
      await evaluate(`${rpBox}?.innerText.slice(0, 800)`));
    await screenshot('rp-summary-tally');
    check('RP Next builds the worksheet by itself, with the TB year-end balance', await rpClick('Next: Worksheet')
      && await waitFor(`${rpBox}.innerText.includes('TB closing (Dr)') && ${rpBox}.innerText.includes('1,60,000.00')`, 20000)
      && await waitFor(`${rpBox}.querySelector('.fsg-rp-notice')?.innerText.includes('Worksheet built')`, 3000),
      await evaluate(`${rpBox}?.innerText.slice(0, 1500)`));
    // Related Party name: the note name copies it until it is changed by hand.
    const val = (label) => evaluate(`${rpBox}.querySelector('input[aria-label=${JSON.stringify(label)}]')?.value`);
    await rpSet('input[aria-label="Related Party name for ABC Traders"]', 'ABC Traders LLP');
    check('RP the note name copies the Related Party name', await waitFor(`${rpBox}.querySelector('input[aria-label="Name for ABC Traders"]')?.value === 'ABC Traders LLP'`, 3000),
      await val('Name for ABC Traders'));
    await rpSet('input[aria-label="Relationship of ABC Traders"]', 'Associate');
    await rpSet('input[aria-label="Name for ABC Traders"]', 'ABC Traders (Associate concern)');
    await rpSet('input[aria-label="Related Party name for ABC Traders"]', 'ABC Traders Limited Liability Partnership');
    check('RP a note name changed by hand stays when the Related Party name changes', await waitFor(`${rpBox}.querySelector('input[aria-label="Name for ABC Traders"]')?.value === 'ABC Traders (Associate concern)'`, 3000),
      await val('Name for ABC Traders'));
    check('RP Transactions and year-end balances show the Related Party, the note name and the relationship',
      await waitFor(`(() => { const t = ${rpBox}.querySelector('.fsg-rp-party')?.innerText || ''; return t.includes('ABC Traders Limited Liability Partnership') && t.includes('In note: ABC Traders (Associate concern)') && t.includes('Associate') })()`, 3000),
      await evaluate(`${rpBox}.querySelector('.fsg-rp-party')?.innerText`));
    await evaluate(`(() => { const el = ${rpBox}.querySelector('input[aria-label="Increase or decrease"]'); el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '-10000'); el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); return true })()`);
    await sleep(300);
    await rpSet('input[aria-label="Basis for change"]', 'Synthetic: advance adjusted after year end');
    check('RP the final amount follows the decrease', await waitFor(`${rpBox}.innerText.includes('1,50,000.00')`, 5000));
    await screenshot('rp-worksheet');
    await evaluate(`(${rpBox}.querySelector('input[aria-label="Show in the note"]').click(), true)`);
    check('RP an unticked row is left out of the total', await waitFor(`${rpBox}.innerText.includes('1 row hidden')`, 5000));
    await evaluate(`(${rpBox}.querySelector('input[aria-label="Show in the note"]').click(), true)`);
    check('RP ticking it again brings it back', await waitFor(`!${rpBox}.innerText.includes('row hidden')`, 5000));
    // 4. Reports: the Related Party point as Post to Notes writes it into A/c Policy.
    check('RP 4th step Reports shows the report as it goes to A/c Policy', await rpClick('Next: Reports')
      && await waitFor(`(() => { const r = ${rpBox}.querySelector('.fsg-rp-report'); return !!r && r.querySelectorAll('table').length === 2 && r.innerText.includes('ABC Traders (Associate concern)') && r.innerText.includes('1,50,000.00') && r.innerText.includes('Associate') })()`, 8000)
      && await evaluate(`[...${rpBox}.querySelectorAll('[role="tab"]')].map(t => t.textContent.trim()).join('|') === '1. Ledgers|2. Summary by voucher type|3. Worksheet|4. Reports'`),
      await evaluate(`${rpBox}?.innerText.slice(0, 1500)`));
    check('RP Reports names the A/c Policy point it goes to', await waitFor(`/Related Part/i.test(${rpBox}.querySelector('.fsg-rp-report')?.innerText || '')`, 5000));
    await screenshot('rp-reports');
    await evaluate(`([...${rpBox}.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes('Worksheet'))?.click(), true)`);
    await waitFor(`!!${rpBox}.querySelector('input[aria-label="Nature of transaction"]')`, 5000);
    const rpDlg = `${rpBox}.querySelector('.fsg-rp-dialog')`;
    check('RP Post to Notes asks on screen with what will be posted', await rpClick('Post to Notes')
      && await waitFor(`${rpDlg}?.innerText.includes('Post to Notes?') && ${rpDlg}.innerText.includes('1,50,000.00') && ${rpDlg}.innerText.includes('A/c Policy')`, 8000),
      await evaluate(`${rpDlg}?.innerText`));
    await screenshot('rp-post-confirm');
    await evaluate(`([...${rpDlg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Post to Notes').click(), true)`);
    check('RP an on-screen box confirms the posting', await waitFor(`${rpDlg}?.innerText.includes('Posted to Notes') && ${rpBox}.innerText.includes('Sent to Notes')`, 8000),
      await evaluate(`${rpDlg}?.innerText`));
    await screenshot('rp-post-done');
    check('RP no browser confirm() was needed', await evaluate('window.__rpConfirmCalls') === 0, await evaluate('window.__rpConfirmCalls'));
    const saved = await fsg('relatedParties:get', entityId, periodId);
    const ws = saved?.result?.worksheet;
    check('RP the working is saved with the extracted figure, the decrease and its basis',
      saved?.ok && saved.result.rpLedgers.length === 1 && ws?.parties[0]?.relation === 'Associate'
        && ws.rows[0].extracted === 160000 && ws.rows[0].adjustment === -10000 && /advance adjusted/.test(ws.rows[0].basis) && !!saved.result.sentAt, saved);
    const gn = await fsg('generalNotes:get', entityId, periodId);
    const rpPoint = (gn?.result?.points || []).find((p) => /related part/i.test(p.header || ''));
    check('RP the Related Party point carries the final table', !!rpPoint && rpPoint.contentHtml.includes('ABC Traders (Associate concern)')
      && rpPoint.contentHtml.includes('1,50,000.00') && rpPoint.contentHtml.includes('Associate'), rpPoint);
    check('RP the other A/c Policy points are kept', (gn?.result?.points || []).length > 5, (gn?.result?.points || []).length);
    await evaluate(`([...${rpDlg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Open A/c Policy').click(), true)`);
    check('RP Open A/c Policy goes to Financial Statement Review on A/c Policy',
      await waitFor(`location.hash.includes('/financial-statement-review') && [...document.querySelectorAll('.fsg-root button.tab-active')].some(b => b.textContent.replace(/[\\u25b4\\u25be\\s]+/g, ' ').trim() === 'A/c Policy')`, 20000),
      await evaluate('location.hash'));
    // ── Bringing the prepared table into A/c Policy from Financial Statement Review ──────────────────────────────────
    const prompt = `document.querySelector('.fsg-rp-prompt')`;
    const promptClick = (text) => evaluate(`(() => { const b = [...(${prompt}?.querySelectorAll('button') || [])].find(x => x.textContent.trim().startsWith(${JSON.stringify(text)})); if (b && !b.disabled) { b.click(); return true } return false })()`);
    const openFsr = async () => { await goto('#/financial-statement-review'); return waitFor(`!!document.querySelector('.fsg-root') && document.body.innerText.includes('Review Financials')`, 30000); };
    // Change the worksheet in VERA Tools (a new version of the prepared table).
    const rpEditNature = async (nature) => {
      await goto('#/audit-tools?tab=related-parties');
      await waitFor(`!!${rpBox}`, 15000);
      await evaluate(`([...${rpBox}.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes('Worksheet'))?.click(), true)`);
      const ok = await waitFor(`!!${rpBox}?.querySelector('input[aria-label="Nature of transaction"]')`, 20000);
      await rpSet('input[aria-label="Nature of transaction"]', nature);
      await sleep(1200);
      return ok;
    };
    check('RP no prompt while A/c Policy already has the latest table', (await sleep(2500), await evaluate(`!${prompt}`)));
    check('RP A/c Policy offers Copy from VERA Tools', await waitFor(`!!document.querySelector('.fsg-root .fsg-rp-copy')`, 10000));
    await evaluate(`(document.querySelector('.fsg-root .fsg-rp-copy').click(), true)`);
    const copyDlg = `document.querySelector('.fsg-root .fsg-rp-copy-dialog')`;
    check('RP Copy from VERA Tools asks on screen first', await waitFor(`${copyDlg}?.innerText.includes('Copy the Related Party table from VERA Tools?') && ${copyDlg}.innerText.includes('1,50,000.00')`, 8000),
      await evaluate(`${copyDlg}?.innerText`));
    await screenshot('rp-copy-confirm');
    await evaluate(`([...${copyDlg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Copy into A/c Policy').click(), true)`);
    check('RP Copy from VERA Tools confirms on screen', await waitFor(`${copyDlg}?.innerText.includes('Copied from VERA Tools')`, 8000), await evaluate(`${copyDlg}?.innerText`));
    await evaluate(`([...${copyDlg}.querySelectorAll('button')].find(b => b.textContent.trim() === 'OK').click(), true)`);

    check('RP a changed worksheet in VERA Tools', await rpEditNature('Synthetic: balance receivable (v2)'));
    await openFsr();
    check('RP opening Financial Statement Review asks Yes / No / Maybe later', await waitFor(`${prompt}?.innerText.includes('Copy the Related Party clause from VERA Tools?')`, 15000)
      && await evaluate(`['Yes, copy', 'No', 'Maybe later'].every(t => [...${prompt}.querySelectorAll('button')].some(b => b.textContent.trim() === t))`),
      await evaluate(`${prompt}?.innerText`));
    await screenshot('rp-fsr-prompt');
    await promptClick('Maybe later');
    check('RP Maybe later closes the prompt', await waitFor(`!${prompt}`, 5000));
    await goto('#/audit-tools?tab=ledger');
    await openFsr();
    check('RP Maybe later is not asked again in this VERA session', (await sleep(2500), await evaluate(`!${prompt}`)));

    await rpEditNature('Synthetic: balance receivable (v3)');
    await openFsr();
    check('RP a newer table is asked about again', await waitFor(`${prompt}?.innerText.includes('Copy the Related Party clause')`, 15000));
    await promptClick('No');
    check('RP No closes the prompt', await waitFor(`!${prompt}`, 5000));
    const declined = await fsg('relatedParties:get', entityId, periodId);
    check('RP No is recorded for this version of the table', !!declined?.result?.promptDeclinedAt && declined.result.promptDeclinedAt === declined.result.worksheet?.editedAt, declined?.result);
    await goto('#/audit-tools?tab=ledger');
    await openFsr();
    check('RP after No the same table is not asked about again', (await sleep(2500), await evaluate(`!${prompt}`)));

    await rpEditNature('Synthetic: balance receivable (v4)');
    await openFsr();
    check('RP after a change it is asked again', await waitFor(`${prompt}?.innerText.includes('Copy the Related Party clause')`, 15000));
    await promptClick('Yes, copy');
    check('RP Yes copies and says so on screen', await waitFor(`${prompt}?.innerText.includes('Copied into A/c Policy')`, 10000), await evaluate(`${prompt}?.innerText`));
    const gnYes = await fsg('generalNotes:get', entityId, periodId);
    const rpYes = (gnYes?.result?.points || []).find((p) => /related part/i.test(p.header || ''));
    check('RP Yes put the latest table into the Related Party point', !!rpYes && rpYes.contentHtml.includes('(v4)') && !rpYes.contentHtml.includes('(v3)'), rpYes);
    await promptClick('Close');
    await goto('#/audit-tools?tab=ledger');
    await openFsr();
    check('RP once copied it is not asked again', (await sleep(2500), await evaluate(`!${prompt}`)));
    check('RP no browser confirm() in the copy flows', await evaluate('window.__rpConfirmCalls') === 0, await evaluate('window.__rpConfirmCalls'));
    // Vouchers kept with the working: step 2 uses them without asking Tally (still pointed at a closed port here).
    {
      const cur = (await fsg('relatedParties:get', entityId, periodId))?.result || {};
      const line = (voucherId, ledger, amount) => ({ voucherId, date: '2024-06-10', voucherType: 'Sales', voucherNo: '7', party: 'ABC Traders', ledger, amount, narration: 'Synthetic' });
      await fsg('relatedParties:save', entityId, periodId, { ...cur, summary: null, vouchers: {
        source: { company: 'Synthetic', from: '2024-04-01', to: '2025-03-31' }, fetchedAt: new Date().toISOString(),
        ledgers: [{ key: 'abctraders', name: 'ABC Traders', fetchedAt: new Date().toISOString() }],
        lines: [line('TV1', 'ABC Traders', 25000), line('TV1', 'Sales Account', -25000)] } });
      await goto('#/audit-tools?tab=ledger');
      await goto('#/audit-tools?tab=related-parties');
      await waitFor(`!!${rpBox}?.querySelector('[role="tab"]')`, 15000);
      await evaluate(`([...${rpBox}.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes('Summary'))?.click(), true)`);
      check('RP kept vouchers are summarised without asking Tally again',
        await waitFor(`${rpBox}.querySelector('.fsg-rp-notice')?.innerText.includes('Tally not asked again') && ${rpBox}.innerText.includes('25,000.00') && !!${rpBox}.querySelector('.fsg-rp-kept')`, 10000)
          && await evaluate(`!${rpBox}.querySelector('.fsg-rp-tally-error')`),
        await evaluate(`${rpBox}?.innerText.slice(0, 1500)`));
      await screenshot('rp-kept-vouchers');
      // the summary is saved half a second after it changes
      let after = null;
      for (let i = 0; i < 20 && !after?.summary?.rows?.length; i++) { await sleep(250); after = (await fsg('relatedParties:get', entityId, periodId))?.result; }
      check('RP the kept vouchers stay saved with the working', after?.vouchers?.lines?.length === 2 && after?.summary?.rows?.some((r) => r.voucherType === 'Sales'), after?.vouchers);
    }
    await openFsr();   // the next section starts in Financial Statement Review
    await evaluate(`(window.confirm = window.__rpConfirm, localStorage.removeItem('vera-rp-tally'), true)`);
  }

  // ── T-088 (owner request, 27 Nov 2026): the Auditee page, every action clicked through the screen ──────────────────
  // Helpers in the page: fill a dialog field by its label, click a button by its text; confirm() answers yes (restored after).
  await evaluate(`(window.__t = {
    modal: () => { const b = [...document.querySelectorAll('.modal-backdrop, [role=dialog]')].pop(); return b ? (b.classList.contains('modal-backdrop') ? b.firstElementChild : b) : null },
    fill(label, value) {
      const root = window.__t.modal(); if (!root) return false;
      const l = [...root.querySelectorAll('label')].find(x => x.textContent.trim().startsWith(label));
      const el = l && (l.parentElement.querySelector('input, textarea') || l.parentElement.parentElement.querySelector('input, textarea')); if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true })); return true;
    },
    click(text, root) {
      const b = [...(root || document).querySelectorAll('button')].find(x => x.textContent.replace(/\\s+/g, ' ').trim() === text);
      if (b && !b.disabled) { b.click(); return true } return false;
    },
    card: (id) => document.querySelector('[data-testid="' + id + '"]'),
  }, window.__confirm = window.confirm, window.confirm = () => true, true)`);
  const t88Text = (id) => evaluate(`window.__t.card(${JSON.stringify(id)})?.innerText || ''`);
  await evaluate(`(document.querySelector('[data-testid="fsr-auditee-button"]')?.click(), true)`);
  check('T-088 the Auditee button opens the Auditee page and there is no Master tab',
    await waitFor(`!!document.querySelector('[data-testid="master-page"]')`, 10000)
      && await evaluate(`!document.querySelector('.fsg-root [role=tablist] > button[data-key="Master"]')`));
  await screenshot('t088-01-auditee-page');

  // Lock, then unlock (two-step confirmation) the 2024-25 period
  await evaluate(`(document.querySelector('[aria-label="Lock 2024-25"]')?.click(), true)`);
  const t88Locked = await waitFor(`!!document.querySelector('[aria-label="Unlock 2024-25"]')`, 8000);
  const t88LockRow = (await fsg('entityPeriod:list', entityId)).result?.find((p) => p.id === periodId);
  check('T-088 Lock on the Auditee page locks the period', t88Locked && !!t88LockRow?.locked, t88LockRow);
  await evaluate(`(document.querySelector('[aria-label="Unlock 2024-25"]')?.click(), true)`);
  await waitFor(`!!window.__t.modal()`, 5000);
  check('T-129 the lock is a tick box and stays ticked until UNLOCK is confirmed', await evaluate(`document.querySelector('[aria-label="Unlock 2024-25"]')?.type === 'checkbox' && document.querySelector('[aria-label="Unlock 2024-25"]').checked`));
  await evaluate(`window.__t.click('Continue', window.__t.modal())`);
  await waitFor(`!!window.__t.modal()?.querySelector('input[placeholder="UNLOCK"]')`, 5000);
  await setInputValue('.modal-box input[placeholder="UNLOCK"]', 'UNLOCK');
  await evaluate(`window.__t.click('Unlock Period', window.__t.modal())`);
  const t88Unlocked = await waitFor(`!!document.querySelector('[aria-label="Lock 2024-25"]')`, 8000);
  const t88UnlockRow = (await fsg('entityPeriod:list', entityId)).result?.find((p) => p.id === periodId);
  check('T-088 Unlock on the Auditee page unlocks the period after the typed confirmation', t88Unlocked && !t88UnlockRow?.locked, t88UnlockRow);

  // Auditors: Add, then Manage > Delete
  await evaluate(`window.__t.click('Add auditor')`);
  await waitFor(`!!window.__t.modal()`, 5000);
  const settingsAuditorPrefilled = await waitFor(`(() => {
    const modal = window.__t.modal();
    const value = (label) => [...modal.querySelectorAll('label')].find(x => x.textContent.trim().startsWith(label))?.nextElementSibling?.value || '';
    return value('Firm Name') === 'Synthetic Auditor Firm' && value('Auditor Name') === 'Settings Partner T088';
  })()`, 8000);
  const settingsAuditorFields = await evaluate(`(() => {
    const modal = window.__t.modal();
    const value = (label) => [...modal.querySelectorAll('label')].find(x => x.textContent.trim().startsWith(label))?.nextElementSibling?.value || '';
    return { firm: value('Firm Name'), name: value('Auditor Name'), membership: value('Membership No.'), frn: value('FRN'), pan: value('PAN') };
  })()`);
  check('Auditor form reuses the own firm and partner from Settings', settingsAuditorPrefilled
    && settingsAuditorFields.membership === '987654' && settingsAuditorFields.frn === '123456W'
    && settingsAuditorFields.pan === 'AAAPS1234A', settingsAuditorFields);
  await evaluate(`window.__t.fill('Auditor Name', 'Synthetic Partner T088') && window.__t.fill('Membership No.', '123456')`);
  await evaluate(`window.__t.click('Save', window.__t.modal())`);
  await waitFor(`(window.__t.modal()?.innerText || '').includes('Synthetic Partner T088')`, 8000);
  await evaluate(`(window.__t.modal()?.querySelector('[aria-label="Close"]')?.click(), true)`);
  const t88AuditorShown = await waitFor(`(window.__t.card('master-auditors')?.innerText || '').includes('Synthetic Partner T088')`, 8000);
  check('T-088 Add auditor saves and the Auditors card lists the auditor', t88AuditorShown
    && (await fsg('auditor:list', entityId)).result?.some((a) => a.name === 'Synthetic Partner T088'), await t88Text('master-auditors'));
  await evaluate(`window.__t.click('Manage auditors')`);
  await waitFor(`(window.__t.modal()?.innerText || '').includes('Synthetic Partner T088')`, 5000);
  await evaluate(`window.__t.click('Delete', window.__t.modal())`);
  await waitFor(`!!document.querySelector('[data-testid="fsg-dialog"]')`, 5000);
  await evaluate(`([...document.querySelectorAll('[data-testid="fsg-dialog"] button')].pop()?.click(), true)`);
  await waitFor(`!(window.__t.modal()?.innerText || '').includes('Synthetic Partner T088')`, 8000);
  await evaluate(`(window.__t.modal()?.querySelector('[aria-label="Close"]')?.click(), true)`);
  check('T-088 Manage auditors > Delete removes the auditor and the card shows the empty state',
    await waitFor(`(window.__t.card('master-auditors')?.innerText || '').includes('No auditors added yet')`, 8000), await t88Text('master-auditors'));

  // Signing authorities: Add, then Manage > Delete
  await evaluate(`window.__t.click('Add signatory')`);
  await waitFor(`!!window.__t.modal()`, 5000);
  const t149PickerReady = await waitFor(`(() => {
    const select = window.__t.modal()?.querySelector('[aria-label="Select from Client Master"]');
    return select && [...select.options].some(o => o.textContent.includes('Synthetic Director A T149'))
      && [...select.options].some(o => o.textContent.includes('Synthetic Director B T149'))
      && ![...select.options].some(o => o.textContent.includes('Former Director T149'));
  })()`, 10000);
  check('T-149 new Signing Authority offers current client directors and excludes ended records', t149PickerReady,
    await evaluate(`window.__t.modal()?.innerText || ''`));
  await evaluate(`(() => {
    const select = window.__t.modal()?.querySelector('[aria-label="Select from Client Master"]');
    const option = [...(select?.options || [])].find(o => o.textContent.includes('Synthetic Director A T149'));
    if (!select || !option) return false;
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  const t149Prefilled = await waitFor(`(() => {
    const modal = window.__t.modal();
    const value = label => {
      const field = [...modal.querySelectorAll('label')].find(x => x.textContent.trim().startsWith(label))?.nextElementSibling;
      return field?.value || field?.querySelector('input')?.value || '';
    };
    return value('Name') === 'Synthetic Director A T149' && value('Designation') === 'Managing Director' && value('DIN') === '01234567';
  })()`, 5000);
  const t149Fields = await evaluate(`(() => {
    const modal = window.__t.modal();
    const value = label => {
      const field = [...modal.querySelectorAll('label')].find(x => x.textContent.trim().startsWith(label))?.nextElementSibling;
      return field?.value || field?.querySelector('input')?.value || '';
    };
    return { name: value('Name'), designation: value('Designation'), din: value('DIN') };
  })()`);
  check('T-149 selecting a client director prefills name, designation and DIN', t149Prefilled, t149Fields);
  await evaluate(`window.__t.click('Save', window.__t.modal())`);
  await waitFor(`(window.__t.modal()?.innerText || '').includes('Synthetic Director A T149')`, 8000);
  await evaluate(`(window.__t.modal()?.querySelector('[aria-label="Close"]')?.click(), true)`);
  const t149SavedSignatory = (await fsg('signatory:list', entityId)).result?.find(s => s.name === 'Synthetic Director A T149');
  check('T-149 Add signatory saves the selected client director',
    await waitFor(`(window.__t.card('master-signatories')?.innerText || '').includes('Synthetic Director A T149')`, 8000)
      && t149SavedSignatory?.designation === 'Managing Director' && t149SavedSignatory?.din === '01234567', t149SavedSignatory);
  const t149RegisterUnchanged = await evaluate(`globalThis.electronAPI.permanentFile.request({ action: 'history', clientId: ${JSON.stringify(client.id)} })`);
  check('T-149 importing a director into FSR leaves Client Master details unchanged',
    t149RegisterUnchanged.success && t149RegisterUnchanged.data.history.some(p => p.subjectId === 'director-t149-a'
      && p.attributes.name === 'Synthetic Director A T149' && p.attributes.din === '01234567'), t149RegisterUnchanged);
  await evaluate(`window.__t.click('Manage signatories')`);
  await waitFor(`(window.__t.modal()?.innerText || '').includes('Synthetic Director A T149')`, 5000);
  await evaluate(`window.__t.click('Delete', window.__t.modal())`);
  await waitFor(`!!document.querySelector('[data-testid="fsg-dialog"]')`, 5000);
  await evaluate(`([...document.querySelectorAll('[data-testid="fsg-dialog"] button')].pop()?.click(), true)`);
  await waitFor(`(async () => {
    const r = await globalThis.electronAPI.fsg.invoke('fsg:signatory:list', ${JSON.stringify(entityId)});
    return r.ok && !r.result?.some(s => s.name === 'Synthetic Director A T149');
  })()`, 8000);
  await evaluate(`(window.__t.modal()?.querySelector('[aria-label="Close"]')?.click(), true)`);
  check('T-149 Manage signatories > Delete removes the copied client director',
    await waitFor(`(window.__t.card('master-signatories')?.innerText || '').includes('No signing authorities added yet')`, 8000), await t88Text('master-signatories'));
  await evaluate(`window.__t.click('Add signatory')`);
  await waitFor(`!!window.__t.modal()`, 5000);
  await evaluate(`window.__t.fill('Name', 'Synthetic Manual Signatory T149')`);
  await evaluate(`window.__t.click('Save', window.__t.modal())`);
  const t149ManualSaved = await waitFor(`(window.__t.modal()?.innerText || '').includes('Synthetic Manual Signatory T149')`, 8000);
  check('T-149 manual signing-authority entry remains available', t149ManualSaved
    && (await fsg('signatory:list', entityId)).result?.some(s => s.name === 'Synthetic Manual Signatory T149'));
  await evaluate(`(window.__t.modal()?.querySelector('[aria-label="Close"]')?.click(), true)`);
  await evaluate(`window.__t.click('Manage signatories')`);
  await waitFor(`(window.__t.modal()?.innerText || '').includes('Synthetic Manual Signatory T149')`, 5000);
  await evaluate(`window.__t.click('Delete', window.__t.modal())`);
  await waitFor(`!!document.querySelector('[data-testid="fsg-dialog"]')`, 5000);
  await evaluate(`([...document.querySelectorAll('[data-testid="fsg-dialog"] button')].pop()?.click(), true)`);
  await waitFor(`(async () => {
    const r = await globalThis.electronAPI.fsg.invoke('fsg:signatory:list', ${JSON.stringify(entityId)});
    return r.ok && !r.result?.some(s => s.name === 'Synthetic Manual Signatory T149');
  })()`, 8000);
  await evaluate(`(window.__t.modal()?.querySelector('[aria-label="Close"]')?.click(), true)`);

  // Branch Master on the page: add, rename, delete
  await setInputValue('[aria-label="New branch name"]', 'Synthetic Branch T088');
  await evaluate(`window.__t.click('＋ Add branch')`);
  const t88BranchAdded = await waitFor(`[...document.querySelectorAll('[data-testid="branch-row"]')].some(r => r.innerText.includes('Synthetic Branch T088'))`, 8000);
  await evaluate(`window.__t.click('Rename', [...document.querySelectorAll('[data-testid="branch-row"]')].find(r => r.innerText.includes('Synthetic Branch T088')))`);
  await waitFor(`!!document.querySelector('[aria-label="New name for Synthetic Branch T088"]')`, 5000);
  await setInputValue('[aria-label="New name for Synthetic Branch T088"]', 'Synthetic Branch T088 Renamed');
  await evaluate(`window.__t.click('Save', document.querySelector('[aria-label="New name for Synthetic Branch T088"]').closest('tr'))`);
  const t88BranchRenamed = await waitFor(`[...document.querySelectorAll('[data-testid="branch-row"]')].some(r => r.innerText.includes('Synthetic Branch T088 Renamed'))`, 8000);
  await evaluate(`window.__t.click('Delete', [...document.querySelectorAll('[data-testid="branch-row"]')].find(r => r.innerText.includes('Synthetic Branch T088 Renamed')))`);
  await waitFor(`!!document.querySelector('[data-testid="fsg-dialog"]')`, 5000);
  await evaluate(`([...document.querySelectorAll('[data-testid="fsg-dialog"] button')].pop()?.click(), true)`);
  const t88BranchDeleted = await waitFor(`![...document.querySelectorAll('[data-testid="branch-row"]')].some(r => r.innerText.includes('Synthetic Branch T088'))`, 8000);
  check('T-088 Branch Master on the Auditee page adds, renames and deletes a branch', t88BranchAdded && t88BranchRenamed && t88BranchDeleted,
    { t88BranchAdded, t88BranchRenamed, t88BranchDeleted, list: (await fsg('tb:listBranchMaster', entityId)).result });

  // Edit Auditee: an identity field saves to the VERA client record (owner decision), then is restored
  const t88ClientAddress = () => evaluate(`globalThis.electronAPI.sqliteQuery({table:'clients',action:'select',columns:'*'}).then(r => r.data?.find(c => c.id === ${JSON.stringify(client.id)})?.address)`);
  const t88EditAddress = async (value) => {
    await evaluate(`window.__t.click('Edit', window.__t.card('master-auditee'))`);
    // Edit Auditee is the Edit Client workspace: the address is in the Locations & branches section, and Save changes is enabled once something changed.
    await waitFor(`!!window.__t.modal() && !!window.__t.modal().querySelector('textarea')`, 8000);
    await evaluate(`window.__t.click('Locations & branches', window.__t.modal())`);
    await evaluate(`window.__t.fill('Address', ${JSON.stringify(value)})`);
    await evaluate(`window.__t.click('Save changes', window.__t.modal())`);
    return waitFor(`!window.__t.modal()`, 8000);
  };
  const t88Saved = await t88EditAddress('2 Synthetic Lane, Bengaluru');
  const t88Address = await t88ClientAddress();
  check('T-088 Edit Auditee saves a changed address to the VERA client record and shows it on the page',
    t88Saved && t88Address === '2 Synthetic Lane, Bengaluru'
      && await waitFor(`(window.__t.card('master-auditee')?.innerText || '').includes('2 Synthetic Lane')`, 5000), { t88Saved, t88Address });
  await screenshot('t088-02-auditee-page-after-actions');
  await t88EditAddress('1 Example Road, Bengaluru');
  check('T-088 the client address is restored for the rest of the run', await t88ClientAddress() === '1 Example Road, Bengaluru');
  await evaluate(`(window.confirm = window.__confirm, true)`);

  // T-044: one-stop download / upload of every working of the active Trial Balance.
  await evaluate(`(document.querySelector('.fsg-root [role=tablist] > button[data-key="TB"]')?.click(), true)`);
  await waitFor(`document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]').length > 0`, 5000);
  await evaluate(`(document.querySelector('.fsg-root [role=menu] [role=menuitem][data-key="Upload TB"]')?.click(), true)`);
  // The Trial Balance screen is one merged screen: its Workings button opens a menu with the two items (they used to be two buttons).
  await waitFor(`!!document.querySelector('.fsg-root [role=toolbar][aria-label="Trial Balance"] button[aria-label="Workings"]')`, 10000);
  await evaluate(`(document.querySelector('.fsg-root [role=toolbar][aria-label="Trial Balance"] button[aria-label="Workings"]')?.click(), true)`);
  check('T-044 Upload TB offers Download all workings and Upload all workings', await waitFor(`!!document.querySelector('[role=menu] [role=menuitem][data-key="workings-download"]') && !!document.querySelector('[role=menu] [role=menuitem][data-key="workings-upload"]')`, 10000));
  await evaluate(`(document.querySelector('.fsg-root [role=toolbar][aria-label="Trial Balance"] button[aria-label="Workings"]')?.getAttribute('aria-expanded') === 'true' && document.querySelector('.fsg-root [role=toolbar][aria-label="Trial Balance"] button[aria-label="Workings"]').click(), true)`);

  const tbGrid = `document.querySelector('[data-testid="actual-tb-grid"]')`;
  const tbHeaders = `[...${tbGrid}.querySelectorAll('.ag-header-cell[col-id]')].map(e => e.getAttribute('col-id'))`;
  const beforeTBRows = JSON.stringify((await fsg('tb:rows', up.result.tb.id)).result);
  check('T-091 TB defaults to Ledger Name, opening/debit/credit/closing values and one actions column',
    await waitFor(`JSON.stringify(${tbHeaders}) === JSON.stringify(['name','opening_balance','debit','credit','closing_balance','actions'])`));
  check('T-091 TB selector formats dates and retains its source filename in a tooltip',
    await evaluate(`(() => { const s = document.querySelector('button[aria-label="Trial Balance"][aria-haspopup="menu"]'); return s?.title.includes('01-Apr-24 to 31-Mar-25') && s.title.includes('synthetic-tb.xlsx') })()`));
  for (const [width, height] of [[1280, 720], [1536, 864], [1920, 1080]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const fit = await waitFor(`(() => {
      const g = ${tbGrid}, t = document.querySelector('[role="toolbar"][aria-label="Trial Balance"]');
      if (!g || !t) return false;
      const v = g.querySelector('.ag-center-cols-viewport'), r = t.getBoundingClientRect();
      const controls = [...t.querySelectorAll('button, select')].map(e => e.getBoundingClientRect());
      return v && v.scrollWidth <= v.clientWidth + 1 && g.getBoundingClientRect().bottom <= innerHeight + 1
        && [...g.querySelectorAll('.ag-header-cell-text')].every(e => e.scrollWidth <= e.clientWidth)
        && controls.every(c => c.left >= r.left - 1 && c.right <= r.right + 1)
        && Math.max(...controls.map(c => c.top)) - Math.min(...controls.map(c => c.top)) < 8;
    })()`, 5000);
    check(`T-091 TB fits key columns and one-row toolbar at ${width}x${height}`, fit,
      await evaluate(`(() => { const g = ${tbGrid}, t = document.querySelector('[role="toolbar"][aria-label="Trial Balance"]'); return { gridWidth: g?.clientWidth, toolbar: t?.getBoundingClientRect().height, headers: ${tbHeaders} } })()`));
    await screenshot(`t091-tb-${width}`);
  }
  check('T-091 wide TB headers use full amount names',
    await waitFor(`JSON.stringify([...${tbGrid}.querySelectorAll('.ag-header-cell-text')].map(e => e.textContent.trim())) === JSON.stringify(['Ledger Name','Opening Balance','Debit','Credit','Closing Balance'])`));
  const resizeTBHeader = async (field, width) => {
    // Let the grid finish spreading its flexible columns over the new window size first: a drag that starts
    // mid-layout is lost.
    await waitFor(`(() => { const g = ${tbGrid}; const v = g?.querySelector('.ag-center-cols-viewport'), c = g?.querySelector('.ag-center-cols-container');
      return v && c && Math.abs(v.clientWidth - c.clientWidth) <= 2; })()`, 5000);
    await sleep(300);
    // The grid adds the mouse movement to the column's exact width, which can be fractional (the last flexible
    // column takes the remainder, e.g. 262.8 px), while the mouse moves in whole pixels. A drag that lands even a
    // fraction below the column's 120 px minimum is refused outright, so move by the smallest whole number of
    // pixels that does not go below the target; the column then ends within 1 px of it.
    const r = await evaluate(`(() => {
      const h = ${tbGrid}.querySelector('.ag-header-cell[col-id="${field}"]');
      const handle = h.querySelector('.ag-header-cell-resize').getBoundingClientRect();
      return { x: Math.round(handle.x + handle.width / 2), y: Math.round(handle.y + handle.height / 2), width: h.getBoundingClientRect().width };
    })()`);
    const move = Math.ceil(width - r.width);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', buttons: 1, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + move, y: r.y, button: 'left', buttons: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x + move, y: r.y, button: 'left', buttons: 0, clickCount: 1 });
  };
  await evaluate(`${tbGrid}.querySelector('.ag-header-cell[col-id="opening_balance"] .ag-header-cell-label').click()`);
  for (const [field, short, full] of [['opening_balance', 'OB', 'Opening Balance'], ['closing_balance', 'CB', 'Closing Balance']]) {
    await resizeTBHeader(field, 120);
    check(`T-091 narrow ${full} header abbreviates without clipping or losing sorting`,
      await waitFor(`(() => {
        const h = ${tbGrid}.querySelector('.ag-header-cell[col-id="${field}"]'), t = h?.querySelector('.ag-header-cell-text');
        return Math.abs(h?.clientWidth - 120) <= 1 && t?.textContent === '${short}' && t.scrollWidth <= t.clientWidth
          && ${tbGrid}.querySelector('.ag-header-cell[col-id="opening_balance"]').getAttribute('aria-sort') === 'ascending';
      })()`), await evaluate(`(() => {
        const h = ${tbGrid}.querySelector('.ag-header-cell[col-id="${field}"]'), t = h?.querySelector('.ag-header-cell-text');
        return { width: h?.clientWidth, text: t?.textContent, textWidth: t?.clientWidth, scroll: t?.scrollWidth,
          sort: ${tbGrid}.querySelector('.ag-header-cell[col-id="opening_balance"]')?.getAttribute('aria-sort') };
      })()`));
    await resizeTBHeader(field, 240);
    check(`T-091 widening ${full} restores its full header`,
      await waitFor(`(() => {
        const h = ${tbGrid}.querySelector('.ag-header-cell[col-id="${field}"]'), t = h?.querySelector('.ag-header-cell-text');
        return Math.abs(h?.clientWidth - 240) <= 1 && t?.textContent === '${full}' && t.scrollWidth <= t.clientWidth;
      })()`));
  }
  await cdp('Emulation.clearDeviceMetricsOverride');
  await setInputValue('.fsg-root input[aria-label="Search trial balance"]', 'ABC Traders');
  // T-088 phase 2: the Ledger details drawer replaces "Show all". A click on a ledger shows everything imported for it, beside the grid.
  // the search narrows the grid to the one ledger before it is clicked (the filter applies a moment after typing)
  await waitFor(`[...${tbGrid}.querySelectorAll('.ag-cell[col-id="name"]')].filter(e => e.textContent.trim() === 'ABC Traders').length === 1 && ${tbGrid}.querySelectorAll('.ag-center-cols-container .ag-row').length === 1`, 10000);
  await evaluate(`([...${tbGrid}.querySelectorAll('.ag-cell[col-id="name"]')].find(e => e.textContent.trim() === 'ABC Traders')?.click(), true)`);
  check('T-091 clicking a ledger opens the Ledger details drawer with its period and imported fields, without clearing search',
    await waitFor(`(() => { const d = document.querySelector('[aria-label="Ledger details"]'); return !!d && d.innerText.includes('ABC Traders') && /Period\\s+24-25/.test(d.innerText) && /Group path/i.test(d.innerText) && document.querySelector('.fsg-root input[aria-label="Search trial balance"]').value === 'ABC Traders' })()`),
    await evaluate(`document.querySelector('[aria-label="Ledger details"]')?.innerText`));
  check('T-091 a blank imported row period displays the TB header financial year in the drawer',
    await evaluate(`/Period\\s+24-25/.test(document.querySelector('[aria-label="Ledger details"]')?.innerText || '')`));
  await evaluate(`(document.querySelector('[aria-label="Ledger details"] button[aria-label="Close details"]')?.click(), true)`);
  check('T-091 closing the drawer leaves the five key fields, with row icons accessible and no Show all button',
    await waitFor(`!document.querySelector('[aria-label="Ledger details"]') && !${tbHeaders}.includes('period') && ![...document.querySelectorAll('.fsg-root button')].some(b => b.textContent.trim() === 'Show all') && !!${tbGrid}.querySelector('button[aria-label="Add remark for ABC Traders"]') && !!${tbGrid}.querySelector('button[aria-label="Delete ABC Traders"]')`));
  await evaluate(`${tbGrid}.querySelector('button[aria-label="Add remark for ABC Traders"]').click()`);
  check('T-091 compact remark icon opens the existing editor', await waitFor(`!!document.querySelector('.fsg-root .modal-backdrop textarea')`));
  await clickFsgButton('Cancel');
  await evaluate(`${tbGrid}.querySelector('button[aria-label="Delete ABC Traders"]').click()`);
  check('T-091 compact delete icon still requires confirmation', await waitFor(`document.querySelector('.fsg-root .modal-backdrop')?.innerText.includes('Delete Row?')`));
  await clickFsgButton('Cancel');
  await setInputValue('.fsg-root input[aria-label="Search trial balance"]', '');
  await evaluate(`${tbGrid}.querySelector('button[aria-label="Add Trial Balance row"]').click()`);
  check('T-091 grid plus opens the existing Add Manual Row dialog',
    await waitFor(`document.querySelector('.fsg-root .modal-backdrop')?.innerText.includes('Add Manual Row')`));
  await clickFsgButton('Cancel');
  check('T-091 toggling columns and cancelling actions leaves original rows unchanged',
    JSON.stringify((await fsg('tb:rows', up.result.tb.id)).result) === beforeTBRows);
  await evaluate(`${tbGrid}.querySelector('button[aria-label="Add Trial Balance row"]').click()`);
  await waitFor(`!!document.querySelector('.fsg-root .modal-backdrop input')`);
  await evaluate(`window.__t.fill('Ledger Name', 'Synthetic T091 row')`);
  await clickFsgButton('Add Row');
  check('T-091 grid plus saves a manual row through the existing IPC',
    await waitFor(`!!${tbGrid}.querySelector('button[aria-label="Delete Synthetic T091 row"]')`)
      && (await fsg('tb:rows', up.result.tb.id)).result.some(r => r.name === 'Synthetic T091 row'));
  await evaluate(`${tbGrid}.querySelector('button[aria-label="Delete Synthetic T091 row"]').click()`);
  await waitFor(`!!document.querySelector('.fsg-root .modal-backdrop')`);
  await clickFsgButton('Yes, Delete');
  check('T-091 confirmed icon deletion removes only the added synthetic row',
    await waitFor(`!${tbGrid}.querySelector('button[aria-label="Delete Synthetic T091 row"]')`)
      && JSON.stringify((await fsg('tb:rows', up.result.tb.id)).result) === beforeTBRows);

  // T-088 (owner brief, merged Trial Balance screens): two menu items, old keys still work, Mapped Trial Balance has four views,
  // read-only Remarks and Adjustments, one toolbar, and the Pass AJE dialog.
  const menuItems = `JSON.stringify([...document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]')].map(b => b.textContent.trim()).filter(Boolean))`;
  await evaluate(`(document.querySelector('.fsg-root [role=tablist] > button[data-key="TB"]')?.click(), true)`);
  await waitFor(`document.querySelectorAll('.fsg-root [role=menu] [role=menuitem]').length > 0`, 5000);
  check('T-088 the Trial Balance menu has exactly two items: Trial Balance and Mapped Trial Balance',
    await evaluate(menuItems) === JSON.stringify(['Trial Balance', 'Mapped Trial Balance']), await evaluate(menuItems));
  await evaluate(`(document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })), true)`);
  const mappedView = `document.querySelector('[data-testid="mapped-tb-grid"]')?.getAttribute('data-view')`;
  check('T-088 the old key R (Mapped TB (Remarks)) still opens Mapped Trial Balance on its Remarks tab', await waitFor(`${mappedView} === 'Remarks'`, 15000), await evaluate(mappedView));
  check('T-088 Mapped Trial Balance has the views Mapping, Adjustments, Remarks and Custom',
    await evaluate(`JSON.stringify([...document.querySelectorAll('.fsg-root [role=tablist][aria-label="Mapped Trial Balance views"] [role=tab]')].map(b => b.textContent.trim()))`) === JSON.stringify(['Mapping', 'Adjustments', 'Remarks', 'Custom']));
  check('T-088 the Remarks view is read only: no remark button, no editor, every remark column present',
    await waitFor(`(() => { const g = document.querySelector('[data-testid="mapped-tb-grid"]'); if (!g) return false;
      const heads = [...g.querySelectorAll('.ag-header-cell-text')].map(e => e.textContent.trim());
      return ['TB remark', 'BS remark', 'P&L remark', 'Notes remark', 'Annexure remark'].every(h => heads.includes(h)) && !g.querySelector('.ag-cell button, .ag-cell textarea, .ag-cell-inline-editing') })()`, 15000));
  await evaluate(`(document.querySelector('[role=tab][data-view="Mapping"]')?.click(), true)`);
  check('T-088 Mapping view: toolbar holds Add Ledger, Pass AJE, Export, split Run Auto-Mapping and the more menu; filters show All, High, Medium, Low and the review meter',
    await waitFor(`(() => { const t = document.querySelector('[role=toolbar][aria-label="Mapped Trial Balance actions"]'); const f = document.querySelector('[role=group][aria-label="Filters"]');
      if (!t || !f) return false; const txt = t.innerText; const ft = f.innerText;
      return /Add Ledger/.test(txt) && /Pass AJE/.test(txt) && /Export/.test(txt) && /Run Auto-Mapping/.test(txt) && !!t.querySelector('button[aria-label="Run options"]') && !!t.querySelector('button[aria-label="More actions"]')
        && !!f.querySelector('button[aria-label="Filter ledgers"]') && /Reviewed \\d+ of \\d+/.test(f.textContent) })()`, 15000));
  check('T-088 a mapped row has one contextual action button and a row menu, and Clear Mappings is no longer beside Download Excel',
    await waitFor(`(() => { const g = document.querySelector('[data-testid="mapped-tb-grid"]'); const row = g?.querySelector('.ag-pinned-right-cols-container .ag-row[row-index="0"]'); if (!row) return false;   // Action is pinned right
      const acts = row.querySelectorAll('button[data-row-action]'); return acts.length === 1 && ['Resolve', 'Review', 'Override', 'Approve'].includes(acts[0].dataset.rowAction) && (acts[0].dataset.rowAction === 'Override') === /^(Unmapped|✓ Approved)$/.test(row.querySelector('[col-id="status"]')?.textContent.trim() || '') && !!row.querySelector('button[aria-label^="Row menu for"]')
        && ![...document.querySelectorAll('[role=toolbar][aria-label="Mapped Trial Balance actions"] > button')].some(b => /Clear Mappings|Download Excel/.test(b.textContent)) })()`, 15000));
  await evaluate(`(document.querySelector('[role=tab][data-view="Adjustments"]')?.click(), true)`);
  check('T-088 Adjustments view: the Adj Dr and Adj Cr columns are read only (lock in the header, no editor opens)',
    await waitFor(`(() => { const g = document.querySelector('[data-testid="mapped-tb-grid"]'); if (!g) return false;
      const heads = [...g.querySelectorAll('.ag-header-cell-text')].map(e => e.textContent.trim());
      const cell = g.querySelector('.ag-cell[col-id="adj_debit"]'); if (cell) { cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); cell.click() }
      return heads.some(h => h.startsWith('🔒') && /Debit/.test(h)) && heads.some(h => h.startsWith('🔒') && /Credit/.test(h)) && !g.querySelector('.ag-cell-inline-editing') })()`, 15000));
  await evaluate(`(Array.from(document.querySelectorAll('[role=toolbar][aria-label="Mapped Trial Balance actions"] button')).find(b => b.textContent.trim() === 'Pass AJE')?.click(), true)`);
  check('T-088 Pass AJE opens: number locked, date at the period end, reason required, Post disabled until the entry balances',
    await waitFor(`(() => { const d = document.querySelector('[data-testid="aje-dialog"]'); if (!d) return false;
      const no = d.querySelector('#aje-no'), date = d.querySelector('#aje-date'), post = d.querySelector('[data-testid="aje-post"]');
      return no?.readOnly && /^AJE-001$/.test(no.value) && date?.value === '2025-03-31' && date.min === '2024-04-01' && date.max === '2025-03-31'
        && d.querySelector('#aje-reason')?.getAttribute('aria-required') === 'true' && post?.disabled && !d.querySelector('[data-testid="aje-not-connected"]') })()`, 10000),
    await evaluate(`document.querySelector('[data-testid="aje-dialog"]')?.innerText.slice(0, 400)`));
  await evaluate(`(document.querySelector('[data-testid="aje-dialog"] button[aria-label="Close"]')?.click(), true)`);
  check('T-088 Pass AJE closes without a prompt when nothing was entered', await waitFor(`!document.querySelector('[data-testid="aje-dialog"]')`, 5000));

  check('Statement of Profit and Loss renders', pl, (await evaluate(`document.querySelector('.fsg-root')?.innerText || ''`)).slice(0, 1200));
  check('T-055 the Exception report is shown as Check Control', await clickFsgButton('Check Control') && await waitFor(`/Check Control/.test(document.querySelector('.fsg-root h2')?.textContent || '') && !/variance/i.test(document.querySelector('.fsg-root')?.innerText || '')`, 15000));
  check('T-054 CFS: the toolbar is one line with every button in view', await clickFsgButton('CFS') && await waitFor(`(() => { const t = document.querySelector('.fsg-root .fsg-stmt-toolbar'); if (!t) return false; const r = t.getBoundingClientRect(); return t.scrollWidth <= t.clientWidth + 1 && r.height < 48 && [...t.querySelectorAll('button, select')].every(b => { const x = b.getBoundingClientRect(); return x.height <= 32 && x.left >= r.left - 1 && x.right <= r.right + 1 }) })()`, 15000),
    await evaluate(`(() => { const t = document.querySelector('.fsg-root .fsg-stmt-toolbar'); return t ? { scroll: t.scrollWidth, client: t.clientWidth, height: t.getBoundingClientRect().height } : null })()`));
  check('T-060 CFS: the toolbar no longer repeats "Cash Flow Statement"', await evaluate(`!document.querySelector('.fsg-root .fsg-stmt-title') && !/^(Balance Sheet|Profit & Loss|Cash Flow Statement)/.test((document.querySelector('.fsg-root .fsg-stmt-toolbar')?.innerText || '').trim())`));
  check('Review Financials tab can be opened', await clickFsgButton('Review Financials'));
  const gen = await waitFor(`/PDF|Excel/.test(document.querySelector('.fsg-root')?.innerText || '')`, 20000);
  await screenshot('04-generate-financials');
  check('Review Financials screen renders', gen);
  check('Cloudtail MCA publishing card and controls are removed', await evaluate(`!document.querySelector('.fsg-root').innerText.includes('Cloudtail') && ![...document.querySelectorAll('.fsg-root button')].some(b=>b.textContent.includes('Publish to'))`));
  await openSigningDialog();
  check('signing Place defaults to the VERA firm profile and ignores old global preference',
    await waitFor(`document.querySelector('#fsg-signing-place')?.value === 'Chennai'`));
  await setInputValue('#fsg-signing-place', 'Mumbai');
  check('signing Place is editable without changing the firm profile',
    await evaluate(`document.querySelector('#fsg-signing-place')?.value === 'Mumbai'`) && await firmPlace() === 'Chennai');
  await clickFsgButton('Cancel');
  await openSigningDialog();
  check('manual signing Place survives reopening the export dialog',
    await evaluate(`document.querySelector('#fsg-signing-place')?.value === 'Mumbai'`));
  await clickFsgButton('Cancel');
  const errorBoundary = await evaluate(`document.body.innerText.includes('Something went wrong')`);
  check('no error boundary inside the module', !errorBoundary);

  // Old route and shortcut
  await goto('#/financial-review');
  check('old /financial-review route redirects', (await evaluate('location.hash')).includes('/financial-statement-review'));
  await goto('#/');
  await evaluate(`(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true })), true)`);
  await sleep(1200);
  check('Ctrl+B opens Financial Statement Review', (await evaluate('location.hash')).includes('/financial-statement-review'));

  // Other VERA screens still render
  for (const [hash, name, marker] of [
    ['#/', 'dashboard', /Dashboard|Engagement/i],
    ['#/audit-execution', 'audit-execution', /Audit|Program|Procedure/i],
    ['#/materiality', 'materiality', /Materiality/i],
    ['#/audit-report', 'audit-report', /Audit Report|Report/i],
    ['#/tax-audit', 'tax-audit', /Tax Audit|3CD/i],
    ['#/audit-tools', 'vera-tools', /Tally|Tools/i],
    ['#/evidence', 'evidence', /Evidence/i],
  ]) {
    await goto(hash);
    await sleep(800);
    const text = await bodyText();
    await screenshot(`10-${name}`);
    check(`${name} screen still renders`, marker.test(text) && !/Something went wrong|404|Page not found/i.test(text), text.slice(0, 300));
  }
  await closeApp();

  // ── Second launch: persistence ──────────────────────────────────────────
  await launch();
  await sleep(1500);
  check('no legacy-table work on the second start', !/Legacy trial balance tables removed/.test(stdout));
  const relogin = await openAsUser('fsg-admin@example.invalid', password, engagement, '#/financial-statement-review');
  check('login after restart', relogin);
  const tbs = await fsg('tb:list', entityId);
  check('trial balance persisted across restart', tbs.ok && tbs.result.length === 1 && tbs.result[0].row_count === 9, tbs);
  const mapped = await fsg('mappedTB:rows', up.result.tb.id);
  check('mapping persisted across restart', mapped.ok && mapped.result.length === 9, mapped.ok ? mapped.result.length : mapped);
  const reopened = await waitFor(`document.querySelector('.fsg-root') && document.body.innerText.includes('Review Financials')`, 30000);
  await sleep(1500);
  await clickFsgButton('BS');
  const bsAgain = await waitFor(`/Share capital|Shareholders/i.test(document.querySelector('.fsg-root')?.innerText || '')`, 30000);
  await screenshot('05-balance-sheet-after-restart');
  check('Balance Sheet renders after restart', reopened && bsAgain);
  await clickFsgButton('Review Financials');
  await openSigningDialog();
  check('restart uses the saved firm Place instead of the previous export override',
    await waitFor(`document.querySelector('#fsg-signing-place')?.value === 'Chennai'`));
  await clickFsgButton('Cancel');
  await fsg('entityPeriod:finalise', periodId, 'Recorded final place', '2026-11-10');
  await openSigningDialog();
  check('finalised year retains its recorded signing Place',
    await waitFor(`document.querySelector('#fsg-signing-place')?.value === 'Recorded final place' && document.querySelector('#fsg-signing-place')?.disabled`));
  await clickFsgButton('Cancel');
  await fsg('entityPeriod:unlock', periodId);
  await goto('#/settings?section=firm-profile');
  await waitFor(`document.querySelector('#admin-firm-place')?.value === 'Chennai'`);
  await setInputValue('#admin-firm-place', '');
  await evaluate(`([...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Firm Settings').click(), true)`);
  await waitFor(`globalThis.electronAPI.sqliteQuery({table:'firm_settings',action:'select',columns:'*'}).then(r => r.data?.[0]?.place === null)`);
  await goto('#/financial-statement-review');
  await clickFsgButton('Review Financials');
  await openSigningDialog();
  check('missing firm Place stays blank and requires manual entry before export',
    await evaluate(`document.querySelector('#fsg-signing-place')?.value === '' && [...document.querySelectorAll('.fsg-root button')].some(b => b.textContent.trim() === 'Continue' && b.disabled)`));
  await clickFsgButton('Cancel');
  await closeApp();

  // ── Database file ───────────────────────────────────────────────────────
  const db = inspectDatabase();
  check('legacy schedule_iii_config / tb_new_* tables are gone', db.legacyTables.length === 0, db.legacyTables);
  // Orphan clean-up (2 Dec 2026): the unused engagement_trial_balance_* tables are dropped when empty.
  check('shared trial balance table is kept and unused engagement TB tables are gone',
    db.sharedTables.length === 1 && db.sharedTables[0] === 'trial_balance_lines', db.sharedTables);
  check('existing client data survived the upgrade', db.existingClient);
  check('FSG tables exist with the saved data', db.fsgTables === 6 && db.tbRows === 9 && db.mappedRows === 9, db);
  check('database integrity and foreign keys', db.integrity === 'ok' && db.fk === 0, db);

  // T-024: exercise fallback categories through the real preload and screens.
  await launch();
  await openAsUser('fsg-admin@example.invalid', password, engagement, '#/financial-statement-review');
  let fallbackEngagement;
  for (const constitution of ['company','partnership']) {
    const fc = await insert('clients', { name: `Synthetic Fallback ${constitution}`, constitution });
    fallbackEngagement = await insert('engagements', { name:`Fallback ${constitution} FY 2024-25`,client_id:fc.id,client_name:fc.name,financial_year:'2024-25',engagement_type:'statutory',created_by:signup.data.user_id });
    const context = await fsg('context:open',fallbackEngagement.id);
    const fallbackLedger = (name,amount,type) => ({ ...ledger(name,'ZZ Unrecognised hierarchy','ZZ Unrecognised hierarchy',amount),trial_balance_type:type });
    const trialRows = [fallbackLedger('ZZ asset',-130000,'assets'),fallbackLedger('ZZ liability',constitution==='company'?100000:99000,'liabilities'),fallbackLedger('ZZ income',60000,'income'),fallbackLedger('ZZ expense',-30000,'expenses')];
    if (constitution==='partnership') trialRows.push({...ledger('Capital','Capital Account','Capital Account',1000),trial_balance_type:'liabilities'});
    const upload = await fsg('tb:uploadRealBooks',{entityId:context.result.entity.id,entityPeriodId:context.result.entityPeriodId,fileName:'fallback.xlsx',tbRows:trialRows});
    await fsg('mappedTB:run',upload.result.tb.id,rs.id,{});
    const mappedFallback = await fsg('mappedTB:rows',upload.result.tb.id);
    check(`T-024 ${constitution}: known-ALIE rows persist as terminal low-confidence fallbacks`,mappedFallback.ok
      && mappedFallback.result.filter(r=>r.status==='auto_low' && !r.mapping2_resultant && !r.mapping3_resultant).length===4);
    await openAsUser('fsg-admin@example.invalid',password,fallbackEngagement,'#/financial-statement-review');
    await clickFsgButton('BS');
    check(`T-024 ${constitution}: Balance Sheet shows fallback equity and source figures`,await waitFor(`document.querySelector('.fsg-root')?.innerText.includes('Uncategorised Equity and Liabilities') && document.querySelector('.fsg-root')?.innerText.includes('1,30,000')`));
    await screenshot(`06-fallback-bs-${constitution}`);
    await clickFsgButton('PL');
    check(`T-024 ${constitution}: P&L shows unresolved income and expenses`,await waitFor(`document.querySelector('.fsg-root')?.innerText.includes('Uncategorised Income') && document.querySelector('.fsg-root')?.innerText.includes('Uncategorised Expenses')`));
    await screenshot(`07-fallback-pl-${constitution}`);
  }
  await closeApp();
  await launch();
  await openAsUser('fsg-admin@example.invalid',password,fallbackEngagement,'#/financial-statement-review');
  await clickFsgButton('BS');
  check('T-024 fallback data and labels survive application restart',await waitFor(`document.querySelector('.fsg-root')?.innerText.includes('Uncategorised Equity and Liabilities') && document.querySelector('.fsg-root')?.innerText.includes('1,30,000')`));
  // Non-company Policy uses the same two sections, without company boilerplate.
  {
    const pc = (await fsg('context:open', fallbackEngagement.id)).result;
    await clickFsgButton('A/c Policy');
    const tabs = `document.querySelector('.fsg-root [role="tablist"][aria-label="General Notes sections"]')`;
    const choose = label => evaluate(`([...${tabs}.querySelectorAll('button')].find(b=>b.textContent.startsWith(${JSON.stringify(label)}))?.click(),true)`);
    const count = `document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]').length`;
    check('Non-company Policy has both tabs and eight accounting policies', await waitFor(`!!${tabs} && ${count} === 8`,10000));
    await choose('Additional Regulatory Information');
    check('Non-company regulatory tab has Related Party and Contingent Liability with lettering restarted',await waitFor(`(() => {const p=document.querySelector('.fsg-root .fsg-policy-points'); const h=[...p.querySelectorAll('input[type=text]')].map(x=>x.value); return ${count}===2 && h.join('|')==='Related Party Transaction|Contingent Liability' && p.innerText.includes('(a)')})()`,5000));
    const before = (await fsg('generalNotes:get',pc.entity.id,pc.entityPeriodId)).result;
    await evaluate(`([...document.querySelectorAll('.fsg-root button')].find(b=>b.textContent.includes('Add Point')).click(),true)`);
    await waitFor(`${count}===3`,5000);
    await sleep(1000);
    const added = (await fsg('generalNotes:get',pc.entity.id,pc.entityPeriodId)).result;
    check('Non-company Add Point saves into regulatory information without changing prior disclosures', added?.regulatoryStart===8 && added.points.length===11 && JSON.stringify(added.points.slice(0,10))===JSON.stringify(before.points));
    // An empty second section remains visible and accepts its first point.
    await fsg('generalNotes:save',pc.entity.id,pc.entityPeriodId,{...before,points:before.points.slice(0,8),regulatoryStart:8});
    await clickFsgButton('BS'); await clickFsgButton('A/c Policy');
    await waitFor(`!!${tabs}`,10000); await choose('Additional Regulatory Information');
    check('Non-company empty regulatory tab survives save/reopen',await waitFor(`${count}===0 && !!${tabs}`,5000));
    await screenshot('non-company-policy-sections');
    await evaluate(`([...document.querySelectorAll('.fsg-root button')].find(b=>b.textContent.includes('Add Point')).click(),true)`);
    check('Non-company empty regulatory tab accepts its first editable point',await waitFor(`${count}===1 && !!document.querySelector('.fsg-root .fsg-policy-points [contenteditable="true"]')`,5000));
    await sleep(1000);
    const filled = (await fsg('generalNotes:get',pc.entity.id,pc.entityPeriodId)).result;
    check('Non-company first added disclosure retains the saved category boundary',filled?.regulatoryStart===8 && filled.points.length===9);
  }
  // T-025: exercise investment tables with real mapped identities and controlled selections.
  const ic = await insert('clients', { name: 'Synthetic Investments Company', constitution: 'company' });
  const ie = await insert('engagements', { name: 'Investment disclosure FY 2024-25', client_id: ic.id, client_name: ic.name, financial_year: '2024-25', engagement_type: 'statutory', created_by: signup.data.user_id });
  const ictx = (await fsg('context:open', ie.id)).result;
  const iu = await fsg('tb:uploadRealBooks', { entityId: ictx.entity.id, entityPeriodId: ictx.entityPeriodId, fileName: 'investments.xlsx', tbRows: [
    ledger('UI Equity Ledger', 'Investments', 'Investments', -100000),
    ledger('UI Firm Ledger', 'Investments', 'Investments', -50000),
    ledger('UI Current Ledger', 'Investments', 'Investments', -20000),
    ledger('UI Capital', 'Capital Account', 'Capital Account', 170000),
  ] });
  await fsg('mappedTB:run', iu.result.tb.id, rs.id, {});
  const im = (await fsg('mappedTB:rows', iu.result.tb.id)).result;
  for (const [name, l1, l2, l3] of [
    ['UI Equity Ledger', 'Non-current assets', 'Non-current investments', 'Investments in Equity Instruments'],
    ['UI Firm Ledger', 'Non-current assets', 'Non-current investments', 'Investments in partnership firms'],
    ['UI Current Ledger', 'Current assets', 'Current investments', 'Investments in Mutual Funds'],
  ]) await fsg('mappedTB:override', im.find(r => r.ledger_name === name || r.name === name).id, { mapping1_resultant: l1, mapping2_resultant: l2, mapping3_resultant: l3, override_note: 'Synthetic T-025 UI fixture' });
  await openAsUser('fsg-admin@example.invalid', password, ie, '#/financial-statement-review');
  await clickFsgButton('Notes');
  const openInvestment = async noncurrent => {
    await waitFor(`Boolean([...document.querySelectorAll('[id^="note-"]')].find(n => /Note \\d+: ${noncurrent ? 'Non-current' : 'Current'} investments/i.test(n.querySelector('button')?.textContent || '')))`);
    await evaluate(`(() => {const n=[...document.querySelectorAll('[id^="note-"]')].find(n=>/Note \\d+: ${noncurrent ? 'Non-current' : 'Current'} investments/i.test(n.querySelector('button')?.textContent||'')); [...n.querySelectorAll('button')].find(b=>b.textContent.includes('Fill Details')).click(); return true})()`);
    return waitFor(`Boolean(document.querySelector('[role="dialog"] [data-testid="investment-entry"]'))`);
  };
  check('T-025 Investments Fill Details opens from the mapped note', await openInvestment(true));
  check('T-025 ledger dropdowns contain only the respective investment subclass', await evaluate(`(() => {const s=[...document.querySelectorAll('[role="dialog"] select[aria-label="Name of Ledger"]')];return s.length===2 && s.every(e=>e.options.length===1) && s.some(e=>e.options[0].text.includes('UI Equity Ledger')) && s.some(e=>e.options[0].text.includes('UI Firm Ledger'))})()`));
  await setInputValue('[aria-label="Printed investee name"]', 'Printed UI Company');
  await setInputValue('[aria-label="No of Shares CY"]', '1000');
  await setInputValue('[aria-label="New investment category"]', 'UI Custom Category');
  await evaluate(`([...document.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent.includes('Add category')).click(),true)`);
  check('T-025 Add category updates category choices and partnership has Add partner', await evaluate(`document.querySelector('select[aria-label="Category"]').innerText.includes('UI Custom Category') && [...document.querySelectorAll('[role="dialog"] button')].some(b=>b.textContent.includes('Add partner'))`));
  await screenshot('09-investment-fill-details');
  await evaluate(`([...document.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent==='Save draft details').click(),true)`);
  await waitFor(`!document.querySelector('[role="dialog"]')`);
  await openInvestment(true);
  check('T-025 saved investment details reopen with printed name and number of shares', await evaluate(`document.querySelector('[aria-label="Printed investee name"]').value==='Printed UI Company' && document.querySelector('[aria-label="No of Shares CY"]').value==='1000'`));
  await evaluate(`(document.querySelector('[aria-label="Close investments"]').click(),true)`);
  await openInvestment(false);
  check('T-025 current investment form has no trade/other field and no non-current ledgers', await evaluate(`!document.querySelector('[aria-label="Trade / other"]') && document.querySelector('select[aria-label="Name of Ledger"]').options.length===1 && document.querySelector('select[aria-label="Name of Ledger"]').innerText.includes('UI Current Ledger')`));
  await screenshot('10-current-investment-fill-details');
  await evaluate(`(document.querySelector('[aria-label="Close investments"]').click(),true)`);
  await fsg('entityPeriod:lock', ictx.entityPeriodId);
  await openInvestment(true);
  check('T-025 locked financial year opens investment details read-only', await evaluate(`document.querySelector('[role="dialog"] fieldset').disabled`));
  await closeApp();
  await launch();
  await openAsUser('fsg-admin@example.invalid', password, ie, '#/financial-statement-review');
  const persistedInvestments = await fsg('investments:list', { entityPeriodId: ictx.entityPeriodId, tbId: iu.result.tb.id });
  check('T-025 investment details persist after full application restart', persistedInvestments.ok && persistedInvestments.result.noncurrent.entries.some(e => e.companyName === 'Printed UI Company' && Number(e.quantityCY) === 1000));
  // T-026: missing ALIE stays prominently visible but never disables statement generation.
  const ac = await insert('clients', { name: 'Synthetic Missing ALIE Company', constitution: 'company' });
  const ae = await insert('engagements', { name: 'Missing ALIE FY 2024-25', client_id: ac.id, client_name: ac.name, financial_year: '2024-25', engagement_type: 'statutory', created_by: signup.data.user_id });
  const actx = (await fsg('context:open', ae.id)).result;
  const au = await fsg('tb:uploadRealBooks', { entityId: actx.entity.id, entityPeriodId: actx.entityPeriodId, fileName: 'missing-alie.xlsx', tbRows: [
    { ...ledger('ZZ ALIE debit', 'ZZ Unknown hierarchy', 'ZZ Unknown hierarchy', -100), trial_balance_type: 'unknown' },
    { ...ledger('ZZ ALIE credit', 'ZZ Unknown hierarchy', 'ZZ Unknown hierarchy', 250), trial_balance_type: 'unknown' },
    { ...ledger('ZZ ALIE zero', 'ZZ Unknown hierarchy', 'ZZ Unknown hierarchy', 0), trial_balance_type: 'unknown' },
    ledger('Cash', 'Cash-in-Hand', 'Current Assets', -1000),
    ledger('Equity Share Capital', 'Capital Account', 'Capital Account', 850),
  ] });
  await fsg('mappedTB:run', au.result.tb.id, rs.id, {});
  const stockSave = await fsg('tb:saveStock', { tbId: au.result.tb.id, stockData: { pyOpening: { 'Stock-in-Trade': 123456789.12 }, pyClosing: { 'Stock-in-Trade': 98765432.10 } } });
  check('T-026 separately entered PY stock is saved but not returned as missing ALIE', stockSave.ok && (await fsg('financials:getMissingAlie', au.result.tb.id)).result.length === 3);
  await openAsUser('fsg-admin@example.invalid', password, ae, '#/financial-statement-review');
  await clickFsgButton('BS');
  check('T-026 BS shows mandatory ALIE warning at top and bottom with gross debit/credit while excluding fully nil items', await waitFor(`document.querySelector('[data-testid="missing-alie-top"]')?.innerText.includes('ALIE classification missing for 2 ledgers.') && document.querySelector('[data-testid="missing-alie-top"]').innerText.includes('Debit 100.00') && document.querySelector('[data-testid="missing-alie-bottom"]')?.innerText.includes('Credit 250.00')`));
  { const st = await evaluate(`(() => {const box=document.querySelector('[data-testid="missing-alie-top"]');if(!box)return {none:true};const s=getComputedStyle(box);const t=box.querySelector('[data-testid="missing-alie-title"]');return {color:s.color,border:s.borderTopWidth,weight:t?Number(getComputedStyle(t).fontWeight):0,title:t?t.innerText:''}})()`);
    check('T-026 / T-085 missing-ALIE notice is red, in the house warning style, with a bold title', !!st && st.color === 'rgb(185, 28, 28)' && parseFloat(st.border) > 0 && parseFloat(st.border) < 1.5 && st.weight >= 700 && /ALIE not found/.test(st.title), st) }
  check('T-026 missing ALIE remains a warning without a provisional liability head', await evaluate(`![...document.querySelectorAll('td')].some(c=>c.textContent.trim()==='ALIE MISSING') && document.querySelector('[data-testid="missing-alie-top"]').innerText.includes('excluded from the Balance Sheet and Profit and Loss')`));
  check('T-026 ledger names and closing balances are visible without expanding details', await evaluate(`(() => {const list=document.querySelector('[data-testid="missing-alie-ledgers"]');return !!list && list.getBoundingClientRect().height>0 && list.innerText.includes('ZZ ALIE debit') && list.innerText.includes('ZZ ALIE credit') && !list.innerText.includes('ZZ ALIE zero') && !list.innerText.includes('PY Opening Stock') && !list.innerText.includes('PY Closing Stock') && !document.querySelector('[data-testid="missing-alie-top"]').innerText.includes('P&L classification pending')})()`));
  await screenshot('11-missing-alie-bs');
  await clickFsgButton('PL');
  check('T-026 P&L also shows the ALIE warning at both ends', await waitFor(`!!document.querySelector('[data-testid="missing-alie-top"]') && !!document.querySelector('[data-testid="missing-alie-bottom"]')`));
  await screenshot('12-missing-alie-pl');
  await evaluate(`([...document.querySelectorAll('[data-testid="missing-alie-top"] button')].find(b=>b.textContent.includes('Resolve ALIE')).click(),true)`);
  check('T-026 Resolve ALIE opens the existing rectification workflow', await waitFor(`document.querySelector('.fsg-root')?.innerText.includes('ALIE missing') && document.querySelector('.fsg-root')?.innerText.includes('ZZ ALIE debit')`));
  await clickFsgButton('Annex');
  check('T-026 Annexures remain available and retain the ALIE exception warning', await waitFor(`!!document.querySelector('[data-testid="missing-alie-top"]')`));
  await clickFsgButton('Review Financials');
  await openSigningDialog();
  check('T-026 missing ALIE does not block opening the Excel export flow', await waitFor(`Boolean(document.querySelector('#fsg-signing-place'))`));
  await clickFsgButton('Cancel');
  await clickFsgButton('Download PDF');
  check('T-026 missing ALIE does not block opening the PDF export flow', await waitFor(`Boolean(document.querySelector('#fsg-signing-place'))`));
  await clickFsgButton('Cancel');
  await closeApp();
  await launch();
  await openAsUser('fsg-admin@example.invalid', password, ae, '#/financial-statement-review');
  await clickFsgButton('BS');
  check('T-026 mandatory ALIE warning survives restart without a dismiss/acknowledge bypass', await waitFor(`document.querySelector('[data-testid="missing-alie-top"]')?.innerText.includes('ALIE classification missing for 2 ledgers.')`));
  const alieMapped = (await fsg('mappedTB:rows', au.result.tb.id)).result;
  for (const row of alieMapped.filter(r => (r.ledger_name || r.name || '').startsWith('ZZ ALIE') && !(r.ledger_name || r.name).includes('zero'))) {
    const credit = (row.ledger_name || row.name).includes('credit');
    await fsg('mappedTB:override', row.id, { mapping1_resultant: credit ? "Shareholders' funds" : 'Current assets', mapping2_resultant: credit ? 'Share capital' : 'Cash and bank balances', mapping3_resultant: '', override_note: 'Synthetic T-026 ALIE resolution' });
  }
  await clickFsgButton('PL');
  check('T-026 warning clears after all ALIE classifications are actually resolved', await waitFor(`!document.querySelector('[data-testid="missing-alie-top"]') && /Statement of Profit|Profit and Loss/i.test(document.querySelector('.fsg-root')?.innerText || '')`));
  await clickFsgButton('BS');
  check('T-026 resolving active balances removes the provisional BS head while nil ALIE remains in Mapping', await waitFor(`![...document.querySelectorAll('td')].some(c=>c.textContent.trim()==='ALIE MISSING')`) && (await fsg('financials:getMissingAlie', au.result.tb.id)).result.length === 1);
  await openAsUser('fsg-admin@example.invalid', password, ie, '#/financial-statement-review');
  await clickFsgButton('BS');
  check('T-026 switching to a classified client does not retain another client warning', await waitFor(`!document.querySelector('[data-testid="missing-alie-top"]') && document.querySelector('.fsg-root')?.innerText.includes('Synthetic Investments Company')`));
  // Existing old default: locked save must retain it; unlocked retry upgrades with a recoverable copy.
  {
    await fsg('entityPeriod:unlock',ictx.entityPeriodId);
    await clickFsgButton('A/c Policy');
    await waitFor(`document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]').length===18`,10000);
    const liveDefault = (await fsg('generalNotes:get',ictx.entity.id,ictx.entityPeriodId)).result;
    await clickFsgButton('BS');
    const legacy = require(path.join(projectRoot,'src/modules/fsg/data/legacyCompanyPolicy.json'));
    const oldNote = {title:'Significant Accounting Policies & Additional Regulatory Information',position:'last',ratioAutoSnapshot:liveDefault.ratioAutoSnapshot,points:legacy.map((p,i)=>p.contentHtml==null ? liveDefault.points.find(point=>point.header===p.header) : {id:`upgrade-${i}`,header:p.header,contentHtml:p.contentHtml.replace('{{entityName}}',ictx.entity.name)})};
    oldNote.points.find(p=>p.header==='Revaluation of Property, Plant & Equipment').contentHtml='<p>Custom revaluation retained</p>';
    await fsg('generalNotes:save',ictx.entity.id,ictx.entityPeriodId,oldNote);
    const before = (await fsg('generalNotes:get',ictx.entity.id,ictx.entityPeriodId)).result;
    await fsg('entityPeriod:lock',ictx.entityPeriodId);
    await clickFsgButton('A/c Policy');
    check('Existing company upgrade reports a refused save and retains the saved old policy',await waitFor(`document.querySelector('.fsg-root')?.innerText.includes('Could not update default; saved policy retained')`,10000) && JSON.stringify((await fsg('generalNotes:get',ictx.entity.id,ictx.entityPeriodId)).result)===JSON.stringify(before));
    await fsg('entityPeriod:unlock',ictx.entityPeriodId);
    await clickFsgButton('BS'); await clickFsgButton('A/c Policy');
    check('Existing company upgrade retries after unlock and shows the new 18 policies',await waitFor(`document.querySelectorAll('.fsg-root .fsg-policy-points [data-point-id]').length===18 && document.querySelector('.fsg-root')?.innerText.includes('Default updated; your edits retained')`,10000));
    const after = (await fsg('generalNotes:get',ictx.entity.id,ictx.entityPeriodId)).result;
    const retained = {position:after?.position==='last',revaluation:after?.points.find(p=>p.header==='Revaluation of Property, Plant & Equipment').contentHtml==='<p>Custom revaluation retained</p>',...Object.fromEntries(['Financial Ratios','Related Party Disclosure'].map(h=>[h,JSON.stringify(after?.points.find(p=>p.header===h))===JSON.stringify(before.points.find(p=>p.header===h))]))};
    check('Existing company upgrade preserves custom revaluation, complete ratio/RPT points and Note Last',Object.values(retained).every(Boolean),retained);
    check('Existing company upgrade persists an exact recoverable previous note',JSON.stringify(after?.policyTemplatePrevious)===JSON.stringify(before));
    await clickFsgButton('BS');
    await fsg('generalNotes:save',ictx.entity.id,ictx.entityPeriodId,after.policyTemplatePrevious);
    check('Existing company prior note restores exactly through authorized IPC',JSON.stringify((await fsg('generalNotes:get',ictx.entity.id,ictx.entityPeriodId)).result)===JSON.stringify(before));
  }
  await closeApp();

  const failed = results.filter((r) => !r.pass);
  if (rendererErrors.length) {
    console.log(`\nRenderer errors (${rendererErrors.length}, first 15):`);
    for (const e of rendererErrors.slice(0, 15)) console.log(`  - ${String(e).split('\n').slice(0, 4).join(' | ')}`);
  }
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  console.log(`Screenshots and profile: ${runtimeRoot}`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch(async (err) => {
  console.error(err);
  console.error(`stdout tail:\n${stdout.slice(-3000)}\nstderr tail:\n${stderr.slice(-3000)}`);
  try { await closeApp(); } catch { /* already closed */ }
  process.exitCode = 1;
});
