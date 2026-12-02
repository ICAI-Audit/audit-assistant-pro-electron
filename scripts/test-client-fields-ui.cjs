// UI checks in the real application for the State dropdown (T-115) and client identity numbers (T-116).
//
//   npm run build
//   node scripts/test-client-fields-ui.cjs [state] [identity]
//
// A throw-away profile with invented data (scripts/ui-harness.cjs). With SHOTS=1 the screenshots are written to
// docs/state-dropdown/screenshots and docs/client-identity/screenshots at 1536x864 and 1280x720.
const fs = require('node:fs');
const path = require('node:path');
const h = require('./ui-harness.cjs');

const { cdp, evaluate, waitFor, sleep, goto, check } = h;
const parts = process.argv.slice(2).length ? process.argv.slice(2) : ['state', 'identity'];
const SHOTS = process.env.SHOTS === '1';
const SIZES = [[1536, 864], [1280, 720]];

async function size([width, height]) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
}
async function shot(folder, name) {
  if (!SHOTS) return;
  const dir = path.join(h.projectRoot, 'docs', folder, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  for (const s of SIZES) {
    await size(s);
    const r = await Promise.race([cdp('Page.captureScreenshot', { format: 'png' }), sleep(15000).then(() => null)]);
    if (r?.data) fs.writeFileSync(path.join(dir, `${name}--${s[0]}x${s[1]}.png`), Buffer.from(r.data, 'base64'));
  }
  await size(SIZES[0]);
}
const KEYS = { Tab: 9, Enter: 13, Escape: 27, End: 35, Home: 36, ArrowUp: 38, ArrowDown: 40, Backspace: 8, ArrowLeft: 37 };
async function press(key) {
  const base = { key, code: key, windowsVirtualKeyCode: KEYS[key] };
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(key === 'Enter' ? { text: '\r' } : {}) });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await sleep(150);
}
async function typeText(text) {
  for (const ch of text) {
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
    await sleep(60);
  }
  await sleep(150);
}
async function clickReal(finder) {
  const rect = await evaluate(`(() => { const el = (${finder}); if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })()`);
  if (!rect) return false;
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: rect.x, y: rect.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  await sleep(400);
  return true;
}
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const byText = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(text)})`;
const sql = (statement, ...args) => JSON.parse(h.runInElectronNode(`
  const path = require('path'); const Database = require(path.join(process.argv[1], 'node_modules', 'better-sqlite3'));
  const db = new Database(process.argv[2], { readonly: true });
  console.log(JSON.stringify(db.prepare(process.argv[3]).all(...JSON.parse(process.argv[4]))));
  db.close();`, [h.projectRoot, h.databasePath, statement, JSON.stringify(args)]));
const body = () => evaluate('document.body.innerText');
/** Sets a React text box, named by the expression that finds it. */
async function setInput(finder, value) {
  await evaluate(`(() => { const el = ${finder}; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true })()`);
  await sleep(250);
}
const rowButton = (name) => `[...document.querySelectorAll('tr')].find((tr) => tr.innerText.includes(${JSON.stringify(name)}))?.querySelector('button')`;
const combo = (scope = 'document') => `${scope}.querySelector('input[role="combobox"]')`;
const listState = () => evaluate(`(() => { const l = document.querySelector('[role="listbox"][aria-label="States and Union Territories"]'); if (!l) return null; const o = [...l.querySelectorAll('[role="option"]')]; const input = document.activeElement; const act = input && document.getElementById(input.getAttribute('aria-activedescendant')); return { count: o.length, headings: [...l.querySelectorAll('[role="presentation"]')].map((x) => x.textContent), first: o[0]?.textContent.replace(/\\d+$/, ''), active: act?.textContent.replace(/\\d+$/, ''), expanded: input?.getAttribute('aria-expanded'), controls: input?.getAttribute('aria-controls') === l.id, } })()`);
/** The list is on screen and its options are what the pointer would hit (not clipped by a dialog or table). */
const notClipped = () => evaluate(`(() => { const l = document.querySelector('[role="listbox"][aria-label="States and Union Territories"]'); if (!l) return false; const r = l.getBoundingClientRect(); const o = l.querySelector('[role="option"]'); const b = o.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1 && r.height > 80 && o.contains(hit) })()`);

const password = 'Synthetic-Fields-Password-Not-For-Use';
const email = 'fields-admin@example.invalid';
let engagements = {};
const clients = {};

async function seed() {
  const signup = await evaluate(`globalThis.electronAPI.sqliteAuth(${JSON.stringify({ action: 'signup', email, password, fullName: 'Synthetic Partner' })})`);
  const insert = async (table, data) => {
    const r = await evaluate(`globalThis.electronAPI.sqliteQuery(${JSON.stringify({ table, action: 'insert', data })})`);
    if (r.error) throw new Error(`${table}: ${r.error.message}`);
    return r.data[0];
  };
  clients.company = await insert('clients', { name: 'Invented Manufacturing Private Limited', constitution: 'company', pan: 'AAACI1234A', cin: 'U12345KA2020PTC000001', state: 'Karnataka', industry: 'Manufacturer', address: '1 Example Road' });
  clients.old = await insert('clients', { name: 'Invented Old Spelling Traders', constitution: 'proprietorship', pan: 'AAAPI1234A', state: 'Bombay', industry: 'Trader' });
  const engagement = (client, year, name) => insert('engagements', { name, client_id: client.id, client_name: client.name, financial_year: year, engagement_type: 'tax', created_by: signup.data.user_id });
  engagements = { e24: await engagement(clients.company, '2024-25', 'Tax audit 2024-25'), e26: await engagement(clients.company, '2026-27', 'Tax audit 2026-27') };
}

async function openAs(engagement, hash) {
  await h.openAsUser(email, password, engagement, hash);
  await sleep(1500);
}
async function openAdminClients() {
  await goto('#/__x'); await goto('#/admin/settings');
  await waitFor(`Boolean([...document.querySelectorAll('[role=tab]')].find((t) => /Clients/.test(t.textContent)))`, 20000);
  await clickReal(`[...document.querySelectorAll('[role=tab]')].find((t) => /Clients/.test(t.textContent))`);
  await waitFor(`document.body.innerText.includes('Client Management')`, 10000);
  await sleep(500);
}

async function statePart() {
  await openAs(engagements.e24, '#/');
  await openAdminClients();
  await clickReal(byText('button', 'Add Client'));
  const dialog = `document.querySelector('[role="dialog"]')`;
  await waitFor(`Boolean(${combo(dialog)})`, 10000);
  check('State is a combobox labelled "State", empty with "Select state"', await evaluate(`(() => { const i = ${combo(dialog)}; return i.labels[0]?.textContent === 'State' && i.placeholder === 'Select state' && i.getAttribute('aria-expanded') === 'false' })()`));
  await clickReal(combo(dialog));
  let list = await listState();
  check('click opens 36 choices grouped States / Union Territories', list && list.count === 36 && JSON.stringify(list.headings) === JSON.stringify(['States', 'Union Territories']) && list.expanded === 'true' && list.controls, list);
  check('the list is not clipped in the dialog', await notClipped());
  await shot('state-dropdown', '01-add-client-open');
  const before = await evaluate(`document.querySelector('[role=listbox]').scrollTop`);
  const at = await evaluate(`(() => { const r = document.querySelector('[role=listbox]').getBoundingClientRect(); return { x: r.left + 40, y: r.top + 60 } })()`);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: 200 });
  await sleep(400);
  check('the mouse wheel scrolls the list inside the dialog', await evaluate(`document.querySelector('[role=listbox]').scrollTop`) > before);
  await press('End'); list = await listState();
  check('End goes to the last choice', list.active === 'Puducherry', list);
  await press('Home'); list = await listState();
  check('Home goes to the first choice', list.active === 'Andhra Pradesh', list);
  await press('ArrowDown'); await press('ArrowDown'); await press('ArrowUp'); list = await listState();
  check('Up and Down move the choice', list.active === 'Arunachal Pradesh', list);
  await typeText('tam'); list = await listState();
  check('typing filters', list.count === 1 && list.active === 'Tamil Nadu', list);
  await press('Enter');
  check('Enter selects and closes', await evaluate(`${combo(dialog)}.value === 'Tamil Nadu' && ${combo(dialog)}.getAttribute('aria-expanded') === 'false'`));
  await press('ArrowDown'); await typeText('oris'); await press('Escape');
  check('Esc closes only the list; the dialog and the value stay', await evaluate(`Boolean(${dialog}) && !document.querySelector('[role=listbox]') && ${combo(dialog)}.value === 'Tamil Nadu'`));
  await clickReal(`${dialog}.querySelector('button[aria-label="Clear state"]')`);
  check('an optional State can be cleared', await evaluate(`${combo(dialog)}.value === ''`));
  await clickReal(combo(dialog)); await typeText('goa');
  await clickReal(`document.querySelector('[role=option]')`);
  check('a choice made with the mouse is kept', await evaluate(`${combo(dialog)}.value === 'Goa' && Boolean(${dialog})`));
  await press('Escape'); await sleep(300); await press('Escape'); await sleep(500);

  // A saved value that is not on the list
  await openAdminClients();
  await clickReal(rowButton(clients.old.name));
  await waitFor(`Boolean(${combo(dialog)})`, 10000);
  check('an unrecognised saved value is shown with the hint', await evaluate(`${combo(dialog)}.value === 'Bombay' && ${dialog}.innerText.includes('Saved value - please choose a state')`));
  await evaluate(`(${combo(dialog)}.scrollIntoView({ block: 'center' }), true)`);
  await shot('state-dropdown', '02-edit-client-unknown-value');
  await clickReal(combo(dialog)); list = await listState();
  check('it is the first choice in the list', list.first === 'Bombay' && list.count === 37, list);
  await press('Escape');
  await clickReal(byText('[role=dialog] button', 'Update Client'));
  await sleep(800);
  if (await evaluate(`Boolean(${byText('button', 'Save anyway')})`)) await clickReal(byText('button', 'Save anyway'));
  await sleep(800);
  check('saving without picking keeps the stored text', sql('SELECT state FROM clients WHERE id = ?', clients.old.id)[0].state === 'Bombay');

  // Quick add from Assignments
  await goto('#/engagements');
  await clickReal(byText('button', 'New Engagement'));
  await sleep(600);
  await clickReal(`document.querySelector('[role=dialog] [role=combobox]')`);
  await clickReal(byText('[cmdk-item]', 'Add new client'));
  await waitFor(`document.body.innerText.includes('Add New Client')`, 8000);
  const top = `[...document.querySelectorAll('[role="dialog"]')].at(-1)`;
  await clickReal(combo(top) + '');
  check('quick add: the State list opens inside the second dialog, not clipped', await notClipped());
  await shot('state-dropdown', '03-quick-add-client-open');
  await press('Escape'); await press('Escape'); await sleep(400); await press('Escape'); await sleep(400);

  // Permanent File
  await goto('#/permanent-file');
  await waitFor(`Boolean(${byText('button', 'Edit client details')})`, 20000);
  await clickReal(byText('button', 'Edit client details'));
  const pf = `document.querySelector('main')`;
  const pfState = `[...document.querySelectorAll('main label')].find((l) => l.textContent.trim() === 'State')?.control`;
  await waitFor(`Boolean(${pfState})`, 10000);
  await clickReal(pfState);
  check('Permanent File: the list opens', await notClipped());
  await shot('state-dropdown', '04-permanent-file-open');
  await typeText('kera'); await press('Enter');
  await clickReal(byText('main button', 'Save client details'));
  await sleep(1500);
  check('Permanent File saves the chosen State as plain text', sql('SELECT state FROM clients WHERE id = ?', clients.company.id)[0].state === 'Kerala', sql('SELECT state FROM clients WHERE id = ?', clients.company.id));
  void pf;

  // Form 3CD clause 2
  await openAs(engagements.e24, '#/tax-audit');
  await waitFor(`Boolean(${byText('[role="tab"]', '3CD Clause Workspace')})`, 30000);
  await sleep(2500);
  await clickReal(byText('[role="tab"]', '3CD Clause Workspace'));
  const state3cd = `document.querySelector('input[role="combobox"][aria-label="State"]')`;
  for (let i = 0; i < 2 && !(await evaluate(`Boolean(${state3cd})`)); i += 1) {
    await clickReal(`[...document.querySelectorAll('main button, main [role=button], main tr, main li')].find((el) => /^\\s*(Clause\\s*)?2(?![0-9])[\\s\\S]{0,60}Address/i.test(el.innerText || ''))`);
    await sleep(800);
  }
  if (await evaluate(`Boolean(${state3cd})`)) {
    await clickReal(state3cd);
    check('Form 3CD clause 2: the list opens', await notClipped());
    await shot('state-dropdown', '05-form-3cd-clause-2-open');
    await typeText('punj'); await press('Enter');
    check('Form 3CD clause 2 takes the choice', await evaluate(`${state3cd}.value === 'Punjab'`));
  } else check('Form 3CD clause 2: the State box was reached', false, (await body()).slice(0, 600));

  // Form No. 26, Part C
  await openAs(engagements.e26, '#/tax-audit');
  await sleep(4000);
  if (!(await evaluate(`Boolean(document.querySelector('[data-f26-workspace]'))`))) {
    await clickReal(`[...document.querySelectorAll('main button')].find((b) => /Form No\\. 26/.test(b.textContent) && !b.disabled)`);
    await sleep(2500);
  }
  await waitFor(`Boolean(document.querySelector('[data-entry-id="f26_p2"]'))`, 30000);
  await clickReal(`document.querySelector('[data-entry-id="f26_p2"]')`);
  await waitFor(`Boolean(document.getElementById('f26-f-C-a6') || document.querySelector('[data-field="C.a6"] input'))`, 10000);
  const f26State = `document.querySelector('[data-field="C.a6"] input')`;
  check('Form No. 26 Part C: State is the dropdown', await evaluate(`${f26State}?.getAttribute('role') === 'combobox'`));
  await clickReal(f26State);
  check('Form No. 26: the list is not clipped', await notClipped());
  await shot('state-dropdown', '06-form-26-part-c-open');
  await typeText('sikk'); await press('Enter'); await sleep(2500);
  const stored = sql(`SELECT c.response_json j FROM tax_audit_clause_responses c JOIN tax_audit_engagements a ON a.id = c.tax_audit_id WHERE a.engagement_id = ? AND c.clause_key = 'f26_p2'`, engagements.e26.id)[0];
  check('Form No. 26 stores the plain name', JSON.parse(stored?.j || '{}').f?.['C.a6'] === 'Sikkim', stored);
  const country = `document.querySelector('[data-field="C.a1"] input')`;
  await clickReal(country);
  await evaluate(`(${country}.select?.(), true)`);
  await typeText('Nepal'); await press('Tab'); await sleep(1500);
  check('with another country the State stays a text box', await evaluate(`${f26State}?.getAttribute('role') !== 'combobox' && ${f26State}.value === 'Sikkim'`));

  // Financial Statement Review: an ITR details table with State and Country
  await openAs(engagements.e24, '#/financial-statement-review');
  const fsg = (channel, ...args) => evaluate(`globalThis.electronAPI.fsg.invoke(${JSON.stringify(`fsg:${channel}`)}, ...${JSON.stringify(args)})`);
  const ctx = await fsg('context:open', engagements.e24.id);
  const ledger = (name, parent, closing) => ({ period: '2024-25', name, opening_balance: 0, debit: closing < 0 ? -closing : 0, credit: closing > 0 ? closing : 0, closing_balance: closing, parent, group_parent: parent, group_parent_1: parent });
  const up = await fsg('tb:uploadRealBooks', { entityId: ctx.result.entity.id, entityPeriodId: ctx.result.entityPeriodId, period: '2024-04-01 To 2025-03-31', fileName: 'synthetic-tb.xlsx', tbRows: [ledger('Equity Share Capital', 'Capital Account', 1000), ledger('Cash', 'Cash-in-Hand', -1000)] });
  check('synthetic trial balance uploaded', up.ok, up);
  await openAs(engagements.e24, '#/financial-statement-review');
  await waitFor(`Boolean(document.querySelector('.fsg-root [role=tablist] > button[data-key="Features"]'))`, 30000);
  await sleep(2000);
  // The menu bar's access keys, as scripts/test-fsg-ui.cjs presses them: Features, ITR, PL Details.
  const menuKey = async (key, mods = {}) => { await evaluate(`(document.activeElement?.blur?.(), document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, code: ${JSON.stringify(`Key${key.toUpperCase()}`)}, bubbles: true, cancelable: true, ctrlKey: ${!!mods.ctrl}, shiftKey: ${!!mods.shift} })), true)`); await sleep(600); };
  await menuKey('U', { ctrl: true, shift: true });
  await menuKey('i');
  await menuKey('l');
  const addRow = `[...document.querySelectorAll('.fsg-root div')].filter((d) => /PAN is not available/.test(d.firstElementChild?.textContent || '') && d.querySelector('table')).at(-1)?.querySelector('button')`;
  if (await waitFor(`Boolean(${addRow})`, 15000)) {
    await clickReal(addRow);
    const itr = `document.querySelector('input[role="combobox"][aria-label="State, row 1"]')`;
    await clickReal(itr);
    check('ITR details table: the list opens, not clipped by the table', await notClipped());
    await shot('state-dropdown', '08-itr-details-open');
    await typeText('guj'); await press('Enter');
    check('ITR details table takes the choice', await evaluate(`${itr}.value === 'Gujarat'`));
  } else check('ITR details table was reached', false, (await body()).slice(0, 600));

  // Excel client import: unmatched States are listed
  const XLSX = require(path.join(h.projectRoot, 'node_modules', 'xlsx'));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([
    { 'Client Name': 'Import One', Category: 'Trader', PAN: 'AAAPI1111A', State: 'orissa' },
    { 'Client Name': 'Import Two', Category: 'Trader', PAN: 'AAAPI2222A', State: 'Atlantis' },
  ]), 'Clients');
  const file = path.join(h.runtimeRoot, 'states.xlsx');
  XLSX.writeFile(book, file);
  await openAdminClients();
  await clickReal(byText('button', 'Bulk Import'));
  await waitFor(`Boolean(document.querySelector('#client-file-upload'))`, 8000);
  await setFile('#client-file-upload', file);
  check('import preview lists the unmatched State only', await waitFor(`(() => { const w = document.querySelector('[data-testid="import-warnings"]'); return w && w.innerText.includes('Atlantis') && !w.innerText.toLowerCase().includes('orissa') })()`, 10000));
  await shot('state-dropdown', '07-bulk-import-warning');
  await clickReal(`[...document.querySelectorAll('[role=dialog] button')].find((b) => /^Import \\d/.test(b.textContent.trim()))`);
  await sleep(2000);
  check('import saves the standard name, and the unmatched text as written', JSON.stringify(sql(`SELECT state FROM clients WHERE name LIKE 'Import %' ORDER BY name`).map((r) => r.state)) === JSON.stringify(['Odisha', 'Atlantis']), sql(`SELECT name, state FROM clients`));
}

async function setFile(selector, file) {
  const { root } = await cdp('DOM.getDocument');
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
  await sleep(800);
}

async function main() {
  for (const d of [h.profilePath, h.downloadsPath, h.launchPath, h.shotsPath]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(h.launchPath, 'package.json'), JSON.stringify({ name: 'icai-vera-fsg-ui-harness', version: '1.0.0', main: h.entryPath }));
  h.seedUpgradeDatabase();
  await h.launch();
  await waitFor(`Boolean(document.querySelector('#login-email'))`, 45000);
  await size(SIZES[0]);
  await seed();
  const run = { state: statePart };
  run.identity = require('./client-identity-ui-checks.cjs')({ ...h, shot, press, typeText, clickReal, q, byText, sql, openAs, openAdminClients, setFile, clients, rowButton, setInput, getEngagements: () => engagements });
  for (const part of parts) if (run[part]) await run[part]();
}

main()
  .catch((e) => { console.error(e); check('the run finished without an exception', false, e.message); })
  .finally(async () => {
    await h.closeApp();
    const failed = h.results.filter((r) => !r.pass).length;
    console.log(`${h.results.length - failed}/${h.results.length} checks passed`);
    process.exit(failed ? 1 : 0);
  });
