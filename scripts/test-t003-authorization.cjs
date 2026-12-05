const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const projectRoot = path.resolve(__dirname, '..');
const electronPath = require('electron');
const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'icai-vera-t003-'));
const profilePath = path.join(runtimeRoot, 'user-data');
const downloadsPath = path.join(runtimeRoot, 'downloads');
const launchPath = path.join(runtimeRoot, 'electron-app');
const entryPath = path.join(__dirname, 't003-electron-entry.cjs');
const databasePath = path.join(profilePath, 'audit_assistant.db');
let child;
let socket;
let nextCdpId = 0;
const pendingCdp = new Map();
let cdpReady;
let stdout = '';
let stderr = '';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function waitForChildExit(timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!child || child.exitCode !== null) {
      resolve();
      return;
    }

    const timer = setTimeout(() => reject(new Error('Electron did not exit after CDP Browser.close')), timeoutMs);
    child.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function requestJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        if (response.statusCode !== 200) {
          reject(new Error(`CDP endpoint returned HTTP ${response.statusCode}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    }).on('error', reject);
  });
}

async function waitForPage(port, timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const targets = await requestJson(`http://127.0.0.1:${port}/json/list`);
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  throw new Error(`Electron renderer did not expose a CDP page. stdout=${stdout}\nstderr=${stderr}`);
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timeout = setTimeout(() => reject(new Error('Timed out connecting to Electron CDP')), 10000);

    ws.addEventListener('open', () => {
      clearTimeout(timeout);
      socket = ws;
      ws.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.id && pendingCdp.has(message.id)) {
          const { resolve: resolveCall, reject: rejectCall } = pendingCdp.get(message.id);
          pendingCdp.delete(message.id);
          if (message.error) {
            rejectCall(new Error(message.error.message));
          } else {
            resolveCall(message.result);
          }
        }
      });
      ws.addEventListener('close', () => {
        for (const { reject: rejectCall } of pendingCdp.values()) {
          rejectCall(new Error('Electron CDP connection closed'));
        }
        pendingCdp.clear();
      });
      resolve();
    });

    ws.addEventListener('error', () => {
      clearTimeout(timeout);
      reject(new Error('Electron CDP connection failed'));
    }, { once: true });
  });
}

