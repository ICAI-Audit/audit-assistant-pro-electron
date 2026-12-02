// Client identity numbers (T-116) in the real application. Run through scripts/test-client-fields-ui.cjs.
const fs = require('node:fs');
const path = require('node:path');

module.exports = (t) => async function identityPart() {
  const { cdp, evaluate, waitFor, sleep, goto, check, shot, press, typeText, clickReal, q, byText, sql, openAs, openAdminClients, setFile, clients } = t;
  const insert = async (table, data) => {
    const r = await evaluate(`globalThis.electronAPI.sqliteQuery(${JSON.stringify({ table, action: 'insert', data })})`);
    if (r.error) throw new Error(`${table}: ${r.error.message}`);
    return r.data[0];
  };
  const dialog = `[...document.querySelectorAll('[role="dialog"]')].at(-1)`;
  const field = (name) => `document.querySelector('[data-testid="client-${name}"]')`;
  const value = (name) => evaluate(`${field(name)}?.value ?? null`);
  const text = () => evaluate(`${dialog}?.innerText || ''`);
  const focusEnd = (name) => evaluate(`(() => { const i = ${field(name)}; i.scrollIntoView({ block: 'center' }); i.focus(); i.setSelectionRange(i.value.length, i.value.length); return true })()`);
  const caret = () => evaluate('document.activeElement.selectionStart');
  const setCaret = (at) => evaluate(`(document.activeElement.setSelectionRange(${at}, ${at}), true)`);
  const clear = async (name) => { await evaluate(`(() => { const i = ${field(name)}; i.focus(); i.select(); return true })()`); await press('Backspace'); };
  const paste = async (name, clip) => {
    await evaluate(`(() => { const a = document.createElement('textarea'); a.value = ${JSON.stringify(clip)}; ${dialog}.appendChild(a); a.focus(); a.select(); document.execCommand('copy'); a.remove(); return true })()`);
    await clear(name);
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'v', code: 'KeyV', modifiers: 2, windowsVirtualKeyCode: 86, commands: ['paste'] });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', modifiers: 2, windowsVirtualKeyCode: 86 });
    await sleep(300);
  };
  const pick = async (labelText) => {
    await clickReal(`[...${dialog}.querySelectorAll('button[role="combobox"]')].find((b) => /Company|LLP|Partnership|Trust|constitution/i.test(b.textContent))`);
    await clickReal(`[...document.querySelectorAll('[role="option"]')].find((o) => o.textContent.trim() === ${JSON.stringify(labelText)})`);
  };
  const addButton = byText('[role="dialog"] button', 'Add Client');
  const count = () => sql('SELECT COUNT(*) c FROM clients')[0].c;

  // ── Create form ──────────────────────────────────────────────────────────
  await openAs(t.getEngagements().e24, '#/');
  await openAdminClients();
  await clickReal(byText('button', 'Add Client'));
  await waitFor(`Boolean(${field('pan')})`, 10000);
  check('company: PAN (marked required) and CIN, no LLPIN', await evaluate(`${field('pan')}.required && ${field('pan')}.labels[0].textContent.includes('*') && Boolean(${field('cin')}) && !${field('llpin')}`));
  await evaluate(`(${field('pan')}.scrollIntoView({ block: 'center' }), true)`);
  await shot('client-identity', '01-create-empty');
  await t.setInput(`${dialog}.querySelector('input')`, 'Invented New Company Private Limited');
  const before = count();
  await clickReal(addButton);
  check('submit without PAN is blocked with the message', (await text()).includes('PAN is required to create a client.') && count() === before);
  check('the first invalid box is focused, aria-invalid and described by the message', await evaluate(`(() => { const i = ${field('pan')}; const d = document.getElementById(i.getAttribute('aria-describedby')); return document.activeElement === i && i.getAttribute('aria-invalid') === 'true' && d?.textContent === 'PAN is required to create a client.' })()`));
  await focusEnd('pan'); await typeText('abc 12'); await press('Tab');
  check('PAN is capitals without spaces; a bad one is named on leaving the box', await value('pan') === 'ABC12' && (await text()).includes('Enter a valid PAN (for example ABCDE1234F).'), await value('pan'));
  await typeText('u12');
  await clickReal(addButton);
  await evaluate(`(${field('pan')}.scrollIntoView({ block: 'center' }), true)`);
  check('a bad CIN is named', (await text()).includes('Enter a valid 21-character CIN.'));
  await shot('client-identity', '02-create-errors');
  await clear('pan'); await typeText('aaaci1234a'); await press('Tab');
  check('duplicate PAN warns without blocking', (await text()).includes(`A client with this PAN already exists: ${clients.company.name}`));
  await clear('pan'); await typeText('abcpe9999f'); await press('Tab');
  check('a 4th character that does not fit the type warns', (await text()).includes('The 4th character of this PAN is "P"'));

  // ── LLPIN box ────────────────────────────────────────────────────────────
  await pick('Limited Liability Partnership (LLP)');
  check('LLP: LLPIN replaces CIN', await evaluate(`Boolean(${field('llpin')}) && !${field('cin')}`));
  await focusEnd('llpin'); await typeText('1aa');
  check('digits are refused among the first three', await value('llpin') === 'AA', await value('llpin'));
  await typeText('a');
  check('the hyphen appears after the third letter', await value('llpin') === 'AAA-' && await caret() === 4, [await value('llpin'), await caret()]);
  await evaluate(`(${field('llpin')}.scrollIntoView({ block: 'center' }), true)`);
  await typeText('b12');
  check('letters are refused after the hyphen', await value('llpin') === 'AAA-12', await value('llpin'));
  await shot('client-identity', '03-llpin-mid-typing');
  await press('Backspace'); await press('Backspace');
  check('Backspace removes the digits, leaving the hyphen', await value('llpin') === 'AAA-', await value('llpin'));
  await press('Backspace');
  check('a further Backspace removes the hyphen', await value('llpin') === 'AAA', await value('llpin'));
  await press('Backspace');
  check('then a letter', await value('llpin') === 'AA');
  await typeText('a1234567');
  check('never more than 8 characters', await value('llpin') === 'AAA-1234', await value('llpin'));
  await setCaret(6); await press('Backspace');
  check('editing in the middle keeps the caret', await value('llpin') === 'AAA-134' && await caret() === 5, [await value('llpin'), await caret()]);
  await typeText('2');
  check('typing in the middle keeps the caret', await value('llpin') === 'AAA-1234' && await caret() === 6, [await value('llpin'), await caret()]);
  for (const clip of ['AAA1234', 'aaa-1234', ' AAA 1234 ', 'AAA-1234']) {
    await paste('llpin', clip);
    check(`pasting ${JSON.stringify(clip)} gives AAA-1234`, await value('llpin') === 'AAA-1234', await value('llpin'));
  }
  await clear('llpin'); await typeText('aab12'); await press('Tab');
  await clickReal(addButton);
  check('a bad LLPIN is named and blocks', (await text()).includes('Enter a valid LLPIN (for example AAA-1234).') && count() === before);
  await clear('pan'); await typeText('abcfe9999f');
  await focusEnd('llpin'); await typeText('34'); await press('Tab');
  await evaluate(`(${field('pan')}.scrollIntoView({ block: 'center' }), true)`);
  await shot('client-identity', '04-create-valid');
  // Category is required for a new client (one Add Client form everywhere); State and PIN stay usable beside the new boxes.
  const categoryBox = `[...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes('Add New Client')).querySelector('button[role="checkbox"]')`;
  await evaluate(`(${categoryBox}.click(), true)`);
  await clickReal(addButton);
  await sleep(1500);
  const made = sql(`SELECT pan, cin, constitution FROM clients WHERE name = 'Invented New Company Private Limited'`)[0];
  check('a valid client is created with the saved forms', made && made.pan === 'ABCFE9999F' && made.cin === 'AAB-1234' && made.constitution === 'llp', made);

  // ── Editing an older client is not blocked ───────────────────────────────
  const legacy = await insert('clients', { name: 'Legacy No Numbers Limited', constitution: 'company', industry: 'Trader', cin: 'old-ref' });
  await openAdminClients();
  await clickReal(t.rowButton(legacy.name));
  await waitFor(`Boolean(${field('pan')})`, 10000);
  await t.setInput(`${dialog}.querySelectorAll('input[placeholder="John Doe"]')[0]`, 'Someone');
  await clickReal(byText('[role="dialog"] button', 'Save Changes'));
  await sleep(1500);
  const edited = sql('SELECT contact_person, pan, cin FROM clients WHERE id = ?', legacy.id)[0];
  check('another field of a client without PAN can be saved; old numbers untouched', edited.contact_person === 'Someone' && edited.pan === null && edited.cin === 'old-ref', edited);

  // ── Quick add ────────────────────────────────────────────────────────────
  await goto('#/engagements');
  await clickReal(byText('button', 'New Engagement'));
  await sleep(600);
  await clickReal(`document.querySelector('[role=dialog] [role=combobox]')`);
  await clickReal(byText('[cmdk-item]', 'Add new client'));
  await waitFor(`Boolean(${field('pan')})`, 8000);
  await t.setInput(`${dialog}.querySelector('input')`, 'Quick Client');
  await clickReal(`[...${dialog}.querySelectorAll('[role=checkbox], button, label')].find((e) => e.textContent.trim() === 'Trader')`);
  const quickBefore = count();
  await clickReal(addButton);
  check('quick add: blocked without a PAN', (await text()).includes('PAN is required to create a client.') && count() === quickBefore, (await text()).slice(0, 400));
  await press('Escape'); await sleep(400); await press('Escape'); await sleep(400);

  // ── "Complete client details" ────────────────────────────────────────────
  const engagementFor = (client) => insert('engagements', { name: `Audit of ${client.name}`, client_id: client.id, client_name: client.name, financial_year: '2024-25', engagement_type: 'statutory', created_by: t.getEngagements().e24.created_by });
  const company = await insert('clients', { name: 'Pending Company Private Limited', constitution: 'company' });
  const llp = await insert('clients', { name: 'Pending Ventures LLP', constitution: 'llp', pan: 'bad' });
  const trust = await insert('clients', { name: 'Pending Charitable Trust', constitution: 'trust' });
  const [eCompany, eLlp, eTrust] = [await engagementFor(company), await engagementFor(llp), await engagementFor(trust)];
  const prompt = `document.querySelector('[data-testid="client-details-prompt"]')`;
  const shown = () => waitFor(`Boolean(${prompt})`, 8000);
  const notShown = async () => { await sleep(3000); return evaluate(`!${prompt}`); };
  // Switches the engagement in the running session, from the selector screen.
  const open = async (engagement) => {
    await goto('#/select-engagement'); await sleep(800);
    await clickReal(`[...document.querySelectorAll('button, [role=button], div.cursor-pointer, [class*=cursor-pointer]')].filter((e) => e.textContent.includes(${JSON.stringify(engagement.name)})).at(-1)`);
  };

  await openAs(eCompany, '#/');
  check('a company without PAN: the pop-up appears with its name', await shown() && (await text()).includes('Complete client details') && (await text()).includes(company.name));
  check('company pop-up: PAN, optional CIN, Save and Remind me later', await evaluate(`Boolean(${field('pan')} && ${field('cin')} && !${field('llpin')} && ${byText('button', 'Remind me later')} && ${byText('[data-testid="client-details-prompt"] button', 'Save')})`));
  await shot('client-identity', '05-popup-company');
  await clickReal(byText('button', 'Remind me later'));
  check('Remind me later closes it', await evaluate(`!${prompt}`));

  await open(eLlp);
  check('an LLP with a bad PAN: pop-up with the LLPIN box', await shown() && await evaluate(`Boolean(${field('llpin')} && !${field('cin')}) && ${field('pan')}.value === 'BAD'`));
  await shot('client-identity', '06-popup-llp');
  await press('Escape');
  await open(eTrust);
  check('another type: PAN only', await shown() && await evaluate(`Boolean(${field('pan')} && !${field('cin')} && !${field('llpin')})`));
  await shot('client-identity', '07-popup-other');
  await clickReal(byText('[data-testid="client-details-prompt"] button', 'Save'));
  check('pop-up Save without a PAN is blocked', (await text()).includes('PAN is required to create a client.'));
  await clickReal(byText('button', 'Remind me later'));
  await open(eCompany);
  check('at most once per client in a session', await notShown());

  await openAs(eCompany, '#/');
  check('shown again in a new session until the PAN is saved', await shown());
  await focusEnd('pan'); await typeText('aaacp1234c');
  await clickReal(byText('[data-testid="client-details-prompt"] button', 'Save'));
  await sleep(1500);
  const savedRow = sql('SELECT pan, cin FROM clients WHERE id = ?', company.id)[0];
  check('Save keeps the PAN and closes', savedRow.pan === 'AAACP1234C' && savedRow.cin === null && await evaluate(`!${prompt}`), savedRow);
  await openAs(eCompany, '#/');
  check('not shown again once the PAN is saved', await notShown());

  await openAs(eLlp, '#/');
  await shown();
  await clear('pan'); await typeText('aaafp1234c'); await focusEnd('llpin'); await typeText('abc4321');
  await clickReal(byText('[data-testid="client-details-prompt"] button', 'Save'));
  await sleep(1500);
  const llpRow = sql('SELECT pan, cin FROM clients WHERE id = ?', llp.id)[0];
  check('pop-up Save keeps PAN and LLPIN', llpRow.pan === 'AAAFP1234C' && llpRow.cin === 'ABC-4321', llpRow);

  // ── Excel import with mixed rows ─────────────────────────────────────────
  const XLSX = require(path.join(t.projectRoot, 'node_modules', 'xlsx'));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([
    { 'Client Name': 'Mixed Good', Category: 'Trader', PAN: 'aaapm1111a', 'CIN / LLPIN': '' },
    { 'Client Name': 'Mixed No Pan', Category: 'Trader', PAN: '' },
    { 'Client Name': 'Mixed Llpin', Category: 'Trader', PAN: 'AAAFM2222A', LLPIN: 'abc-12' },
  ]), 'Clients');
  const file = path.join(t.runtimeRoot, 'mixed.xlsx');
  XLSX.writeFile(book, file);
  await openAdminClients();
  await clickReal(byText('button', 'Bulk Import'));
  await waitFor(`Boolean(document.querySelector('#client-file-upload'))`, 8000);
  await setFile('#client-file-upload', file);
  check('import: the row without a PAN is listed with its reason', await waitFor(`document.querySelector('[data-testid="import-rejected"]')?.innerText.includes('Row 3, Mixed No Pan: PAN is required to create a client.')`, 10000));
  check('import: two rows can be imported', await evaluate(`Boolean(${byText('[role=dialog] button', 'Import 2 Client(s)')})`));
  await shot('client-identity', '08-import-mixed');
  const box = `document.querySelector('[data-testid="import-identity-warnings"] input')`;
  await evaluate(`(() => { const i = ${box}; i.focus(); i.setSelectionRange(i.value.length, i.value.length); return true })()`);
  await typeText('34');
  check('import preview: the LLPIN can be corrected in the same box', await evaluate(`${box}.value === 'ABC-1234'`));
  await clickReal(byText('[role=dialog] button', 'Import 2 Client(s)'));
  await sleep(2000);
  const imported = sql(`SELECT name, pan, cin FROM clients WHERE name LIKE 'Mixed %' ORDER BY name`);
  check('import saves the valid rows only', JSON.stringify(imported) === JSON.stringify([{ name: 'Mixed Good', pan: 'AAAPM1111A', cin: null }, { name: 'Mixed Llpin', pan: 'AAAFM2222A', cin: 'ABC-1234' }]), imported);
  void fs; void q;
};
