// End-to-end check of the CARO Reporting Tool (Audit Report > CARO > Reporting Tool) in the real application.
//
//   npm run test:caro-tool-ui     (builds the renderer, then runs this file with Node)
//
// Uses the production main process on a throw-away profile, with synthetic data only: details linked from the assignment,
// saving per engagement, no client data in localStorage, restart, engagement separation, read-only when finalised, and the Export tab using the tool (or the Questionnaire where
// only that was answered).

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const electronPath = require('electron');
const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'icai-vera-fsg-ui-caro-'));
const profilePath = path.join(runtimeRoot, 'user-data');
const downloadsPath = path.join(runtimeRoot, 'downloads');
const launchPath = path.join(runtimeRoot, 'electron-app');
const shotsPath = path.join(runtimeRoot, 'screenshots');
const entryPath = path.join(__dirname, 'fsg-electron-entry.cjs');

const results = [];
function check(name, condition, detail) {
  results.push({ name, pass: Boolean(condition) });
  console.log(`${condition ? 'ok  ' : 'FAIL'} ${name}${condition || detail === undefined ? '' : ` -- ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── Electron + CDP plumbing (as in scripts/test-caat-ui.cjs) ────────────────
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

async function toolContext() {
  const find = (node) => (node.frame.url.includes('caro/caro-tool.html') ? node.frame.id : (node.childFrames || []).map(find).find(Boolean));
  const id = find((await cdp('Page.getFrameTree')).frameTree);
  return id ? contexts.get(id) : undefined;
}
const inTool = async (expression) => evaluate(expression, await toolContext());
const clickButton = (label) => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
const query = (request) => evaluate(`globalThis.electronAPI.sqliteQuery(${JSON.stringify(request)})`);
const status = () => evaluate(`document.querySelector('[data-caro-tool-status]')?.textContent || ''`);
const waitSaved = () => waitFor(`document.querySelector('[data-caro-tool-status]')?.textContent === 'All changes saved'`, 15000);
async function openTool() {
  await waitFor(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Reporting Tool')`, 30000);
  await clickButton('Reporting Tool');
  return waitFor(`!document.body.classList.contains('vera-wait') && Boolean(document.querySelector('.row'))`, 20000, toolContext);
}
const HASH = '#/audit-report?tab=caro';
const sourceNote = () => evaluate(`document.querySelector('[data-caro-source]')?.textContent || ''`);
const checklistCaro = () => waitFor(`[...document.querySelectorAll('[aria-label="Report checklist"] li')].map((l) => l.textContent).find((t) => t.startsWith('CARO rows') && !t.includes('loading'))`, 20000);
/** All words of a PDF without spaces. */
async function pdfText(file) {
  const { pathToFileURL } = require('node:url');
  const pdfjs = await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)) }).promise;
  let text = '';
  for (let n = 1; n <= doc.numPages; n += 1) text += (await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join('');
  return text.replace(/\s+/g, '');
}
async function downloaded(ext) {
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    const name = fs.readdirSync(downloadsPath).find((f) => f.endsWith(ext));
    if (name && fs.statSync(path.join(downloadsPath, name)).size) { await sleep(500); return name; }
    await sleep(250);
  }
  return '';
}
const EMAIL = 'caro-admin@example.invalid';