function cdp(method, params = {}) {
  const id = ++nextCdpId;
  return new Promise((resolve, reject) => {
    pendingCdp.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const response = await cdp('Runtime.evaluate', {
    expression: `(async () => (${expression}))()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  }
  return response.result.value;
}

async function waitForApi() {
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    try {
      if (await evaluate('Boolean(globalThis.electronAPI)')) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`electronAPI did not become available. stdout=${stdout}\nstderr=${stderr}`);
}

async function query(payload) {
  return evaluate(`globalThis.electronAPI.sqliteQuery(${JSON.stringify(payload)})`);
}

async function auth(action, email, password, fullName) {
  return evaluate(`globalThis.electronAPI.sqliteAuth(${JSON.stringify({ action, email, password, fullName })})`);
}

async function login(email, password) {
  const result = await auth('login', email, password);
  assert.equal(result.error, null, `login failed for ${email}: ${result.error?.message}`);
  return result.data;
}

async function insert(table, row) {
  const result = await query({ table, action: 'insert', data: row });
  assert.equal(result.error, null, `insert ${table} failed: ${result.error?.message}`);
  return result.data[0];
}

async function assertDenied(t, label, policy, evidence, operation) {
  await t.test(label, async () => {
    const result = await operation();
    const denied = Boolean(result?.error);
    console.log(`[T003 ${denied ? 'DENIED' : 'ALLOWED'}] ${label}; expected=${policy}; evidence=${evidence}; result=${JSON.stringify(result)}`);
    assert.equal(denied, true, `${label} should have been rejected by the active main-process handler`);
  });
}

async function testHarness(t) {
  const port = await getFreePort();
  fs.mkdirSync(profilePath);
  fs.mkdirSync(downloadsPath);
  fs.mkdirSync(launchPath);
  fs.writeFileSync(path.join(launchPath, 'package.json'), JSON.stringify({
    name: 'icai-vera-t003-test-harness',
    version: '1.0.0',
    main: entryPath,
  }));

  child = spawn(electronPath, [
    '--no-sandbox',
    '--disable-gpu',
    `--remote-debugging-port=${port}`,
    launchPath,
  ], {
    cwd: projectRoot,
    windowsHide: true,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      T003_PROJECT_ROOT: projectRoot,
      T003_USER_DATA: profilePath,
      T003_DOWNLOADS: downloadsPath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  const isolationMarker = `T003_PROFILE_ISOLATED ${JSON.stringify({
    userData: profilePath,
    downloads: downloadsPath,
    databaseExisted: false,
  })}`;
  const markerDeadline = Date.now() + 20000;
  while (!stdout.includes(isolationMarker) && Date.now() < markerDeadline && child.exitCode === null) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(stdout.includes(isolationMarker), `Electron did not verify the isolated profile before loading main.cjs. stdout=${stdout}\nstderr=${stderr}`);
  assert.equal(fs.existsSync(databasePath), false, 'Production main opened the database before the isolation marker.');

  const page = await waitForPage(port);
  await connectCdp(page.webSocketDebuggerUrl);
  await cdp('Runtime.enable');
  await waitForApi();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(path.resolve(profilePath), path.resolve(JSON.parse(stdout.match(/T003_PROFILE_ISOLATED (.+)/)[1]).userData));

  await assertDenied(
    t,
    'anonymous database read before signup is denied',
    'deny unauthenticated access',
    'electron/sqlite-authorization.cjs AccessControl.canAccess returns Not authenticated for null users',
    async () => query({ table: 'engagements', action: 'select' }),
  );

  const adminEmail = 't003-admin@example.invalid';
  const managerEmail = 't003-manager@example.invalid';
  const staffEmail = 't003-staff@example.invalid';
  const password = 'Synthetic-T003-Password-Not-For-Use-Anywhere';

  const adminSignup = await auth('signup', adminEmail, password, 'Synthetic T003 Admin');
  assert.equal(adminSignup.error, null, `synthetic admin signup failed: ${adminSignup.error?.message}`);
  const admin = adminSignup.data;
  assert.equal(admin.role, 'admin', 'first synthetic account should receive the production first-user role');

  // S-05: public sign-up is only for the first account; later users are created by
  // an Admin, Partner or Manager. The admin session from the sign-up above is active.
  const closedSignup = await auth('signup', 't003-intruder@example.invalid', password, 'Synthetic Intruder');
  assert.ok(closedSignup.error, 'a second public sign-up must be refused');
  const createUser = (email, fullName, role) => evaluate(
    `globalThis.electronAPI.sqliteAuth(${JSON.stringify({ action: 'admin_create_user', email, password, fullName, role })})`
  );
  const managerSignup = await createUser(managerEmail, 'Synthetic T003 Manager', 'manager');
  assert.equal(managerSignup.error, null, `synthetic manager creation failed: ${managerSignup.error?.message}`);
  const staffSignup = await createUser(staffEmail, 'Synthetic T003 Staff', 'staff');
  assert.equal(staffSignup.error, null, `synthetic staff creation failed: ${staffSignup.error?.message}`);
  const manager = managerSignup.data;
  const staff = staffSignup.data;

  // A designation given at account creation is stored; one that is not on the list creates no account.
  const createWithDesignation = (email, designation) => evaluate(
    `globalThis.electronAPI.sqliteAuth(${JSON.stringify({ action: 'admin_create_user', email, password, fullName: 'Synthetic T003 Designated', role: 'staff', designation })})`
  );
  const unlisted = await createWithDesignation('t003-unlisted@example.invalid', 'Synthetic Unlisted Title');
  assert.ok(unlisted.error, 'an unlisted designation must be refused');
  const designated = await createWithDesignation('t003-designated@example.invalid', 'Associate');
  assert.equal(designated.error, null, `designated account creation failed: ${designated.error?.message}`);
  const designationRows = await query({ table: 'profiles', action: 'select' });
  assert.equal(designationRows.data.find((p) => p.user_id === designated.data.user_id)?.designation, 'Associate');
  assert.ok(!designationRows.data.some((p) => p.email === 't003-unlisted@example.invalid'), 'refused request must not create a profile');

  await login(adminEmail, password);
  const managerRoleChange = await query({
    table: 'user_roles',
    action: 'update',
    filters: [{ column: 'user_id', value: manager.user_id }],
    data: { role: 'manager' },
  });
  assert.equal(managerRoleChange.error, null, 'failed to assign synthetic manager role');

  await login(adminEmail, password);
  const clientA = await insert('clients', { id: 't003-client-a', name: 'Synthetic Client A' });
  const clientB = await insert('clients', { id: 't003-client-b', name: 'Synthetic Client B' });
  await login(adminEmail, password);
  const engagementA = await insert('engagements', {
    id: 't003-engagement-a',
    name: 'Synthetic Engagement A',
    client_id: clientA.id,
    client_name: clientA.name,
    financial_year: '2025-26',
    created_by: admin.user_id,
  });
  const engagementB = await insert('engagements', {
    id: 't003-engagement-b',
    name: 'Synthetic Engagement B',
    client_id: clientB.id,
    client_name: clientB.name,
    financial_year: '2025-26',
    created_by: admin.user_id,
  });

  for (const [engagement, user] of [[engagementA, staff], [engagementA, manager]]) {
    await insert('engagement_assignments', {
      id: `t003-assignment-${engagement.id}-${user.user_id}`,
      engagement_id: engagement.id,
      user_id: user.user_id,
      role: user === staff ? 'staff' : 'manager',
    });
  }

  await login(adminEmail, password);
  // Engagement-scoped fixtures live in `risks` (audit_procedures was removed with the
  // unused-table clean-up). Parent-relation fixtures use audit_programs_new ->
  // audit_program_sections and tax_audit_engagements -> tax_audit_clause_responses /
  // tax_audit_clause_evidence, which still exist and are covered by PARENT_RELATIONS.
  const riskA = await insert('risks', {
    id: 't003-risk-a',
    engagement_id: engagementA.id,
    risk_area: 'Synthetic',
    description: 'Synthetic risk A',
    combined_risk: 'medium',
    created_by: admin.user_id,
  });
  const riskB = await insert('risks', {
    id: 't003-risk-b',
    engagement_id: engagementB.id,
    risk_area: 'Synthetic',
    description: 'Synthetic risk B',
    combined_risk: 'medium',
    created_by: admin.user_id,
  });
  const programA = await insert('audit_programs_new', {
    id: 't003-program-a',
    engagement_id: engagementA.id,
    client_id: clientA.id,
    name: 'Synthetic audit program A',
    created_by: admin.user_id,
  });
  const programB = await insert('audit_programs_new', {
    id: 't003-program-b',
    engagement_id: engagementB.id,
    client_id: clientB.id,
    name: 'Synthetic audit program B',
    created_by: admin.user_id,
  });
  const taxAuditA = await insert('tax_audit_engagements', {
    id: 't003-tax-audit-a',
    engagement_id: engagementA.id,
    client_id: clientA.id,
    financial_year: '2025-26',
    created_by: admin.user_id,
  });
  const taxAuditB = await insert('tax_audit_engagements', {
    id: 't003-tax-audit-b',
    engagement_id: engagementB.id,
    client_id: clientB.id,
    financial_year: '2025-26',
    created_by: admin.user_id,
  });
  const clauseResponseA = await insert('tax_audit_clause_responses', {
    id: 't003-clause-a',
    tax_audit_id: taxAuditA.id,
    clause_key: 'clause_1',
    clause_no: '1',
    clause_title: 'Synthetic clause A',
  });
  const lockedEvidence = await insert('evidence_files', {
    id: 't003-evidence-locked',
    engagement_id: engagementA.id,
    name: 'Synthetic locked evidence',
    file_path: 't003-engagement-a/locked.pdf',
    file_type: 'application/octet-stream',
    file_size: 4,
    uploaded_by: admin.user_id,
  });
  assert.equal((await query({ table: 'evidence_files', action: 'update', filters: [{ column: 'id', value: lockedEvidence.id }], data: { locked: 1 } })).error, null);
  const approvedEvidence = await insert('evidence_files', {
    id: 't003-evidence-approved',
    engagement_id: engagementA.id,
    name: 'Synthetic approved evidence',
    file_path: 't003-engagement-a/approved.pdf',
    file_type: 'application/octet-stream',
    file_size: 4,
    uploaded_by: admin.user_id,
  });
  assert.equal((await query({ table: 'evidence_files', action: 'update', filters: [{ column: 'id', value: approvedEvidence.id }], data: { approval_stage: 'approved' } })).error, null);
  const foreignEvidence = await insert('evidence_files', {
    id: 't003-evidence-b',
    engagement_id: engagementB.id,
    name: 'Synthetic engagement B evidence',
    file_path: 't003-engagement-b/private.pdf',
    file_type: 'application/octet-stream',
    file_size: 4,
    uploaded_by: admin.user_id,
  });
  const crossLink = await query({
    table: 'tax_audit_clause_evidence',
    action: 'insert',
    data: {
      id: 't003-cross-link',
      tax_audit_id: taxAuditA.id,
      clause_response_id: clauseResponseA.id,
      clause_key: clauseResponseA.clause_key,
      evidence_file_id: foreignEvidence.id,
      linked_by: admin.user_id,
    },
  });

  await login(adminEmail, password);
  const fileSave = await evaluate(`globalThis.electronAPI.saveFile({
    bucket: 'evidence',
    path: 't003-engagement-b/private.pdf',
    buffer: Uint8Array.from([84, 51, 45, 66])
  })`);
  assert.equal(fileSave, 't003-engagement-b/private.pdf', 'failed to create synthetic evidence bytes');

  await t.test('manager role allows helper-authorized core update', async () => {
    await login(managerEmail, password);
    const result = await query({
      table: 'clients',
      action: 'update',
      filters: [{ column: 'id', value: clientA.id }],
      data: { name: 'Synthetic Client A Updated by Manager' },
    });
    console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] manager client update; helper=allow; rows=${result.data?.length}; error=${result.error?.message || 'none'}`);
    assert.equal(result.error, null);
    assert.equal(result.data[0].name, 'Synthetic Client A Updated by Manager');
  });

  await t.test('admin role follows partner-level core update permissions', async () => {
    await login(adminEmail, password);
    const result = await query({
      table: 'clients',
      action: 'update',
      filters: [{ column: 'id', value: clientB.id }],
      data: { name: 'Synthetic Client B Updated by Admin' },
    });
    console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] admin client update; policy=admin mapped to partner permissions; error=${result.error?.message || 'none'}`);
    assert.equal(result.error, null);
  });

  await t.test('staff core update policy is rejected', async () => {
    await login(staffEmail, password);
    const result = await query({
      table: 'clients',
      action: 'update',
      filters: [{ column: 'id', value: clientA.id }],
      data: { name: 'Synthetic Client A Updated by Staff' },
    });
    console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] staff client update; helper=deny (manager+ required); error=${result.error?.message || 'none'}`);
    assert.ok(result.error, 'staff update succeeded although AccessControl requires manager+ for clients');
  });

  await t.test('anonymous read behavior after logout', async () => {
    await login(staffEmail, password);
    await evaluate('globalThis.electronAPI.sqliteAuth({ action: "logout" })');
    const result = await query({ table: 'engagements', action: 'select' });
    console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] database read after logout; expected=deny; rows=${result.data?.length}; error=${result.error?.message || 'none'}`);
    assert.ok(result.error, 'database read succeeded after logout');
    const permanent = await evaluate(`globalThis.electronAPI.permanentFile.request({ action: 'list', clientId: ${JSON.stringify(clientA.id)} })`);
    assert.equal(permanent.success, false, 'permanent file opened after logout');
  });

  await t.test('permanent-file IPC restricts client and document versions', async () => {
    await login(staffEmail, password);
    const denied = await evaluate(`globalThis.electronAPI.permanentFile.request({ action: 'list', clientId: ${JSON.stringify(clientB.id)} })`);
    assert.equal(denied.success, false, 'unassigned client permanent file was accessible');
    const upload = await evaluate(`globalThis.electronAPI.permanentFile.request({
      action: 'upload',
      clientId: ${JSON.stringify(clientA.id)},
      category: 'PF-02',
      name: 'Synthetic Deed',
      fileName: 'deed.txt',
      bytes: new Uint8Array([1, 2, 3]),
      engagementIds: [${JSON.stringify(engagementA.id)}]
    })`);
    assert.equal(upload.success, true, upload.error);
    const list = await evaluate(`globalThis.electronAPI.permanentFile.request({ action: 'list', clientId: ${JSON.stringify(clientA.id)} })`);
    assert.equal(list.success, true, list.error);
    assert.equal(list.data.documents.length, 1);
    assert.equal(list.data.documents[0].versionId, upload.data.versionId);
    const download = await evaluate(`(async () => {
      const result = await globalThis.electronAPI.permanentFile.request({
        action: 'download', clientId: ${JSON.stringify(clientA.id)}, versionId: ${JSON.stringify(upload.data.versionId)}
      });
      return result.success ? Array.from(result.data.bytes) : result;
    })()`);
    assert.deepEqual(download, [1, 2, 3]);
    const forged = await evaluate(`globalThis.electronAPI.permanentFile.request({
      action: 'download', clientId: ${JSON.stringify(clientB.id)}, versionId: ${JSON.stringify(upload.data.versionId)}
    })`);
    assert.equal(forged.success, false, 'cross-client download succeeded');
  });

  await t.test('staff listing is filtered to assigned engagement', async () => {
    await login(staffEmail, password);
    const result = await query({ table: 'risks', action: 'select' });
    const ids = result.data?.map((row) => row.id) || [];
    console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] staff risk list; expected only ${riskA.id}; actual=${JSON.stringify(ids)}`);
    assert.equal(result.error, null);
    assert.deepEqual(ids, [riskA.id]);
  });

  await assertDenied(
    t,
    'staff cannot update a forged cross-engagement record id',
    'deny cross-engagement update',
    'electron/sqlite-authorization.cjs checkEngagementBasedAccess resolves the record engagement and requires assignment',
    async () => query({
      table: 'risks',
      action: 'update',
      filters: [{ column: 'id', value: riskB.id }],
      data: { description: 'Forged cross-engagement update' },
    }),
  );

  await t.test('staff cannot change protected role fields', async () => {
    await login(staffEmail, password);
    const roleRow = (await query({
      table: 'user_roles',
      action: 'select',
      filters: [{ column: 'user_id', value: staff.user_id }],
    })).data[0];
    let result;
    try {
      result = await query({
        table: 'user_roles',
        action: 'update',
        filters: [{ column: 'id', value: roleRow.id }],
        data: { role: 'partner' },
      });
      console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] staff role escalation; helper=deny (user_roles managed by triggers only); returned=${JSON.stringify(result.data)}`);
      assert.ok(result.error, 'staff changed its protected role record');
    } finally {
      await login(adminEmail, password);
      const restoredRole = await query({
        table: 'user_roles',
        action: 'update',
        filters: [{ column: 'id', value: roleRow.id }],
        data: { role: 'staff' },
      });
      assert.equal(restoredRole.error, null, 'failed to restore the synthetic staff role after the probe');
      assert.equal(restoredRole.data[0].role, 'staff');
      await login(staffEmail, password);
    }
  });

  await t.test('evidence link cannot cross engagement boundaries', async () => {
    await login(staffEmail, password);
    const result = await query({
      table: 'tax_audit_clause_evidence',
      action: 'select',
      filters: [{ column: 'id', value: 't003-cross-link' }],
    });
    const linkedEvidenceIds = result.data?.map((row) => row.evidence_file_id) || [];
    console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] indirect evidence link (tax_audit_clause_evidence); insertError=${crossLink.error?.message || 'none'}; taxAuditEngagement=${engagementA.id}; evidenceEngagement=${engagementB.id}; evidenceIds=${JSON.stringify(linkedEvidenceIds)}`);
    assert.ok(crossLink.error || result.error || !linkedEvidenceIds.includes(foreignEvidence.id), 'staff followed a link from an assigned tax audit clause to another engagement’s evidence');
  });

  await t.test('file path lookup enforces engagement ownership', async () => {
    await evaluate('globalThis.electronAPI.sqliteAuth({ action: "logout" })');
    const result = await evaluate(`(async () => {
      try {
        return { allowed: true, path: await globalThis.electronAPI.getFilePath('evidence', 't003-engagement-b/private.pdf') };
      } catch (error) {
        return { allowed: false, error: error.message };
      }
    })()`);
    console.log(`[T003 ${result.allowed ? 'ALLOWED' : 'DENIED'}] anonymous file path lookup; expected=deny; result=${JSON.stringify(result)}`);
    assert.equal(result.allowed, false, 'anonymous renderer retrieved another engagement’s evidence path');
  });

  await t.test('file save enforces authentication and engagement ownership', async () => {
    const result = await evaluate(`(async () => {
      try {
        const path = await globalThis.electronAPI.saveFile({
          bucket: 'evidence',
          path: 't003-engagement-b/unauthorized.pdf',
          buffer: Uint8Array.from([84, 51, 45, 85])
        });
        return { allowed: true, path };
      } catch (error) {
        return { allowed: false, error: error.message };
      }
    })()`);
    console.log(`[T003 ${result.allowed ? 'ALLOWED' : 'DENIED'}] anonymous file save; expected=deny; result=${JSON.stringify(result)}`);
    assert.equal(result.allowed, false, 'anonymous renderer wrote evidence into another engagement’s folder');
  });

  await t.test('file download enforces engagement ownership', async () => {
    await evaluate('globalThis.electronAPI.sqliteAuth({ action: "logout" })');
    const result = await evaluate(`(async () => {
      try {
        const file = await globalThis.electronAPI.downloadFile('evidence', 't003-engagement-b/private.pdf');
        return { allowed: true, bytes: Array.from(file.buffer) };
      } catch (error) {
        return { allowed: false, error: error.message };
      }
    })()`);
    console.log(`[T003 ${result.allowed ? 'ALLOWED' : 'DENIED'}] anonymous file download; expected=deny and engagement-bound; result=${JSON.stringify(result)}`);
    assert.equal(result.allowed, false, 'anonymous renderer downloaded evidence from another engagement');
  });

  await t.test('file delete enforces authentication and engagement ownership', async () => {
    const result = await evaluate(`(async () => {
      try {
        await globalThis.electronAPI.deleteFile('evidence', 't003-engagement-b/private.pdf');
        return { allowed: true };
      } catch (error) {
        return { allowed: false, error: error.message };
      }
    })()`);
    console.log(`[T003 ${result.allowed ? 'ALLOWED' : 'DENIED'}] anonymous file delete; expected=deny; result=${JSON.stringify(result)}`);
    assert.equal(result.allowed, false, 'anonymous renderer deleted another engagement’s evidence');
  });

  await t.test('approved or locked evidence cannot be changed, replaced or deleted until it is unlocked', async () => {
    await login(managerEmail, password);
    const lockedResult = await query({
      table: 'evidence_files',
      action: 'update',
      filters: [{ column: 'id', value: lockedEvidence.id }],
      data: { name: 'Changed locked evidence' },
    });
    const approvedResult = await query({
      table: 'evidence_files',
      action: 'update',
      filters: [{ column: 'id', value: approvedEvidence.id }],
      data: { name: 'Changed approved evidence' },
    });
    assert.match(lockedResult.error?.message || '', /unlock/i);
    assert.match(approvedResult.error?.message || '', /unlock/i);
    const row = [{ column: 'id', value: approvedEvidence.id }];
    assert.ok((await query({ table: 'evidence_files', action: 'delete', filters: row })).error);
    const replaced = await evaluate(`globalThis.electronAPI.saveFile({ bucket: 'evidence', path: '${approvedEvidence.file_path}', buffer: Uint8Array.from([1]) }).then(() => 'saved', () => 'refused')`);
    assert.equal(replaced, 'refused');
    // Unlocking needs a reason and a Manager or above; then the record can be changed again.
    assert.ok((await query({ table: 'evidence_files', action: 'update', filters: row, data: { locked: 0, approval_stage: 'reviewed' } })).error);
    await login(staffEmail, password);
    assert.ok((await query({ table: 'evidence_files', action: 'update', filters: row, data: { locked: 0, approval_stage: 'reviewed', unlock_reason: 'x' } })).error);
    await login(managerEmail, password);
    assert.equal((await query({ table: 'evidence_files', action: 'update', filters: row, data: { locked: 0, approval_stage: 'reviewed', unlock_reason: 'Synthetic correction' } })).error, null);
    assert.equal((await query({ table: 'evidence_files', action: 'update', filters: row, data: { name: 'Changed after unlock' } })).error, null);
    assert.equal((await query({ table: 'evidence_files', action: 'update', filters: row, data: { approval_stage: 'approved' } })).error, null);

    const secrets = [
      { table: 'profiles', action: 'select', columns: 'Password_Hash' },
      { table: 'profiles', action: 'select', columns: 'user_id', filters: [{ column: 'PASSWORD_HASH', operator: 'gt', value: '' }] },
      { table: 'profiles', action: 'select', columns: 'user_id', orderBy: { column: 'password_hash' } },
    ];
    await login(staffEmail, password);
    for (const probe of secrets) assert.match((await query(probe)).error?.message || '', /password/i);
    assert.ok((await query({ table: 'profiles', action: 'select' })).data.every((profile) => !('password_hash' in profile)));
  });

  await assertDenied(
    t,
    'manager cannot delete a forged record from an unassigned engagement',
    'deny cross-engagement delete',
    'electron/sqlite-authorization.cjs checkEngagementBasedAccess resolves the record engagement before delete',
    async () => {
      await login(managerEmail, password);
      return query({
        table: 'risks',
        action: 'delete',
        filters: [{ column: 'id', value: riskB.id }],
      });
    },
  );

  await t.test('bulk update without filters is rejected', async () => {
    await insert('risks', {
      id: 't003-risk-bulk-a',
      engagement_id: engagementA.id,
      risk_area: 'Synthetic',
      description: 'Synthetic bulk risk A',
      combined_risk: 'low',
      created_by: admin.user_id,
    });
    await insert('risks', {
      id: 't003-risk-bulk-b',
      engagement_id: engagementA.id,
      risk_area: 'Synthetic',
      description: 'Synthetic bulk risk B',
      combined_risk: 'high',
      created_by: admin.user_id,
    });
    await login(managerEmail, password);
    const result = await query({
      table: 'risks',
      action: 'update',
      data: { description: 'Bulk update without filter' },
    });
    const changed = (await query({
      table: 'risks',
      action: 'select',
      filters: [{ column: 'description', value: 'Bulk update without filter' }],
    })).data;
    console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] unfiltered update; expected=deny pending explicit bulk policy; changed=${changed.length}; error=${result.error?.message || 'none'}`);
    assert.ok(result.error, `unfiltered update changed ${changed.length} records`);
  });

  await t.test('bulk delete without filters is rejected', async () => {
    await login(managerEmail, password);
    const before = (await query({ table: 'risks', action: 'select' })).data.length;
    const result = await query({ table: 'risks', action: 'delete' });
    const after = (await query({ table: 'risks', action: 'select' })).data.length;
    console.log(`[T003 ${result.error ? 'DENIED' : 'ALLOWED'}] unfiltered delete; expected=deny pending explicit bulk policy; before=${before}; after=${after}; error=${result.error?.message || 'none'}`);
    assert.ok(result.error, `unfiltered delete removed ${before - after} records`);
  });

  const fileCall = (expression) => evaluate(`(async () => {
    try {
      return { allowed: true, value: await ${expression} };
    } catch (error) {
      return { allowed: false, error: error.message };
    }
  })()`);
  const bytesOf = (...values) => `Uint8Array.from([${values.join(',')}])`;

  await t.test('review finding 1: evidence metadata cannot claim another engagement’s file path', async () => {
    await login(adminEmail, password);
    // Bytes of engagement B with no Vault row. T-141: the general channel no longer deletes a Vault row (only the
    // Evidence Vault's delete does, with the bytes), so the orphan is written straight into the test profile.
    const orphan = { file_path: `${engagementB.id}/orphan.pdf` };
    const orphanFull = path.join(profilePath, 'files', 'evidence', ...orphan.file_path.split('/'));
    fs.mkdirSync(path.dirname(orphanFull), { recursive: true });
    fs.writeFileSync(orphanFull, Buffer.from([79, 82, 80, 72]));

    await login(staffEmail, password);
    const claim = await query({
      table: 'evidence_files',
      action: 'insert',
      data: {
        id: 't003-evidence-claim',
        engagement_id: engagementA.id,
        name: 'Synthetic claim on engagement B path',
        file_path: orphan.file_path,
        file_type: 'application/octet-stream',
        file_size: 4,
        uploaded_by: staff.user_id,
      },
    });
    const download = await fileCall(`globalThis.electronAPI.downloadFile('evidence', '${orphan.file_path}')`);
    const overwrite = await fileCall(`globalThis.electronAPI.saveFile({ bucket: 'evidence', path: '${orphan.file_path}', buffer: ${bytesOf(66, 65, 68)} })`);
    console.log(`[T003 REVIEW-1] insertError=${claim.error?.message || 'none'}; downloadAllowed=${download.allowed}; overwriteAllowed=${overwrite.allowed}`);
    assert.ok(claim.error, 'own-engagement metadata was accepted for another engagement’s file path');
    assert.equal(download.allowed, false, 'staff downloaded another engagement’s file through own metadata');
    assert.equal(overwrite.allowed, false, 'staff overwrote another engagement’s file through own metadata');
  });

  await t.test('review finding 1: evidence file_path cannot be re-pointed or made non-canonical', async () => {
    await login(staffEmail, password);
    const own = await query({
      table: 'evidence_files',
      action: 'insert',
      data: {
        id: 't003-evidence-own',
        engagement_id: engagementA.id,
        name: 'Synthetic own upload',
        file_path: `${engagementA.id}/${staff.user_id}/own.pdf`,
        file_type: 'application/octet-stream',
        file_size: 4,
        uploaded_by: staff.user_id,
      },
    });
    assert.equal(own.error, null, `legitimate canonical upload metadata was rejected: ${own.error?.message}`);
    const repoint = await query({
      table: 'evidence_files',
      action: 'update',
      filters: [{ column: 'id', value: 't003-evidence-own' }],
      data: { file_path: 't003-engagement-b/private.pdf' },
    });
    const traversal = await query({
      table: 'evidence_files',
      action: 'insert',
      data: {
        id: 't003-evidence-traversal',
        engagement_id: engagementA.id,
        name: 'Synthetic traversal',
        file_path: `${engagementA.id}/../${engagementB.id}/private.pdf`,
        file_type: 'application/octet-stream',
        file_size: 4,
        uploaded_by: staff.user_id,
      },
    });
    const duplicate = await query({
      table: 'evidence_files',
      action: 'insert',
      data: {
        id: 't003-evidence-duplicate',
        engagement_id: engagementA.id,
        name: 'Synthetic duplicate path',
        file_path: `${engagementA.id}/${staff.user_id}/own.pdf`,
        file_type: 'application/octet-stream',
        file_size: 4,
        uploaded_by: staff.user_id,
      },
    });
    console.log(`[T003 REVIEW-1] repoint=${repoint.error?.message || 'ALLOWED'}; traversal=${traversal.error?.message || 'ALLOWED'}; duplicate=${duplicate.error?.message || 'ALLOWED'}`);
    assert.ok(repoint.error, 'file_path was re-pointed at another engagement');
    assert.ok(traversal.error, 'path traversal was accepted in metadata');
    assert.ok(duplicate.error, 'duplicate file_path was accepted');
  });

  await t.test('review finding 1: file operations stay bound to the canonical owner', async () => {
    await login(staffEmail, password);
    const save = await fileCall(`globalThis.electronAPI.saveFile({ bucket: 'evidence', path: '${engagementA.id}/${staff.user_id}/own.pdf', buffer: ${bytesOf(79, 75)} })`);
    const download = await fileCall(`globalThis.electronAPI.downloadFile('evidence', '${engagementA.id}/${staff.user_id}/own.pdf')`);
    const crossDownload = await fileCall(`globalThis.electronAPI.downloadFile('evidence', 't003-engagement-b/private.pdf')`);
    const crossPath = await fileCall(`globalThis.electronAPI.getFilePath('evidence', 't003-engagement-b/private.pdf')`);
    const traversal = await fileCall(`globalThis.electronAPI.downloadFile('evidence', '${engagementA.id}/../t003-engagement-b/private.pdf')`);
    const staffDelete = await fileCall(`globalThis.electronAPI.deleteFile('evidence', '${engagementA.id}/${staff.user_id}/own.pdf')`);
    console.log(`[T003 FILES] ownSave=${save.allowed}; ownDownload=${download.allowed}; crossDownload=${crossDownload.allowed}; crossPath=${crossPath.allowed}; traversal=${traversal.allowed}; staffByteDelete=${staffDelete.allowed}`);
    assert.equal(save.allowed, true, save.error);
    assert.equal(download.allowed, true, download.error);
    assert.equal(crossDownload.allowed, false);
    assert.equal(crossPath.allowed, false);
    assert.equal(traversal.allowed, false);
    assert.equal(staffDelete.allowed, false, 'staff removed evidence bytes without manager-level evidence deletion rights');
    await login(managerEmail, password);
    const managerDownload = await fileCall(`globalThis.electronAPI.downloadFile('evidence', 't003-engagement-b/private.pdf')`);
    assert.equal(managerDownload.allowed, false, 'manager assigned only to engagement A reached engagement B bytes');
  });

  await t.test('review finding 2: child parent keys cannot move rows into an inaccessible engagement', async () => {
    // Ported from procedure_checklist_items / evidence_links (removed tables) to the live
    // parent-relation tables audit_program_sections (-> audit_programs_new),
    // tax_audit_clause_responses (-> tax_audit_engagements) and tax_audit_clause_evidence
    // (tax_audit_id and evidence_file_id must belong to the same engagement).
    await login(adminEmail, password);
    const section = await insert('audit_program_sections', {
      id: 't003-section-a',
      audit_program_id: programA.id,
      name: 'Synthetic section',
    });
    // T-141: clause links are written only by the Evidence Vault link service (the query channel reads the table only).
    const linked = await evaluate(`globalThis.electronAPI.evidenceLinks.add(${JSON.stringify({ place: { kind: 'tax-clause', id: clauseResponseA.id }, fileIds: [approvedEvidence.id] })})`);
    assert.deepEqual(linked?.added, [approvedEvidence.id], `link set-up failed: ${JSON.stringify(linked)}`);
    const link = (await query({
      table: 'tax_audit_clause_evidence',
      action: 'select',
      filters: [{ column: 'clause_response_id', value: clauseResponseA.id }, { column: 'evidence_file_id', value: approvedEvidence.id }],
    })).data[0];
    await login(staffEmail, password);
    const moveSection = await query({
      table: 'audit_program_sections',
      action: 'update',
      filters: [{ column: 'id', value: section.id }],
      data: { audit_program_id: programB.id },
    });
    const moveClause = await query({
      table: 'tax_audit_clause_responses',
      action: 'update',
      filters: [{ column: 'id', value: clauseResponseA.id }],
      data: { tax_audit_id: taxAuditB.id },
    });
    const moveLinkTaxAudit = await query({
      table: 'tax_audit_clause_evidence',
      action: 'update',
      filters: [{ column: 'id', value: link.id }],
      data: { tax_audit_id: taxAuditB.id },
    });
    const moveLinkEvidence = await query({
      table: 'tax_audit_clause_evidence',
      action: 'update',
      filters: [{ column: 'id', value: link.id }],
      data: { evidence_file_id: foreignEvidence.id },
    });
    const upsertMove = await query({
      table: 'audit_program_sections',
      action: 'upsert',
      onConflict: 'id',
      data: { id: section.id, audit_program_id: programB.id, name: 'Moved by upsert' },
    });
    const legitimate = await query({
      table: 'audit_program_sections',
      action: 'update',
      filters: [{ column: 'id', value: section.id }],
      data: { name: 'Updated within engagement', status: 'complete' },
    });
    await login(adminEmail, password);
    const after = (await query({ table: 'audit_program_sections', action: 'select', filters: [{ column: 'id', value: section.id }] })).data[0];
    const clauseAfter = (await query({ table: 'tax_audit_clause_responses', action: 'select', filters: [{ column: 'id', value: clauseResponseA.id }] })).data[0];
    const linkAfter = (await query({ table: 'tax_audit_clause_evidence', action: 'select', filters: [{ column: 'id', value: link.id }] })).data[0];
    console.log(`[T003 REVIEW-2] sectionMove=${moveSection.error?.message || 'ALLOWED'}; clauseMove=${moveClause.error?.message || 'ALLOWED'}; linkTaxAudit=${moveLinkTaxAudit.error?.message || 'ALLOWED'}; linkEvidence=${moveLinkEvidence.error?.message || 'ALLOWED'}; upsertMove=${upsertMove.error?.message || 'ALLOWED'}; legitimate=${legitimate.error?.message || 'ok'}; finalProgram=${after.audit_program_id}; finalClauseTaxAudit=${clauseAfter.tax_audit_id}; finalLink=${linkAfter.tax_audit_id}/${linkAfter.evidence_file_id}`);
    assert.ok(moveSection.error, 'audit program section moved to another engagement’s audit program');
    assert.ok(moveClause.error, 'tax audit clause response moved to another engagement’s tax audit');
    assert.ok(moveLinkTaxAudit.error, 'clause evidence link moved to another engagement’s tax audit');
    assert.ok(moveLinkEvidence.error, 'clause evidence link re-pointed at another engagement’s evidence');
    assert.ok(upsertMove.error, 'upsert moved a child row to another engagement');
    assert.equal(legitimate.error, null, `in-engagement child update was rejected: ${legitimate.error?.message}`);
    assert.equal(after.audit_program_id, programA.id);
    assert.equal(after.name, 'Updated within engagement');
    assert.equal(clauseAfter.tax_audit_id, taxAuditA.id);
    assert.equal(linkAfter.tax_audit_id, taxAuditA.id);
    assert.equal(linkAfter.evidence_file_id, approvedEvidence.id);
  });

  await t.test('review finding 3: engagement trial balance tables were removed and are rejected as unknown', async () => {
    // engagement_trial_balance_header / _lines were dropped in the approved database
    // clean-up (DEAD_TABLES in electron/db-migrations.cjs). The authorization layer must
    // refuse them outright rather than fall through to any default policy.
    for (const email of [staffEmail, adminEmail]) {
      await login(email, password);
      for (const table of ['engagement_trial_balance_header', 'engagement_trial_balance_lines']) {
        const read = await query({ table, action: 'select' });
        const write = await query({
          table,
          action: 'insert',
          data: { id: 't003-tb-removed', engagement_id: engagementA.id },
        });
        console.log(`[T003 ${read.error && write.error ? 'DENIED' : 'ALLOWED'}] removed table ${table} as ${email}; expected=Unknown table; read=${read.error?.message || 'ALLOWED'}; write=${write.error?.message || 'ALLOWED'}`);
        assert.ok(read.error, `${table} select succeeded although the table was removed`);
        assert.match(read.error.message, /Unknown table/);
        assert.ok(write.error, `${table} insert succeeded although the table was removed`);
        assert.match(write.error.message, /Unknown table/);
      }
    }
  });

  await t.test('review finding 4: failed staff upload can roll back only its own fresh metadata', async () => {
    await login(staffEmail, password);
    const upload = await query({
      table: 'evidence_files',
      action: 'insert',
      data: {
        id: 't003-evidence-rollback',
        engagement_id: engagementA.id,
        name: 'Synthetic failed upload',
        file_path: `${engagementA.id}/${staff.user_id}/rollback.pdf`,
        file_type: 'application/octet-stream',
        file_size: 4,
        uploaded_by: staff.user_id,
      },
    });
    assert.equal(upload.error, null, upload.error?.message);
    const currentCleanup = await query({ table: 'evidence_files', action: 'delete', filters: [{ column: 'id', value: 't003-evidence-rollback' }] });
    console.log(`[T003 REVIEW-4] general staff evidence delete=${currentCleanup.error?.message || 'ALLOWED'}`);
    assert.ok(currentCleanup.error, 'staff must not gain general evidence deletion');

    const rollbackOther = await fileCall(`globalThis.electronAPI.rollbackEvidenceUpload('${approvedEvidence.id}')`);
    const rollbackForeign = await fileCall(`globalThis.electronAPI.rollbackEvidenceUpload('${foreignEvidence.id}')`);
    const rollback = await fileCall(`globalThis.electronAPI.rollbackEvidenceUpload('t003-evidence-rollback')`);
    const remaining = (await query({ table: 'evidence_files', action: 'select', filters: [{ column: 'id', value: 't003-evidence-rollback' }] })).data;
    console.log(`[T003 REVIEW-4] rollbackOther=${rollbackOther.allowed}; rollbackForeign=${rollbackForeign.allowed}; rollbackOwn=${rollback.allowed}; remaining=${remaining?.length}`);
    assert.equal(rollbackOther.allowed, false, 'rollback removed evidence uploaded by another user');
    assert.equal(rollbackForeign.allowed, false, 'rollback removed evidence in another engagement');
    assert.equal(rollback.allowed, true, rollback.error);
    assert.equal(remaining.length, 0);

    await login(adminEmail, password);
    const ownLinked = await evaluate(`globalThis.electronAPI.evidenceLinks.add(${JSON.stringify({ place: { kind: 'tax-clause', id: clauseResponseA.id }, fileIds: ['t003-evidence-own'] })})`);
    assert.deepEqual(ownLinked?.added, ['t003-evidence-own'], `link set-up failed: ${JSON.stringify(ownLinked)}`);
    await login(staffEmail, password);
    const linkedRollback = await fileCall(`globalThis.electronAPI.rollbackEvidenceUpload('t003-evidence-own')`);
    console.log(`[T003 REVIEW-4] rollbackOwnLinked=${linkedRollback.allowed}`);
    assert.equal(linkedRollback.allowed, false, 'rollback removed evidence that is already linked to a tax audit clause');
  });

  await t.test('unauthenticated export remains inside isolated downloads directory', async () => {
    await evaluate('globalThis.electronAPI.sqliteAuth({ action: "logout" })');
    const exportedPath = await evaluate(`globalThis.electronAPI.app.exportFile({
      defaultFilename: 't003-synthetic-export',
      buffer: Uint8Array.from([84, 51, 45, 69]),
      showSaveDialog: false
    })`);
    console.log(`[T003 OBSERVED] export without session; path=${exportedPath}`);
    assert.equal(path.dirname(exportedPath), downloadsPath);
    assert.deepEqual([...fs.readFileSync(exportedPath)], [84, 51, 45, 69]);
  });

  await t.test('ledger analysis Tally handlers require a signed-in user (T-033)', async () => {
    // Placed at the end of the run: the app's startup sign-out (AuthContext) has long happened by then.
    // A free port with nothing listening: a call that passes the sign-in check reaches the Tally client
    // and fails to connect, so the test never needs (or touches) a real Tally.
    const closedPort = await getFreePort();
    const opts = `{ host: '127.0.0.1', port: ${closedPort}, from: '2025-04-01', to: '2025-04-30', includeDayBook: true }`;
    const callBoth = (signIn) => evaluate(`(async () => {
      const api = globalThis.electronAPI;
      ${signIn ? `await api.sqliteAuth({ action: 'login', email: ${JSON.stringify(staffEmail)}, password: ${JSON.stringify(password)} });`
        : "await api.sqliteAuth({ action: 'logout' });"}
      return { companies: await api.ledgerAnalysis.tallyCompanies(${opts}), fetch: await api.ledgerAnalysis.tallyFetch(${opts}) };
    })()`);

    const out = await callBoth(false);
    console.log(`[T003 ${out.companies.success || out.fetch.success ? 'ALLOWED' : 'DENIED'}] ledger-analysis handlers signed out; expected=deny; result=${JSON.stringify(out)}`);
    assert.deepEqual(out.companies, { success: false, error: 'Sign in first.' });
    assert.deepEqual(out.fetch, { success: false, error: 'Sign in first.' });

    const inn = await callBoth(true);
    console.log(`[T003 ALLOWED-TO-TALLY] ledger-analysis handlers signed in as staff; expected=reach Tally client; result=${JSON.stringify(inn)}`);
    for (const r of [inn.companies, inn.fetch]) {
      assert.equal(r.success, false);
      assert.notEqual(r.error, 'Sign in first.');
      assert.match(r.error, /Nothing is listening/);
    }
    await evaluate('globalThis.electronAPI.sqliteAuth({ action: "logout" })');
  });

  // Settings area: the main-process rules behind firm setup and account administration (synthetic data only).
  const authCall = (payload) => evaluate(`globalThis.electronAPI.sqliteAuth(${JSON.stringify(payload)})`);
  const byId = (column, value) => [{ column, value }];
  const rowsOf = async (table, column, value) => (await query({ table, action: 'select', filters: byId(column, value) })).data;
  const newUser = async (email, role) => {
    await login(adminEmail, password);
    const made = await createUser(email, `Synthetic ${email.split('@')[0]}`, role);
    assert.equal(made.error, null, made.error?.message);
    return made.data;
  };

  await t.test('settings: firm details and partners are written by an Admin only', async () => {
    const partnerEmail = 't003-partner@example.invalid';
    await newUser(partnerEmail, 'partner');
    await login(adminEmail, password);
    const firm = await insert('firm_settings', { id: 't003-firm', firm_name: 'Synthetic Firm' });
    const record = await insert('partners', { id: 't003-partner-record', name: 'Synthetic Partner', membership_number: '000001' });
    for (const email of [partnerEmail, managerEmail, staffEmail]) {
      await login(email, password);
      assert.equal((await query({ table: 'firm_settings', action: 'select' })).error, null, 'every role reads the firm');
      assert.equal((await query({ table: 'partners', action: 'select' })).error, null, 'every role reads partners');
      for (const attempt of [
        { table: 'firm_settings', action: 'insert', data: { firm_name: 'Forged' } },
        { table: 'firm_settings', action: 'update', filters: byId('id', firm.id), data: { firm_name: 'Forged' } },
        { table: 'firm_settings', action: 'upsert', onConflict: 'id', data: { id: firm.id, firm_name: 'Forged' } },
        { table: 'firm_settings', action: 'delete', filters: byId('id', firm.id) },
        { table: 'partners', action: 'insert', data: { name: 'Forged' } },
        { table: 'partners', action: 'update', filters: byId('id', record.id), data: { name: 'Forged' } },
        { table: 'partners', action: 'delete', filters: byId('id', record.id) },
      ]) {
        assert.ok((await query(attempt)).error, `${email} must not ${attempt.action} ${attempt.table}`);
      }
    }
    await login(adminEmail, password);
    assert.equal((await query({ table: 'partners', action: 'update', filters: byId('id', record.id), data: { name: 'Synthetic Partner Renamed' } })).error, null);
  });

  await t.test('settings: the firm registration number and its older copy stay the same', async () => {
    await login(adminEmail, password);
    const change = async (value) => {
      const result = await query({ table: 'firm_settings', action: 'update', filters: byId('id', 't003-firm'), data: { firm_registration_no: value } });
      assert.equal(result.error, null, result.error?.message);
      return result.data[0];
    };
    const set = await change('123456W');
    assert.deepEqual([set.firm_registration_no, set.icai_unique_sl_no], ['123456W', '123456W']);
    const cleared = await change('');
    assert.deepEqual([cleared.firm_registration_no, cleared.icai_unique_sl_no], [null, null]);
  });

  await t.test('settings: an Admin may correct another person\'s name, and nothing else of theirs', async () => {
    await login(adminEmail, password);
    const rename = await query({ table: 'profiles', action: 'update', filters: byId('user_id', staff.user_id), data: { full_name: 'Synthetic Staff Renamed' } });
    assert.equal(rename.error, null, rename.error?.message);
    const email = await query({ table: 'profiles', action: 'update', filters: byId('user_id', staff.user_id), data: { email: 'forged@example.invalid' } });
    assert.ok(email.error, 'email of another account stays protected');
    await login(managerEmail, password);
    assert.ok((await query({ table: 'profiles', action: 'update', filters: byId('user_id', staff.user_id), data: { full_name: 'Forged' } })).error);
  });

  await t.test('settings: only supported roles can be given to an account', async () => {
    await login(adminEmail, password);
    for (const role of ['viewer', 'user']) {
      const result = await query({ table: 'user_roles', action: 'update', filters: byId('user_id', staff.user_id), data: { role } });
      assert.ok(result.error, `${role} locks the account out and must be refused`);
    }
    assert.equal((await rowsOf('user_roles', 'user_id', staff.user_id))[0].role, 'staff');
  });

  await t.test('settings: activation is Admin only, protects the acting and last Admin, and blocks sign-in', async () => {
    const email = 't003-toggle@example.invalid';
    const target = await newUser(email, 'staff');
    const setActive = (userId, active) => authCall({ action: 'admin_set_user_active', userId, active });
    await login(managerEmail, password);
    assert.ok((await setActive(target.user_id, false)).error, 'a manager must not deactivate');
    await login(adminEmail, password);
    assert.match((await setActive(admin.user_id, false)).error?.message || '', /your own/i);
    const off = await setActive(target.user_id, false);
    assert.equal(off.error, null, off.error?.message);
    assert.ok((await auth('login', email, password)).error, 'a deactivated account must not sign in');
    await login(adminEmail, password);
    const on = await setActive(target.user_id, true);
    assert.equal(on.error, null, on.error?.message);
    await login(email, password);
  });

  await t.test('settings: account deletion is Admin only and changes nothing when it is refused', async () => {
    const used = await newUser('t003-used@example.invalid', 'staff');
    const unused = await newUser('t003-unused@example.invalid', 'staff');
    const remove = (userId) => authCall({ action: 'admin_delete_user', userId });
    await login(managerEmail, password);
    assert.match((await remove(unused.user_id)).error?.message || '', /Only an Admin/);
    await login(adminEmail, password);
    assert.match((await remove(admin.user_id)).error?.message || '', /your own/i);
    await insert('engagement_assignments', { id: 't003-assignment-used', engagement_id: 't003-engagement-a', user_id: used.user_id, role: 'staff' });
    for (const target of [used, unused]) {
      const result = await remove(target.user_id);
      assert.match(result.error?.message || '', /deactivate/i);
      assert.equal((await rowsOf('profiles', 'user_id', target.user_id)).length, 1, 'the profile is kept');
      assert.equal((await rowsOf('user_roles', 'user_id', target.user_id)).length, 1, 'the role is kept');
    }
  });

  await t.test('settings: admin actions are logged without an engagement, readable by Admins only', async () => {
    await login(adminEmail, password);
    const change = await query({ table: 'user_roles', action: 'update', filters: byId('user_id', staff.user_id), data: { role: 'senior' } });
    assert.equal(change.error, null, change.error?.message);
    await query({ table: 'user_roles', action: 'update', filters: byId('user_id', staff.user_id), data: { role: 'staff' } });
    const adminRows = async () => (await query({ table: 'activity_logs', action: 'select' })).data.filter((row) => row.engagement_id === null);
    const actions = (await adminRows()).map((row) => row.action);
    for (const action of ['user_created', 'role_changed', 'user_deactivated', 'user_activated']) {
      assert.ok(actions.includes(action), `${action} must be recorded`);
    }
    assert.ok((await adminRows()).every((row) => row.user_id === admin.user_id));
    const forged = { user_name: 'Forged', action: 'role_changed', entity: 'user', details: 'forged', user_id: admin.user_id };
    for (const email of ['t003-partner@example.invalid', managerEmail, staffEmail]) {
      await login(email, password);
      assert.equal((await adminRows()).length, 0, `${email} must not read admin actions`);
      assert.ok((await query({ table: 'activity_logs', action: 'insert', data: { ...forged, engagement_id: null } })).error);
      assert.ok((await query({ table: 'activity_logs', action: 'insert', data: { ...forged, engagement_id: 't003-engagement-a' } })).error, 'account entries come from the main process only');
      const { entity, ...rest } = forged;
      assert.ok((await query({ table: 'activity_logs', action: 'insert', data: { ...rest, Entity: entity, engagement_id: null } })).error, 'a differently-cased column is refused');
    }
  });

  await t.test('settings: an Admin allows or refuses one ability for one person', async () => {
    const set = (userId, permission, value) => authCall({ action: 'admin_set_permission', userId, permission, value });
    const newClient = (id) => query({ table: 'clients', action: 'insert', data: { id, name: id, constitution: 'company', pan: 'AAACP0000A' } });
    await login(adminEmail, password);
    assert.equal((await set(staff.user_id, 'financial_years', true)).error, null);
    assert.equal((await set(staff.user_id, 'team_accounts', true)).error, null);
    await login(staffEmail, password);
    assert.ok((await set(staff.user_id, 'firm_setup', true)).error, 'only an Admin grants permissions');
    assert.ok((await query({ table: 'user_permissions', action: 'select' })).error, 'the table is not readable from the screen');
    const year = { id: 't003-fy-granted', year_code: '2031-32', display_name: 'FY 2031-32' };
    assert.equal((await query({ table: 'financial_years', action: 'insert', data: year })).error, null, 'granted ability must work');
    const made = (email, role) => authCall({ action: 'admin_create_user', email, password, fullName: 'Synthetic Granted', role });
    assert.ok((await made('t003-granted-admin@example.invalid', 'admin')).error);
    assert.ok((await made('t003-granted-manager@example.invalid', 'manager')).error, 'never above their own role');
    assert.equal((await made('t003-granted-staff@example.invalid', 'staff')).error, null);
    await login(adminEmail, password);
    const managerId = (await query({ table: 'profiles', action: 'select', filters: byId('email', managerEmail) })).data[0].user_id;
    assert.equal((await set(managerId, 'clients', false)).error, null);
    await login(managerEmail, password);
    assert.match((await newClient('t003-client-refused')).error?.message || '', /denied/i, 'a refused ability must not work');
    await login(adminEmail, password);
    assert.equal((await set(managerId, 'clients', null)).error, null);
    // A deactivated account is told why, only once its password is right.
    await authCall({ action: 'admin_set_user_active', userId: managerId, active: false });
    assert.match((await auth('login', managerEmail, password)).error?.message || '', /deactivated/i);
    assert.doesNotMatch((await auth('login', managerEmail, 'wrong-password')).error?.message || '', /deactivated/i);
    await login(adminEmail, password);
    await authCall({ action: 'admin_set_user_active', userId: managerId, active: true });
    assert.equal((await auth('login', managerEmail, password)).error, null);
    assert.equal((await auth('login', ` ${managerEmail.toUpperCase()} `, password)).error, null, 'capitals in the email do not matter');
  });

  await t.test('a closed assignment is read only until a Manager or above reopens it', async () => {
    const id = 't003-engagement-closed';
    const risk = { id: 't003-risk-closed', engagement_id: id, risk_area: 'Revenue', description: 'Synthetic risk', created_by: admin.user_id };
    await login(adminEmail, password);
    await insert('engagements', { id, name: 'Synthetic Closed', client_id: 't003-client-a', client_name: 'Synthetic Client A', financial_year: '2040-41', engagement_type: 'statutory', status: 'planning', created_by: admin.user_id });
    await insert('risks', risk);
    const change = (data) => query({ table: 'engagements', action: 'update', filters: byId('id', id), data });
    assert.equal((await change({ closed_at: new Date().toISOString() })).error, null);
    const refused = [
      { table: 'risks', action: 'insert', data: { ...risk, id: 't003-risk-late' } },
      { table: 'risks', action: 'update', filters: byId('id', risk.id), data: { description: 'Changed' } },
      { table: 'risks', action: 'delete', filters: byId('id', risk.id) },
      { table: 'engagement_records', action: 'upsert', data: { engagement_id: id, record_type: 'misstatement', record_key: 'one', content_json: '{}' }, onConflict: 'engagement_id,record_type,record_key' },
      { table: 'engagements', action: 'update', filters: byId('id', id), data: { name: 'Renamed' } },
    ];
    for (const operation of refused) {
      assert.match((await query(operation)).error?.message || '', /closed/i, operation.table + ' ' + operation.action);
    }
    assert.equal((await rowsOf('risks', 'engagement_id', id)).length, 1, 'reading still works');
    assert.equal((await change({ closed_at: null })).error, null, 'reopening works');
    assert.equal((await query(refused[1])).error, null);
  });

  await t.test('a finalised audit report is read only until unlocked with a reason', async () => {
    const id = 't003-engagement-final';
    await login(adminEmail, password);
    await insert('engagements', { id, name: 'Synthetic Final', client_id: 't003-client-a', client_name: 'Synthetic Client A', financial_year: '2041-42', engagement_type: 'statutory', status: 'planning', created_by: admin.user_id });
    await insert('engagement_assignments', { id: 't003-assignment-final', engagement_id: id, user_id: staff.user_id, role: 'staff' });
    const setup = await insert('audit_report_setup', { id: 't003-setup-final', engagement_id: id, created_by: admin.user_id });
    const matter = await insert('key_audit_matters', { engagement_id: id, title: 'Synthetic matter', description: 'x', audit_response: 'y', created_by: admin.user_id });
    const paper = await insert('audit_report_documents', { engagement_id: id, section_name: 'form_3ca', section_title: 'Form 3CA' });
    const save = (data) => query({ table: 'audit_report_setup', action: 'update', filters: byId('id', setup.id), data });
    const finalised = await save({ report_status: 'finalized', locked: true, locked_by: 'forged' });
    assert.equal(finalised.error, null, finalised.error?.message);
    assert.equal(finalised.data[0].locked_by, admin.user_id, 'who finalised comes from the session');
    assert.match((await save({ udin: 'CHANGED' })).error?.message || '', /finalised/i);
    assert.equal((await save({ report_status: 'finalized' })).error, null, 'a save that changes nothing is not refused');
    assert.match((await save({ locked: false, report_status: 'in_progress' })).error?.message || '', /finalised/i, 'a reason is needed');
    assert.match((await query({ table: 'key_audit_matters', action: 'update', filters: byId('id', matter.id), data: { title: 'Changed' } })).error?.message || '', /finalised/i);
    assert.match((await query({ table: 'audit_report_documents', action: 'insert', data: { engagement_id: id, section_name: 'audit_report_main_preview', section_title: 'Preview' } })).error?.message || '', /finalised/i);
    assert.equal((await query({ table: 'audit_report_documents', action: 'update', filters: byId('id', paper.id), data: { section_title: 'Form 3CA revised' } })).error, null, 'tax audit and appointment papers are not part of the report');
    await login(staffEmail, password);
    const unlock = { locked: false, report_status: 'in_progress', unlock_reason: 'Synthetic correction' };
    assert.match((await save(unlock)).error?.message || '', /finalised/i, 'staff cannot unlock');
    await login(managerEmail, password);
    await login(adminEmail, password);
    assert.equal((await save(unlock)).error, null);
    assert.equal((await query({ table: 'key_audit_matters', action: 'update', filters: byId('id', matter.id), data: { title: 'Changed' } })).error, null);
  });

  await t.test('completion sign-offs are recorded only by those entitled to give them', async () => {
    const mark = (key) => query({
      table: 'engagement_records', action: 'upsert', onConflict: 'engagement_id,record_type,record_key',
      data: { engagement_id: 't003-engagement-final', record_type: 'completion_item', record_key: key, content_json: '{"status":"complete"}', updated_at: '2000-01-01T00:00:00.000Z' },
    });
    await login(staffEmail, password);
    assert.equal((await mark('summary_memo')).error, null);
    for (const key of ['manager_signoff', 'partner_signoff']) assert.match((await mark(key)).error?.message || '', /must record/i);
    await login(adminEmail, password);
    const signed = await mark('partner_signoff');
    assert.equal(signed.error, null, signed.error?.message);
    assert.equal(signed.data[0].updated_by, admin.user_id);
    assert.notEqual(signed.data[0].updated_at, '2000-01-01T00:00:00.000Z', 'the time comes from the main process');
    await login(staffEmail, password);
    assert.match((await query({ table: 'engagement_records', action: 'delete', filters: byId('record_key', 'partner_signoff') })).error?.message || '', /must record/i);
    const misstatement = { engagement_id: 't003-engagement-final', record_type: 'misstatement', record_key: 't003-ms', content_json: '{}' };
    await insert('engagement_records', misstatement);
    const removeIt = () => query({ table: 'engagement_records', action: 'delete', filters: byId('record_key', 't003-ms') });
    assert.match((await removeIt()).error?.message || '', /must delete/i);
    await login(adminEmail, password);
    assert.equal((await removeIt()).error, null);
  });

  await t.test('test profile remains isolated', async () => {
    assert.ok(stdout.includes('T003_PROFILE_ISOLATED'));
    assert.ok(path.resolve(databasePath).startsWith(path.resolve(profilePath) + path.sep));
    assert.ok(fs.existsSync(databasePath));
    const tempFiles = fs.readdirSync(profilePath);
    console.log(`[T003 ISOLATION] isolatedUserData=${profilePath}; files=${JSON.stringify(tempFiles)}; productionMainLoadedAfterPathVerification=true`);
    assert.ok(tempFiles.includes('audit_assistant.db'));
  });
}

test('T-003 production IPC authorization and locking verification', async (t) => {
  try {
    await testHarness(t);
  } finally {
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        await cdp('Browser.close');
      } catch (error) {
        console.error(`Electron Browser.close result: ${error.message}`);
      }
      socket.close();
    }

    if (child && child.exitCode === null) {
      try {
        await waitForChildExit();
      } catch (error) {
        console.error(`Electron process remains active; retaining synthetic profile at ${runtimeRoot}: ${error.message}`);
        child.kill('SIGKILL');
      }
    }

    if (!child || child.exitCode !== null) {
      try {
        fs.rmSync(runtimeRoot, { recursive: true, force: true });
      } catch (error) {
        console.error(`Unable to remove synthetic profile ${runtimeRoot}: ${error.message}`);
      }
    }
  }
});
