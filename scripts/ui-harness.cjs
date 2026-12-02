// The isolated-profile Electron / DevTools harness of scripts/test-fsg-ui.cjs, for newer UI tests (T-115, T-116).
// The profile is a throw-away folder checked by scripts/fsg-electron-entry.cjs; no real database is touched.
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const projectRoot = path.resolve(__dirname, '..');
const electronPath = require(path.join(projectRoot, 'node_modules', 'electron'));
const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'icai-vera-fsg-ui-'));
const profilePath = path.join(runtimeRoot, 'user-data');
const downloadsPath = path.join(runtimeRoot, 'downloads');
const launchPath = path.join(runtimeRoot, 'electron-app');
const shotsPath = path.join(runtimeRoot, 'screenshots');
const databasePath = path.join(profilePath, 'audit_assistant.db');
const entryPath = path.join(projectRoot, 'scripts', 'fsg-electron-entry.cjs');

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
      if (msg.method === 'Page.javascriptDialogOpening') { console.log('dialog:', msg.params.type, String(msg.params.message).slice(0, 120)); cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); }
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
  return new Promise((resolve, reject) => { const t = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout ' + method)); }, 20000); pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } }); socket.send(JSON.stringify({ id, method, params })); });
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


module.exports={check,results,screenshot,projectRoot,runtimeRoot,profilePath,downloadsPath,launchPath,shotsPath,entryPath,databasePath,seedUpgradeDatabase,launch,cdp,evaluate,waitFor,closeApp,sleep,goto,openAsUser,setInputValue,runInElectronNode,rendererErrors,getChild:()=>child,logs:()=>({stdout,stderr})};