async function main() {
  for (const dir of [profilePath, downloadsPath, launchPath, shotsPath]) fs.mkdirSync(dir);
  fs.writeFileSync(path.join(launchPath, 'package.json'), JSON.stringify({ name: 'icai-vera-caro-ui-harness', version: '1.0.0', main: 'entry.cjs' }));
  // Downloads go into the test folder instead of opening the Save window.
  fs.writeFileSync(path.join(launchPath, 'entry.cjs'), `const { app } = require('electron');
const path = require('node:path');
app.on('session-created', (s) => s.on('will-download', (_e, item) => item.setSavePath(path.join(process.env.FSG_TEST_DOWNLOADS, item.getFilename()))));
require(${JSON.stringify(entryPath)});
`);
  await launch();
  // The app signs out at start-up; signing up before the login form shows can be undone by it.
  await waitFor("Boolean(document.querySelector('#login-email'))", 30000);
  await sleep(1000);
  const password = 'Synthetic-CARO-Password-Not-For-Use';
  const signup = await evaluate(`globalThis.electronAPI.sqliteAuth(${JSON.stringify({ action: 'signup', email: EMAIL, password, fullName: 'Synthetic CARO Admin' })})`);
  const insert = async (table, data) => {
    const r = await query({ table, action: 'insert', data });
    if (r.error) throw new Error(`${table}: ${r.error.message}`);
    return r.data[0];
  };
  const by = signup.data.user_id;
  let made = 0;
  const make = async (name, financial_year, standalone, extra = {}) => {
    const client = await insert('clients', { name, constitution: 'company', pan: `AAACS100${made += 1}A` });
    const engagement = await insert('engagements', { name: `Audit ${financial_year}`, client_id: client.id, client_name: name, financial_year, engagement_type: 'statutory', created_by: by });
    await insert('audit_report_setup', { engagement_id: engagement.id, company_type: 'public_company', is_standalone: standalone, caro_applicable_status: standalone ? 'applicable' : 'cfs_only_xxi', setup_completed: 1, created_by: by, ...extra });
    return engagement;
  };
  const one = await make('Synthetic "Alpha" & Sons Limited', '2025-26', 1, { report_city: 'Pune', caro_annexure_letter: 'C', company_profit_or_loss: 'profit' });
  const two = await make('Synthetic Beta Limited', '2024-25', 0);
  const old = await make('Synthetic Gamma Limited', '2025-26', 1);
  await insert('caro_clause_responses', { engagement_id: old.id, clause_id: '3(i)(b)', is_applicable: 1, conclusion_text: '<p>Synthetic questionnaire remark</p>', answers: JSON.stringify({ answer: 'yes' }), status: 'completed', created_by: by });
  await insert('audit_report_documents', { engagement_id: one.id, section_name: 'audit_report_main_preview', section_title: 'Main', content_html: '<p>Synthetic main report</p>' });

  check('signed in', await openAsUser(EMAIL, password, one, HASH));
  check('the Reporting Tool opens first', await waitFor(`!document.body.classList.contains('vera-wait') && Boolean(document.querySelector('.row'))`, 30000, toolContext));
  check('the tab and the tool are called CARO', await evaluate(`[...document.querySelectorAll('[role="tab"]')].some((t) => t.textContent.trim() === 'CARO') && !document.body.innerText.includes('CARO 2020')`) && await inTool(`document.querySelector('.ttl').textContent === 'CARO'`));
  check('it says the Export tab uses it', (await sourceNote()) === 'The Export tab uses these answers.', await sourceNote());
  const meta = await inTool('eng().meta');
  check('company name and year end come from the assignment', meta.company === one.client_name && meta.fyEnd === '2026-03-31', meta);
  check('no built-in firm name', !/Rampuria/.test(JSON.stringify(meta)) && meta.place === 'Pune', meta);
  await inTool('(openDetails(), true)');
  check('linked details cannot be typed over', await inTool(`['company','fyEnd','type'].every((k) => document.querySelector('#mBody [data-k="' + k + '"]').disabled) && !document.querySelector('#mBody [data-k="para"]').disabled`));
  await screenshot('01-details');
  await inTool(`(() => { const e = document.querySelector('#mBody [data-k="para"]'); e.value = '1'; e.dispatchEvent(new Event('input')); closeModal(); return true; })()`);
  check('own engagement list, backup and delete are hidden', await inTool(`[...document.querySelectorAll('#mn .dd > div')].filter((d) => d.style.display !== 'none').map((d) => d.textContent).join() === 'Engagement details,My custom wordings'`));

  await inTool(`(ans('3(i)(a)(A)', 'NC'), true)`);
  const typed = await inTool(`(() => { const e = document.querySelector('input[data-tok]'); e.value = 'Synthetic deficiency'; e.dispatchEvent(new Event('input')); return document.querySelector('textarea.wd').value.includes('Synthetic deficiency'); })()`);
  check('answer fills the wording', typed);
  check('saved', await waitSaved(), await status());
  await inTool(`(() => { const t = document.querySelector('textarea.wd'); t.value = 'Edited'; t.dispatchEvent(new Event('input')); resetWd('3(i)(a)(A)'); return true; })()`);
  check('questions show inside the page', await inTool(`Boolean(document.querySelector('.vera-ask')) && wording('3(i)(a)(A)') === 'Edited'`));
  await screenshot('02-question');
  await inTool(`(document.querySelector('.vera-ask .pri').click(), true)`);
  check('OK carries it out', await inTool(`wording('3(i)(a)(A)').includes('Synthetic deficiency') && !document.querySelector('.vera-ask')`));
  await inTool(`(custom['3(i)(a)(A)'] = { NC: 'A wording changed later' }, true)`);
  check('a custom wording changed later leaves answered clauses alone', await inTool(`wording('3(i)(a)(A)').includes('Synthetic deficiency')`));
  await inTool(`(delete custom['3(i)(a)(A)'], true)`);
  const report = await inTool('reportHTML() + wordBody()');
  check('report shows company, year end and annexure letter', report.split('Synthetic &quot;Alpha&quot; &amp; Sons Limited').length === 3 && report.split('31 March 2026').length === 3 && report.split('ANNEXURE "C"').length === 3);
  await inTool(`(setTab('preview'), true)`); await sleep(300); await screenshot('03-preview');
  await inTool('(exportWord(), true)');
  const own = await downloaded('.doc');
  check('the tool\'s own Word file is saved', /^CARO (?!2020)/.test(own) && fs.readFileSync(path.join(downloadsPath, own), 'utf8').includes('Synthetic deficiency'), own);

  // The last change is made just before leaving the view.
  await inTool(`(ans('3(i)(b)', 'C'), true)`);
  await sleep(100);
  await clickButton('Questionnaire');
  await sleep(500);
  if (await clickButton('Save')) await sleep(1000);
  await waitFor(`Boolean(document.querySelector('nav[aria-label="CARO clauses"]'))`, 10000);
  const row = (await query({ table: 'caro_tool_workspaces', action: 'select', filters: [{ column: 'engagement_id', operator: 'eq', value: one.id }] })).data?.find((r) => r.engagement_id === one.id);
  const state = row ? (typeof row.state === 'string' ? JSON.parse(row.state) : row.state) : {};
  check('a change made just before leaving is kept', state.ans?.['3(i)(b)']?.o === 'C', state.ans);
  const answers = await query({ table: 'caro_clause_responses', action: 'select', filters: [{ column: 'engagement_id', operator: 'eq', value: one.id }] });
  check('questionnaire answers are untouched', !answers.error && answers.data.length === 0, answers);
  check('the questionnaire says it is not exported', await waitFor(`document.querySelector('[data-caro-source]')?.textContent.startsWith('The Export tab uses the Reporting Tool')`, 10000), await sourceNote());

  // The Export tab.
  await evaluate("(location.hash = '#/audit-report?tab=export', true)");
  const line = await checklistCaro();
  // 3(i)(b) is answered too, but its wording still has blanks.
  check('Export counts the Reporting Tool answers', /1 of 45 done in the Reporting Tool/.test(line || ''), line);
  await screenshot('05-export');
  await clickButton('Download CARO PDF');
  const pdf = await downloaded('.pdf');
  check('CARO PDF is saved as CARO', /^CARO_Synthetic/.test(pdf), pdf);
  const pdfWords = pdf ? await pdfText(path.join(downloadsPath, pdf)) : '';
  check('and its pages show the wording', pdfWords.includes('Syntheticdeficiency') && pdfWords.includes('[3(xx)(b)notyetanswered]'), pdfWords.slice(0, 400));
  const freeButton = (label) => waitFor(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)`, 60000);
  await freeButton('Download PDF');
  fs.renameSync(path.join(downloadsPath, pdf), path.join(downloadsPath, 'caro-first'));
  await clickButton('Download PDF');
  const packPdf = await downloaded('.pdf');
  const packWords = packPdf ? await pdfText(path.join(downloadsPath, packPdf)) : '';
  check('a second PDF in the same session is not blank', packWords.includes('Syntheticmainreport') && packWords.includes('Syntheticdeficiency'), packWords.slice(0, 200));
  await freeButton('Download Word');
  await clickButton('Download Word');
  const docx = await downloaded('.docx');
  const xml = docx ? await (await require('jszip').loadAsync(fs.readFileSync(path.join(downloadsPath, docx)))).file('word/document.xml').async('string') : '';
  const text = xml.replace(/<[^>]+>/g, '');
  check('the Word report pack has the tool\'s wording, opening words and unanswered marks', text.includes('Synthetic main report') && text.includes('Synthetic deficiency') && text.includes('we state that:') && text.includes('[3(ii)(a) not yet answered]') && text.includes('Annexure - C'), text.slice(0, 600));

  // Every clause "Not complied" with its table, one long table and one long paragraph: no word is lost over the pages.
  await evaluate("(location.hash = '#/audit-report?tab=caro', true)");
  await openTool();
  await inTool(`(clausesFor(eng()).forEach((c) => { const x = A(c.id); x.o = 'NC'; tokens(tpl(c.id, 'NC')).forEach((k) => { x.f[k] = 'filled'; }); const n = tblCols(c.id, 'NC'); if (n) x.tb.NC = Array.from({ length: c.id === '3(ii)(b)' ? 70 : 3 }, (_, r) => n.map((_v, i) => 'q' + byIdIndex(c.id) + 'r' + r + 'c' + i + 'z')); }), A('3(xix)').ov.NC = Array.from({ length: 700 }, (_, k) => 'w' + k + 'z').join(' '), save(), true)`.replaceAll('byIdIndex(c.id)', 'CL.indexOf(c)'));
  await waitSaved();
  const expected = await inTool("[...clausesFor(eng()).flatMap((c) => tblCols(c.id, 'NC') ? A(c.id).tb.NC.flat() : []), ...A('3(xix)').ov.NC.split(' ')]");
  fs.renameSync(path.join(downloadsPath, packPdf), path.join(downloadsPath, 'pack-first'));
  await evaluate("(location.hash = '#/audit-report?tab=export', true)");
  check('all 45 clauses done', /45 of 45 done/.test(await checklistCaro() || ''));
  await clickButton('Download CARO PDF');
  const fullPdf = await downloaded('.pdf');
  const fullWords = fullPdf ? await pdfText(path.join(downloadsPath, fullPdf)) : '';
  const lost = expected.filter((w) => !fullWords.includes(w));
  check(`a long PDF keeps all ${expected.length} table values and words`, expected.length > 1000 && lost.length === 0, { lost: lost.length, first: lost.slice(0, 5) });

  check('an assignment answered only in the Questionnaire opens there', await openAsUser(EMAIL, password, old, HASH) && await waitFor(`Boolean(document.querySelector('nav[aria-label="CARO clauses"]'))`, 30000));
  await evaluate("(location.hash = '#/audit-report?tab=export', true)");
  const oldLine = await checklistCaro();
  check('and its Export still uses the Questionnaire', /1 of 51 done in the Questionnaire/.test(oldLine || ''), oldLine);

  check('second engagement opens', await openAsUser(EMAIL, password, two, HASH) && await openTool());
  const second = await inTool('({ meta: eng().meta, ans: eng().ans, n: Object.keys(store.engs).length })');
  check('second engagement has its own details and no answers of the first', second.meta.company === two.client_name && second.meta.fyEnd === '2025-03-31' && second.meta.type === 'Consolidated' && !Object.keys(second.ans).length && second.n === 1, second);
  check('no client data in localStorage', await inTool(`!localStorage.getItem('rr_caro2020_tool_v1')`));

  await closeApp();
  await launch();
  check('after a restart', await openAsUser(EMAIL, password, one, HASH) && await openTool());
  check('answers are back', await inTool(`getA('3(i)(b)').o === 'NC' && wording('3(i)(a)(A)').includes('filled') && eng().meta.para === '1'`));
  check('no client data in localStorage after closing', await inTool(`!localStorage.getItem('rr_caro2020_tool_v1')`));
  await screenshot('04-restored');

  const lock = await query({ table: 'audit_report_setup', action: 'update', data: { locked: 1, report_status: 'finalized' }, filters: [{ column: 'engagement_id', operator: 'eq', value: one.id }] });
  if (lock.error) throw new Error(lock.error.message);
  await openAsUser(EMAIL, password, one, HASH);
  await openTool();
  await inTool(`(ans('3(i)(b)', 'C'), true)`);
  check('finalised report: read only', (await status()) === 'Read only' && await inTool(`getA('3(i)(b)').o === 'NC' && [...document.querySelectorAll('#rows input, #rows textarea')].every((e) => e.readOnly)`), await status());
  const refused = await query({ table: 'caro_tool_workspaces', action: 'update', data: { state: '{}' }, filters: [{ column: 'engagement_id', operator: 'eq', value: one.id }] });
  check('the main process refuses a write to a finalised report', /finalised/.test(refused.error?.message || ''), refused);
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
