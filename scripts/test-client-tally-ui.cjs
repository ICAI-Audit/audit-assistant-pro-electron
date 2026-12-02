// End-to-end check of Create Client > "Allow access to Tally" (T-109) in the real application.
//
//   npm run test:client-tally-ui     (builds the renderer, then runs this file with Node)
//
// Launches the production main process on a throw-away profile (as scripts/test-caat-ui.cjs) with a
// fake Tally HTTP XML server on a free local port that answers with synthetic company data only:
//   1. Tally switched on, nothing listening: the dialog shows the connection error;
//   2. Connect lists the open company; Fetch details fills the form, marked "from Tally";
//   3. Add Client saves the values and records tally_access = 1 and the Tally company;
//   4. a client added with Tally left off keeps tally_access = 0.

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const electronPath = require('electron');
const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'icai-vera-fsg-ui-client-tally-'));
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

// ── Electron + CDP plumbing (as in scripts/test-fsg-ui.cjs) ────────────────
let child; let socket; let nextId = 0; const pending = new Map(); let stdout = ''; let stderr = '';
const rendererErrors = [];
const contexts = new Map(); // frameId -> default execution context id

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
  stdout = ''; stderr = ''; contexts.clear();
  const env = { ...process.env, NODE_ENV: 'production', FSG_TEST_PROJECT_ROOT: projectRoot, FSG_TEST_USER_DATA: profilePath, FSG_TEST_DOWNLOADS: downloadsPath };
  delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(electronPath, ['--disable-gpu', `--remote-debugging-port=${port}`, launchPath], { cwd: projectRoot, windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'] });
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
    ws.addEventListener('close', () => { for (const p of pending.values()) p.reject(new Error('CDP connection closed')); pending.clear(); });
    ws.addEventListener('error', () => reject(new Error('CDP connection failed')), { once: true });
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
      if (msg.method === 'Runtime.executionContextCreated') {
        const c = msg.params.context;
        if (c.auxData && c.auxData.isDefault) contexts.set(c.auxData.frameId, c.id);
      }
      if (msg.method === 'Runtime.executionContextDestroyed') {
        for (const [k, v] of contexts) if (v === msg.params.executionContextId) contexts.delete(k);
      }
      if (msg.method === 'Runtime.executionContextsCleared') contexts.clear();
      if (msg.method === 'Runtime.exceptionThrown') rendererErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') rendererErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 1500));
    });
  });
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await waitFor('Boolean(globalThis.electronAPI)', 20000);
}
function cdp(method, params = {}) {
  const id = ++nextId;
  // The timer also keeps Node alive: without it a reply that never comes ends the run silently with exit code 0.
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { if (pending.delete(id)) reject(new Error(`CDP ${method} timed out after 180 s`)); }, 180000);
    const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
    pending.set(id, { resolve: done(resolve), reject: done(reject) });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression, contextId) {
  const r = await cdp('Runtime.evaluate', { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expression, timeoutMs = 20000, ctx) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const c = typeof ctx === 'function' ? await ctx() : ctx;
      const v = await evaluate(expression, c);
      if (v) return v;
    } catch { /* retry */ }
    await sleep(250);
  }
  return false;
}
async function screenshot(name) {
  const r = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(shotsPath, `${name}.png`), Buffer.from(r.data, 'base64'));
}
async function closeApp() {
  try { socket.send(JSON.stringify({ id: ++nextId, method: 'Browser.close', params: {} })); } catch { /* closed */ }
  const end = Date.now() + 15000;
  while (child && child.exitCode === null && Date.now() < end) await sleep(100);
  if (child && child.exitCode === null) child.kill();
}
async function openAsUser(email, password, engagement, hash) {
  await evaluate(`(localStorage.setItem('auditpro_current_engagement', ${JSON.stringify(JSON.stringify(engagement))}), location.hash = '#/auth', location.reload(), true)`);
  await sleep(2000);
  await waitFor(`Boolean(document.querySelector('#login-email'))`, 30000);
  await evaluate(`(() => {
    const set = (el, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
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


function inspectClients() {
  const result = spawnSync(electronPath, ['-e', `
    const path = require('path');
    const Database = require(path.join(process.argv[1], 'node_modules', 'better-sqlite3'));
    const db = new Database(process.argv[2], { readonly: true });
    console.log(JSON.stringify(db.prepare('SELECT name, constitution, address, state, pin, pan, cin, contact_email, contact_phone, tally_access, tally_company FROM clients ORDER BY rowid').all()));
    db.close();
  `, projectRoot, databasePath], { cwd: projectRoot, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return JSON.parse(result.stdout.trim());
}

// ── Fake Tally: synthetic data; answers the read-only requests the dialog makes ──
const TALLY_COMPANY = 'Synthetic Exports Pvt Ltd (2025-26)';
const tallyRequests = [];
function startFakeTally() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const id = (body.match(/<ID>([^<]*)<\/ID>/) || [])[1] || '';
        tallyRequests.push({ id, export: /<TALLYREQUEST>Export<\/TALLYREQUEST>/.test(body) });
        let xml = '<ENVELOPE></ENVELOPE>';
        if (id === 'VERA LA Companies') {
          xml = `<ENVELOPE><BODY><DATA><COLLECTION><COMPANY NAME="${TALLY_COMPANY}"><BOOKSFROM>20250401</BOOKSFROM></COMPANY></COLLECTION></DATA></BODY></ENVELOPE>`;
        } else if (id === 'VERA Client Profile Extra') {
          xml = `<ENVELOPE><BODY><DATA><COLLECTION><COMPANY NAME="${TALLY_COMPANY}"><CINNUMBER>U51909KA2019PTC123456</CINNUMBER><MOBILENO>9800000000</MOBILENO></COMPANY></COLLECTION></DATA></BODY></ENVELOPE>`;
        } else if (id === 'VERA Client Profile GST') {
          // TallyPrime 3.0+: the GSTIN sits on the company's GST registration (Tax Unit), not the company.
          xml = `<ENVELOPE><BODY><DATA><COLLECTION><TAXUNIT NAME="Synthetic Registration"><GSTREGISTRATIONDETAILS.LIST><GSTIN>29AAKCS1234M1Z2</GSTIN></GSTREGISTRATIONDETAILS.LIST></TAXUNIT></COLLECTION></DATA></BODY></ENVELOPE>`;
        } else if (id === 'VERA Client Profile') {
          xml = `<ENVELOPE><BODY><DATA><COLLECTION><COMPANY NAME="${TALLY_COMPANY}">
            <BASICCOMPANYFORMALNAME>Synthetic Exports Private Limited</BASICCOMPANYFORMALNAME>
            <ADDRESS.LIST TYPE="String"><ADDRESS>4 Example Layout</ADDRESS><ADDRESS>Bengaluru</ADDRESS></ADDRESS.LIST>
            <STATENAME>Karnataka</STATENAME><PINCODE>560001</PINCODE><EMAIL>accounts@synthetic.example.invalid</EMAIL>
            <PHONENUMBER></PHONENUMBER><INCOMETAXNUMBER></INCOMETAXNUMBER>
          </COMPANY></COLLECTION></DATA></BODY></ENVELOPE>`;
        }
        res.writeHead(200, { 'Content-Type': 'text/xml' });
        res.end(xml);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// Dialog helpers. React-controlled inputs need the native value setter.
const CLIENT_DIALOG = `[...document.querySelectorAll('[role="dialog"]')].find((x) => x.textContent.includes('Add New Client'))`;
const SET = `const set = (el, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };`;
const setTallyConn = (host, port) => evaluate(`(() => { const d = ${CLIENT_DIALOG}; ${SET}
  set(d.querySelector('input[placeholder="localhost"]'), ${JSON.stringify(host)});
  set(d.querySelector('input[placeholder="9000"]'), ${JSON.stringify(port)});
  return true; })()`);
const clickInClientDialog = (text) => evaluate(`(() => { const d = ${CLIENT_DIALOG};
  const b = [...d.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)});
  if (!b) return false; b.click(); return true; })()`);
const clientDialogText = () => evaluate(`(${CLIENT_DIALOG} || {}).textContent || ''`);
async function openClientDialog() {
  // Opens New Engagement unless it is already open (it stays open after a client is added).
  const a = await evaluate(`(() => {
    if ([...document.querySelectorAll('[role="dialog"]')].some((x) => x.textContent.includes('Create New Engagement'))) return true;
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'New Engagement'); b && b.click(); return Boolean(b); })()`);
  const b = await waitFor(`[...document.querySelectorAll('[role="dialog"]')].some((x) => x.textContent.includes('Create New Engagement'))`, 10000);
  const c = await evaluate(`(() => { const c = document.querySelector('[role="dialog"] [role="combobox"]'); c && c.click(); return Boolean(c); })()`);
  await sleep(600);
  if (!(a && b && c)) console.log('openClientDialog', { a, b, c });
  await evaluate(`(() => {
    const it = [...document.querySelectorAll('[cmdk-item]')].find((x) => x.textContent.trim() === 'Add new client');
    if (it) it.click();
    return Boolean(it);
  })()`);
  return waitFor(`Boolean(${CLIENT_DIALOG})`, 10000);
}
const fillNameAndCategory = (name) => evaluate(`(() => { const d = ${CLIENT_DIALOG}; ${SET}
  if (${JSON.stringify(name)}) set(d.querySelector('input[placeholder="ABC Corporation Ltd"]'), ${JSON.stringify(name)});
  const cb = d.querySelector('button[role="checkbox"]');
  if (cb && cb.getAttribute('data-state') !== 'checked') cb.click();
  return true; })()`);
const formValues = () => evaluate(`(() => { const d = ${CLIENT_DIALOG};
  const v = (ph) => (d.querySelector('input[placeholder="' + ph + '"]') || {}).value;
  return { name: v('ABC Corporation Ltd'), email: v('john@abc.com'), phone: v('+91 98765 43210'), address: v('123 Business Park, Mumbai'),
    pan: v('ABCDE1234F'), cin: v('U12345MH2020PLC123456'), pin: v('400001'), marks: (d.textContent.match(/from Tally/g) || []).length };
})()`);

async function main() {
  fs.mkdirSync(profilePath); fs.mkdirSync(downloadsPath); fs.mkdirSync(launchPath); fs.mkdirSync(shotsPath);
  fs.writeFileSync(path.join(launchPath, 'package.json'), JSON.stringify({ name: 'icai-vera-client-tally-ui-harness', version: '1.0.0', main: entryPath }));
  const tally = await startFakeTally();
  const tallyPort = String(tally.address().port);
  const closedPort = String(await freePort());

  await launch();
  await sleep(1500);

  const password = 'Synthetic-Client-Tally-Password-Not-For-Use';
  const signup = await evaluate(`globalThis.electronAPI.sqliteAuth(${JSON.stringify({ action: 'signup', email: 'client-tally@example.invalid', password, fullName: 'Synthetic Admin' })})`);
  check('synthetic admin signed up', !signup.error, signup);
  const insert = async (table, data) => {
    const r = await evaluate(`globalThis.electronAPI.sqliteQuery(${JSON.stringify({ table, action: 'insert', data })})`);
    if (r.error) throw new Error(`${table}: ${r.error.message}`);
    return r.data[0];
  };
  const seed = await insert('clients', { name: 'Seed Client', constitution: 'company' });
  check('new client rows default to tally_access = 0', inspectClients()[0].tally_access === 0, inspectClients());
  const eng = await insert('engagements', { name: 'Statutory audit FY 2025-26', client_id: seed.id, client_name: seed.name, financial_year: '2025-26', engagement_type: 'statutory', created_by: signup.data.user_id });
  check('signed in', await openAsUser('client-tally@example.invalid', password, eng, '#/engagements'));

  check('Create Client dialog opens from New Engagement', await openClientDialog());
  check('Tally panel shown, switched off', /Allow access to Tally\?/.test(await clientDialogText()) && !(await evaluate(`Boolean(document.querySelector('input[placeholder="9000"]'))`)));
  check('no request reached Tally before the user allowed it', tallyRequests.length === 0, tallyRequests);

  // 1. Switched on, nothing listening
  await evaluate(`(document.querySelector('#client-tally-access').click(), true)`);
  await waitFor(`Boolean(document.querySelector('input[placeholder="9000"]'))`, 5000);
  await setTallyConn('127.0.0.1', closedPort);
  await clickInClientDialog('Connect');
  check('connection error shown when Tally is not running', await waitFor(`(${CLIENT_DIALOG} || {}).textContent.includes('Nothing is listening on 127.0.0.1:${closedPort}')`, 15000), await clientDialogText());

  // 2. Connect and fetch
  await setTallyConn('127.0.0.1', tallyPort);
  await clickInClientDialog('Connect');
  check('Tally company listed and chosen', await waitFor(`(${CLIENT_DIALOG} || {}).textContent.includes(${JSON.stringify(TALLY_COMPANY)})`, 15000), await clientDialogText());
  await screenshot('01-connected');
  await clickInClientDialog('Fetch details');
  check('form filled from Tally', await waitFor(`(${CLIENT_DIALOG} || {}).textContent.includes('Details read from')`, 15000), await clientDialogText());
  await sleep(500);
  const v = await formValues();
  check('values match the Tally company', v.name === 'Synthetic Exports Private Limited' && v.address === '4 Example Layout, Bengaluru' && v.pin === '560001'
    && v.pan === 'AAKCS1234M' && v.cin === 'U51909KA2019PTC123456' && v.email === 'accounts@synthetic.example.invalid' && v.phone === '9800000000', v);
  check('filled fields marked "from Tally"', v.marks >= 9, v.marks);
  const text = await clientDialogText();
  check('state and constitution set', /Karnataka/.test(text) && /Private Limited Company/.test(text), text.slice(0, 600));
  check('PAN taken from the GST registration GSTIN; nothing reported missing', v.pan === 'AAKCS1234M' && !(await evaluate(`Boolean(document.querySelector('[data-testid="tally-not-in-tally"]'))`)));
  // T-115: the State is a combobox whose value is in the box, not in the dialog text.
  const stateValue = await evaluate(`(${CLIENT_DIALOG}.querySelector('input[role="combobox"]') || {}).value`);
  check('state and constitution set', stateValue === 'Karnataka' && /Private Limited Company/.test(text), { stateValue, text: text.slice(0, 600) });
  await screenshot('02-filled');

  // 3. Save
  await fillNameAndCategory('');
  await clickInClientDialog('Add Client');
  await waitFor(`!${CLIENT_DIALOG}`, 15000);
  await sleep(800);
  let rows = inspectClients();
  const saved = rows.find((r) => r.name === 'Synthetic Exports Private Limited');
  check('client saved with the Tally values, consent and company', saved && saved.tally_access === 1 && saved.tally_company === TALLY_COMPANY
    && saved.state === 'Karnataka' && saved.constitution === 'private_limited_company' && saved.pan === 'AAKCS1234M' && saved.pin === '560001', saved || rows);

  // 4. Without Tally
  check('Create Client dialog opens again', await openClientDialog());
  await fillNameAndCategory('Manual Entry Traders');
  // T-116: a client cannot be created without a PAN.
  await evaluate(`(() => { const i = ${CLIENT_DIALOG}.querySelector('input[placeholder="ABCDE1234F"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'AAAPM1234M'); i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`);
  await sleep(300);
  await clickInClientDialog('Add Client');
  await sleep(2000);
  rows = inspectClients();
  const manual = rows.find((r) => r.name === 'Manual Entry Traders');
  check('client added without Tally keeps tally_access = 0', manual && manual.tally_access === 0 && manual.tally_company === null, manual || rows);
  check('only read-only Export requests reached Tally', tallyRequests.length > 0 && tallyRequests.every((r) => r.export && /^VERA (LA Companies|Client Profile( Extra| GST)?)$/.test(r.id)), tallyRequests);

  await closeApp();
  tally.close();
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
