'use strict';

// Real IPC persistence and locks, on an isolated synthetic profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-ifc-'));
app.setPath('userData', profile);
const handlers = new Map();
const register = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (name, handler) => { handlers.set(name, handler); return register(name, handler); };
require('../electron/main.cjs');
const event = { sender: { isDestroyed: () => false } };
const call = (name, data) => handlers.get(name)(event, data);
const query = (data) => call('sqlite-query', data);
const ok = (result) => { assert.equal(result.error, null, JSON.stringify(result.error)); return result.data; };

app.whenReady().then(async () => {
  for (let i = 0; i < 600 && !BrowserWindow.getAllWindows().length; i++) await new Promise((r) => setTimeout(r, 100));
  const user = ok(await call('sqlite-auth', { action: 'signup', email: 'ifc@example.test', password: 'synthetic-pass-1' }));
  const client = ok(await query({ table: 'clients', action: 'insert', data: { name: 'Synthetic IFC', created_by: user.user_id } }))[0];
  for (const id of ['ifc-one', 'ifc-two']) ok(await query({ table: 'engagements', action: 'insert', data: { id, name: id, client_id: client.id, client_name: 'Synthetic IFC', financial_year: id === 'ifc-one' ? '2025-26' : '2024-25', created_by: user.user_id } }));
  const row = {
    engagement_id: 'ifc-one', opinion_type: 'unmodified', opinion_paragraph: 'Synthetic saved opinion',
    basis_for_opinion: null, management_responsibility_section: 'Synthetic management',
    auditor_responsibility_section: 'Synthetic auditor', ifc_meaning_section: 'Synthetic meaning',
    inherent_limitations_section: 'Synthetic limitations', has_material_weaknesses: false,
    material_weaknesses: [], has_significant_deficiencies: false, significant_deficiencies: [],
    additional_sections: [], report_status: 'draft', version_number: 1, created_by: user.user_id,
    updated_at: new Date().toISOString(),
  };
  const save = (data) => query({ table: 'ifc_report_content', action: 'upsert', data, onConflict: 'engagement_id' });
  const saved = ok(await save(row))[0];
  assert.equal(saved.opinion_paragraph, row.opinion_paragraph);
  assert.equal(ok(await save({ ...row, opinion_paragraph: 'Revised synthetic opinion' }))[0].id, saved.id);
  const read = (id) => query({ table: 'ifc_report_content', action: 'select', filters: [{ column: 'engagement_id', value: id }] });
  assert.equal(ok(await read('ifc-one'))[0].opinion_paragraph, 'Revised synthetic opinion');
  assert.equal(ok(await read('ifc-two')).length, 0);
  ok(await query({ table: 'audit_report_setup', action: 'insert', data: { engagement_id: 'ifc-one', report_status: 'finalized', locked: true, created_by: user.user_id } }));
  assert.match((await save(row)).error.message, /finalised/);
  console.log('PASS: IFC insert, update, reopen, engagement isolation and finalised lock');
  if (process.argv.includes('--ui')) {
    const win = BrowserWindow.getAllWindows()[0];
    win.hide();
    await win.loadURL('http://localhost:8080/');
    const evaluate = (code) => win.webContents.executeJavaScript(code);
    const until = async (code) => {
      for (let i = 0; i < 300; i++) {
        if (await evaluate(code)) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`Timed out: ${code}`);
    };
    await evaluate(`(async () => {
      const {default: React} = await import('/node_modules/.vite/deps/react.js');
      const {default: {createRoot}} = await import('/node_modules/.vite/deps/react-dom_client.js');
      const {AuthProvider, useAuth} = await import('/src/contexts/AuthContext.tsx');
      const {IFCReportEditor} = await import('/src/components/audit-report/IFCReportEditor.tsx');
      const {Toaster} = await import('/src/components/ui/sonner.tsx');
      const node = document.createElement('div'); document.body.appendChild(node);
      window.ifcNode = node;
      function Harness() {
        const auth = useAuth(); window.ifcAuth = auth;
        return auth.user ? React.createElement(IFCReportEditor, {engagementId:'ifc-two', clientName:'Synthetic IFC', financialYear:'2024-25'}) : null;
      }
      window.ifcRoot = createRoot(node);
      window.ifcRoot.render(React.createElement(AuthProvider, null, React.createElement(Harness), React.createElement(Toaster)));
    })()`);
    await until('window.ifcAuth && !window.ifcAuth.loading');
    assert.equal((await evaluate(`window.ifcAuth.signIn('ifc@example.test','synthetic-pass-1')`)).error, null);
    await until(`!!window.ifcNode.querySelector('textarea')`);
    await evaluate(`Array.from(window.ifcNode.querySelectorAll('button')).find(b=>b.textContent.trim()==='Preview').click()`);
    await until(`window.ifcNode.textContent.includes('IFC Report Preview')`);
    assert.equal(await evaluate(`window.ifcNode.textContent.includes('[Opinion paragraph not yet entered]')`), false);
    const persisted = ok(await read('ifc-two'))[0];
    assert.match(persisted.opinion_paragraph, /Synthetic IFC/);
    assert.ok(persisted.management_responsibility_section.length > 50);
    console.log('PASS: real IFC editor Preview saves default wording and shows the opinion');
    await evaluate(`Array.from(window.ifcNode.querySelectorAll('button')).find(b=>b.textContent.trim()==='Save Preview').click()`);
    await until(`Array.from(document.querySelectorAll('[data-sonner-toast]')).some(n=>n.textContent.includes('Preview saved'))`);
    const preview = ok(await query({ table: 'audit_report_documents', action: 'select', filters: [{ column: 'engagement_id', value: 'ifc-two' }] }));
    assert.ok(preview.some((d) => d.content_html?.includes('Synthetic IFC')));
    ok(await query({ table: 'audit_report_setup', action: 'insert', data: { engagement_id: 'ifc-two', report_status: 'finalized', locked: true, created_by: user.user_id } }));
    await evaluate(`Array.from(window.ifcNode.querySelectorAll('button')).find(b=>b.textContent.trim()==='Back to Edit').click()`);
    await until(`!!window.ifcNode.querySelector('textarea')`);
    await evaluate(`(() => {
      const field = window.ifcNode.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Attempted change on finalised report');
      field.dispatchEvent(new Event('input', {bubbles:true}));
    })()`);
    await evaluate(`Array.from(window.ifcNode.querySelectorAll('button')).find(b=>b.textContent.trim()==='Preview').click()`);
    await until(`Array.from(document.querySelectorAll('[data-sonner-toast]')).some(n=>n.textContent.includes('Failed to save IFC report content: The audit report is finalised'))`);
    assert.equal(await evaluate(`window.ifcNode.textContent.includes('IFC Report Preview')`), false);
    assert.equal(await evaluate(`Array.from(window.ifcNode.querySelectorAll('button')).find(b=>b.textContent.trim()==='Save').disabled`), false);
    console.log('PASS: Save Preview persists HTML; a refused save shows the lock reason and retains the editor');
  }
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
