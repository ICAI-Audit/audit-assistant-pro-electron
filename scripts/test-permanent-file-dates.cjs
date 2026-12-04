'use strict';

// PAF step 1.2 exit tests: TC-DAT-01, 02, 03, 05 plus BD-10 (constitutions) and
// BD-11 (file type). TC-DAT-04 (non-expiring registration) needs the
// registration register of step 3.4 and is not covered here.
// Synthetic data, temporary database.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');
const { createPermanentFileHandler } = require('../electron/permanent-file/ipc.cjs');
const { checkUploadType, ALLOWED_EXTENSIONS } = require('../electron/permanent-file/file-type.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vera-pf-dat-'));
  const db = new DatabaseSync(path.join(dir, 'test.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true }); });
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, industry TEXT, constitution TEXT, cin TEXT, pan TEXT, address TEXT, state TEXT, pin TEXT, address_type TEXT, updated_at TEXT);
    CREATE TABLE entity_periods (engagement_id TEXT, is_final INTEGER);
    CREATE TABLE engagements (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, name TEXT NOT NULL, financial_year TEXT NOT NULL, client_name TEXT, updated_at TEXT);
    CREATE TABLE engagement_assignments (engagement_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE client_gstins (client_id TEXT NOT NULL, gstin TEXT NOT NULL);
    INSERT INTO clients (id,name) VALUES ('client-a','A');
    INSERT INTO engagements (id,client_id,name,financial_year,client_name) VALUES ('eng-a','client-a','Audit A','2024-25','A');
    INSERT INTO engagement_assignments VALUES ('eng-a','mgr');
  `);
  const handler = createPermanentFileHandler({
    getDb: () => db,
    getContext: () => ({ userId: 'mgr', isAdmin: false, isManagerOrAbove: true, roles: new Set(['manager']) }),
    backupDir: path.join(dir, 'backup'),
    storageDir: path.join(dir, 'files'),
  });
  const call = (request) => handler({}, request);
  return { db, call };
}

async function uploaded(call, fileName = 'deed.pdf', bytes = new Uint8Array([1, 2, 3])) {
  const up = await call({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'Deed', fileName, bytes, engagementIds: [] });
  assert.equal(up.success, true, up.error);
  return up.data.versionId;
}

const meta = (versionId, over = {}) => ({
  action: 'updateMetadata', clientId: 'client-a', versionId, verificationStatus: 'unverified', reviewedDate: null,
  expiryDate: null, documentYear: null, keywords: null, engagementIds: [], ...over,
});

test('TC-DAT-01 an expiry date in the future is accepted and stored', async (t) => {
  const { call, db } = fixture(t);
  const versionId = await uploaded(call);
  for (const expiryDate of ['2099-12-31', '2027-03-31', '2020-01-01']) {
    const result = await call(meta(versionId, { expiryDate }));
    assert.equal(result.success, true, `${expiryDate}: ${result.error}`);
    assert.equal(db.prepare('SELECT expiry_date FROM permanent_file_versions WHERE id = ?').get(versionId).expiry_date, expiryDate);
  }
});

test('TC-DAT-02 a review or verification date in the future is refused and nothing changes', async (t) => {
  const { call, db } = fixture(t);
  const versionId = await uploaded(call);
  const result = await call(meta(versionId, { reviewedDate: '2099-01-01', verificationStatus: 'verified', expiryDate: '2099-12-31' }));
  assert.equal(result.success, false);
  assert.match(result.error, /future/i);
  const row = db.prepare('SELECT verification_status, reviewed_date, expiry_date FROM permanent_file_versions WHERE id = ?').get(versionId);
  assert.deepEqual({ ...row }, { verification_status: 'unverified', reviewed_date: null, expiry_date: null });
  assert.equal((await call(meta(versionId, { reviewedDate: '2020-04-01', verificationStatus: 'verified' }))).success, true);
});

test('TC-DAT-03 impossible calendar dates are refused, real leap days accepted', async (t) => {
  const { call } = fixture(t);
  const versionId = await uploaded(call);
  for (const expiryDate of ['2025-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-1-1', '20260101', 'tomorrow', 5]) {
    assert.equal((await call(meta(versionId, { expiryDate }))).success, false, String(expiryDate));
  }
  assert.equal((await call(meta(versionId, { expiryDate: '2028-02-29' }))).success, true);
  assert.equal((await call(meta(versionId, { reviewedDate: '2024-02-29' }))).success, true);
  assert.equal((await call(meta(versionId, { reviewedDate: '2025-02-29' }))).success, false);
});

test('TC-DAT-05 business dates do not move with the time zone; timestamps show the local date', () => {
  const displayDate = pathToFileURL(path.join(__dirname, '..', 'src', 'utils', 'displayDate.js')).href;
  const domain = path.join(__dirname, '..', 'electron', 'permanent-file', 'domain.cjs');
  const child = `
    const { requirePastOrToday, requireValidDate } = require(${JSON.stringify(domain)});
    import(${JSON.stringify(displayDate)}).then(({ formatDisplayDate }) => {
      const out = {};
      for (const d of ['2026-03-31', '2026-04-01']) { requireValidDate(d, 'D'); requirePastOrToday(d, 'D'); out[d] = formatDisplayDate(d); }
      out.ts = formatDisplayDate('2026-03-31 18:30:00', { time: true });
      out.near = formatDisplayDate('2026-03-31T23:59:30.000Z', { time: true });
      console.log(JSON.stringify(out));
    });`;
  // 18:30 UTC on 31 March is 00:00 on 1 April in India; the same instant is
  // 06:30 on 31 March at UTC-12 and 08:30 on 1 April at UTC+14.
  const expected = {
    'Etc/GMT+12': { ts: '31-Mar-26, 06:30', near: '31-Mar-26, 11:59' },
    'Asia/Kolkata': { ts: '01-Apr-26, 00:00', near: '01-Apr-26, 05:29' },
    'Pacific/Kiritimati': { ts: '01-Apr-26, 08:30', near: '01-Apr-26, 13:59' },
  };
  for (const [tz, want] of Object.entries(expected)) {
    const run = spawnSync(process.execPath, ['-e', child], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    assert.equal(run.status, 0, `${tz}: ${run.stderr}`);
    const got = JSON.parse(run.stdout);
    assert.equal(got['2026-03-31'], '31-Mar-26', tz);
    assert.equal(got['2026-04-01'], '01-Apr-26', tz);
    assert.equal(got.ts, want.ts, tz);
    assert.equal(got.near, want.near, tz);
  }
});

test('BD-10 the two company constitutions added in T-105 can be saved from Permanent File', async (t) => {
  const { call, db } = fixture(t);
  const master = (over) => ({ action: 'saveClientMaster', clientId: 'client-a', master: {
    name: 'A Limited', industry: 'Services', constitution: 'private_limited_company', cin: 'U12345DL2020PTC123456',
    pan: 'AAACA1234A', address: 'Office', state: 'Delhi', pin: '110001', ...over } });
  for (const constitution of ['private_limited_company', 'unlisted_public_company', 'company']) {
    const result = await call(master({ constitution }));
    assert.equal(result.success, true, `${constitution}: ${result.error}`);
    assert.equal(db.prepare('SELECT constitution FROM clients WHERE id = ?').get('client-a').constitution, constitution);
  }
  // The rules that apply to a company apply to them.
  assert.equal((await call(master({ constitution: 'unlisted_public_company', cin: 'bad' }))).success, false);
  assert.equal((await call(master({ constitution: 'private_limited_company', pan: 'AAAPA1234A' }))).success, false, 'PAN holder type P is not a company');
  assert.equal((await call(master({ constitution: 'made_up' }))).success, false);
  assert.equal((await call(master({ constitution: 'partnership', cin: 'U12345DL2020PTC123456', pan: 'AAAFA1234A' }))).success, false);
});

test('BD-11 the server accepts listed types only and checks content that declares its own type', async (t) => {
  const { call } = fixture(t);
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0]);
  const up = (fileName, bytes) => call({ action: 'upload', clientId: 'client-a', category: 'PF-02', name: 'X', fileName, bytes, engagementIds: [] });
  assert.equal((await up('deed.pdf', pdf)).success, true);
  assert.equal((await up('photo.PNG', png)).success, true, 'extension case is ignored');
  assert.equal((await up('notes.txt', new Uint8Array([104, 105]))).success, true);
  for (const [name, bytes] of [['tool.exe', exe], ['run.bat', new Uint8Array([65])], ['noext', pdf], ['.pdf', pdf], ['a.pdf.exe', pdf],
    ['deed.pdf', exe], ['deed.pdf', png], ['pic.png', pdf], ['notes.txt', pdf], ['sheet.xlsx', pdf], ['page.html', new Uint8Array([60])]]) {
    const result = await up(name, bytes);
    assert.equal(result.success, false, name);
    assert.match(result.error, /file type|content/i, name);
  }
  assert.ok(ALLOWED_EXTENSIONS.includes('pdf') && !ALLOWED_EXTENSIONS.includes('exe'));
  assert.equal(checkUploadType('a.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04])), 'docx');
  assert.equal(checkUploadType('a.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), 'xls');
});
