'use strict';

const { can } = require('../permissions.cjs');
const { canAccessPermanentFile } = require('./authorization.cjs');
const { requirePastOrToday } = require('./domain.cjs');

function assertAccess(db, context, clientId) {
  if (!canAccessPermanentFile(db, context, clientId)) throw new Error('Permanent-file access denied.');
}

function readEntity(db, context, clientId) {
  assertAccess(db, context, clientId);
  const client = db.prepare(`SELECT id, name, industry, constitution, cin, pan, address, state, pin
    FROM clients WHERE id = ?`).get(clientId);
  const details = db.prepare(`SELECT trade_name AS tradeName, incorporation_date AS incorporationDate,
    incorporation_place AS incorporationPlace, tan, branches_json AS branchesJson,
    group_details AS groupDetails, audit_partner AS auditPartner, key_personnel AS keyPersonnel
    FROM permanent_file_entities WHERE client_id = ?`).get(clientId);
  const registrations = db.prepare('SELECT gstin FROM client_gstins WHERE client_id = ? ORDER BY gstin')
    .all(clientId).map((row) => row.gstin);
  const pan = (client.pan || '').trim().toUpperCase();
  const validPan = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan);
  const matches = (gstin) => validPan && /^[A-Z0-9]{15}$/.test(gstin.trim().toUpperCase())
    && gstin.trim().toUpperCase().slice(2, 12) === pan;
  const gstins = registrations.filter(matches);
  const unmatchedGstins = registrations.filter((gstin) => !matches(gstin));
  return { client, details: details ? {
    tradeName: details.tradeName ?? '', incorporationDate: details.incorporationDate ?? '',
    incorporationPlace: details.incorporationPlace ?? '', tan: details.tan ?? '',
    branches: JSON.parse(details.branchesJson), groupDetails: details.groupDetails ?? '',
    auditPartner: details.auditPartner ?? '', keyPersonnel: details.keyPersonnel ?? '',
  } : null, gstins, unmatchedGstins, canEditMaster: can(context, 'clients') };
}

// The client master rules, written once. Used by the Permanent File screen (saveClientMaster) and by Add / Edit Client (saveClient), so
// the same permissions and validations apply wherever a client is saved (decision A1, 3 December 2026).
const CLIENT_TEXT_FIELDS = ['name', 'industry', 'constitution', 'cin', 'pan', 'address', 'state', 'pin'];
// Optional: left as they are when not sent.
const CLIENT_OPTIONAL_FIELDS = ['contact_person', 'contact_email', 'contact_phone', 'notes', 'tally_company'];

// `existing` is the saved row of an edit: a number that was not changed is not checked again (an older client keeps a value that does not
// meet today's format, T-116), and the PAN / registration checks against the constitution run only when one of them changed.
function normaliseMaster(master, existing = null) {
  if (!master || Object.getPrototypeOf(master) !== Object.prototype) throw new TypeError('Invalid client details.');
  for (const key of CLIENT_TEXT_FIELDS) {
    if (typeof master[key] !== 'string' || master[key].length > 4096) throw new TypeError(`Invalid ${key}.`);
  }
  const name = master.name.trim();
  const pan = master.pan.trim().toUpperCase();
  const cin = master.cin.trim().toUpperCase();
  const constitution = master.constitution;
  if (!name) throw new Error('Legal name is required.');
  // Private Limited / Unlisted Public Company (T-105) follow every Company rule.
  const companies = ['company', 'private_limited_company', 'unlisted_public_company'];
  const isCompany = companies.includes(constitution);
  const allowed = [...companies, 'llp', 'partnership', 'proprietorship', 'trust', 'society', 'aop', 'huf', 'cooperative'];
  if (!allowed.includes(constitution)) throw new Error('Select a valid constitution.');
  const sameNumbers = (key) => existing && String(existing[key] ?? '').trim().toUpperCase() === (key === 'pan' ? pan : cin);
  const panChanged = !sameNumbers('pan');
  const cinChanged = !sameNumbers('cin');
  const constitutionChanged = !existing || existing.constitution !== constitution;
  if (pan && panChanged && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) throw new Error('PAN must contain five letters, four digits and one letter.');
  const panConstitutions = {
    C: companies, F: ['partnership', 'llp'], P: ['proprietorship'], H: ['huf'], T: ['trust'],
  };
  if (pan && (panChanged || constitutionChanged) && panConstitutions[pan[3]] && !panConstitutions[pan[3]].includes(constitution)) {
    throw new Error('Constitution does not match the PAN holder type.');
  }
  if (cin && (cinChanged || constitutionChanged)) {
    if (isCompany && !/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/.test(cin)) throw new Error('Enter a structurally valid 21-character CIN.');
    if (constitution === 'llp' && !/^[A-Z]{3}-[0-9]{4}$/.test(cin)) throw new Error('LLPIN must use the format AAA-0000.');
    if (!isCompany && constitution !== 'llp') throw new Error('CIN/LLPIN applies only to companies or LLPs.');
  }
  if (master.pin.trim() && !/^[0-9]{6}$/.test(master.pin.trim())) throw new Error('PIN must contain six digits.');
  // Optional: which office the address is. Left as it is when not sent.
  const hasAddressType = Object.prototype.hasOwnProperty.call(master, 'address_type');
  const addressType = hasAddressType ? String(master.address_type ?? '').trim() : null;
  if (hasAddressType && !['', 'registered', 'head'].includes(addressType)) throw new Error('Address type must be Registered Office or Head Office.');
  const extras = {};
  for (const key of CLIENT_OPTIONAL_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(master, key)) continue;
    const value = master[key] == null ? '' : master[key];
    if (typeof value !== 'string' || value.length > 4096) throw new TypeError(`Invalid ${key}.`);
    extras[key] = value.trim();
  }
  if (extras.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(extras.contact_email)) throw new Error('Enter a valid contact email address.');
  if (Object.prototype.hasOwnProperty.call(master, 'tally_access')) extras.tally_access = master.tally_access ? 1 : 0;
  return { name, pan, cin, constitution, hasAddressType, addressType, extras };
}

// D1 (3 December 2026): a changed client name reaches the engagements still open. A closed engagement, or one with a finalised
// period, keeps the name it was signed under.
function renameOpenEngagements(db, clientId, name) {
  // A database that has not yet run migration 5 has no closed_at column: no engagement can be closed there, only finalised ones are kept.
  const hasClosedAt = db.prepare('PRAGMA table_info(engagements)').all().some((col) => col.name === 'closed_at');
  db.prepare(`UPDATE engagements SET client_name = ?, updated_at = datetime('now')
    WHERE client_id = ? ${hasClosedAt ? 'AND closed_at IS NULL' : ''}
      AND id NOT IN (SELECT engagement_id FROM entity_periods WHERE is_final = 1 AND engagement_id IS NOT NULL)`)
    .run(name, clientId);
}

function registrationsFollowPan(db, clientId, pan) {
  const existing = db.prepare('SELECT pan FROM clients WHERE id = ?').get(clientId);
  if ((existing.pan || '').trim().toUpperCase() === pan) return;
  const registrations = db.prepare('SELECT gstin FROM client_gstins WHERE client_id = ?').all(clientId);
  if (registrations.some(({ gstin }) => {
    const value = gstin.trim().toUpperCase();
    return !pan || !/^[A-Z0-9]{15}$/.test(value) || value.slice(2, 12) !== pan;
  })) {
    throw new Error('Reconcile linked GSTINs before changing the client PAN. Existing registrations remain stored.');
  }
}

function saveClientMaster(db, context, clientId, master, audit = null) {
  assertAccess(db, context, clientId);
  if (!can(context, 'clients')) throw new Error('Manager or above, or permission from an Admin, is required to edit client master details.');
  const v = normaliseMaster(master);
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare('SELECT name, industry, constitution, cin, pan, address, state, pin, address_type FROM clients WHERE id = ?').get(clientId);
    registrationsFollowPan(db, clientId, v.pan);
    db.prepare(`UPDATE clients SET name = ?, industry = ?, constitution = ?, cin = ?, pan = ?,
      address = ?, state = ?, pin = ?, address_type = CASE WHEN ? THEN ? ELSE address_type END, updated_at = datetime('now') WHERE id = ?`)
      .run(v.name, master.industry.trim() || null, v.constitution, v.cin || null, v.pan || null,
        master.address.trim() || null, master.state.trim() || null, master.pin.trim() || null,
        v.hasAddressType ? 1 : 0, v.addressType || null, clientId);
    renameOpenEngagements(db, clientId, v.name);
    if (audit) {
      const revised = { name: v.name, industry: master.industry.trim() || null, constitution: v.constitution, cin: v.cin || null,
        pan: v.pan || null, address: master.address.trim() || null, state: master.state.trim() || null, pin: master.pin.trim() || null,
        address_type: v.hasAddressType ? v.addressType || null : existing.address_type };
      const previous = { ...existing };
      audit.event({ clientId, recordType: 'client_master', recordId: clientId, action: 'client.master_amended', previous, revised });
      audit.revise({ clientId, recordType: 'client_master', recordId: clientId, previous, snapshot: revised });
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Add (clientId null) or edit one client from the Add / Edit Client workspace. Manager or above only, with the same checks as
 * saveClientMaster; an edit also needs access to that client. Returns the client's id.
 */
function saveClient(db, context, clientId, master) {
  if (!context || typeof context.userId !== 'string' || !context.userId) throw new TypeError('An authenticated authorization context is required.');
  if (!can(context, 'clients')) throw new Error('Manager or above, or permission from an Admin, is required to add or edit clients.');
  if (clientId != null) assertAccess(db, context, clientId);
  const existing = clientId != null ? db.prepare('SELECT constitution, pan, cin FROM clients WHERE id = ?').get(clientId) : null;
  if (clientId != null && !existing) throw new Error('Client not found.');
  const v = normaliseMaster(master, existing);
  const x = v.extras;
  db.exec('BEGIN IMMEDIATE');
  try {
    let id = clientId;
    if (clientId != null) {
      registrationsFollowPan(db, clientId, v.pan);
      const sets = ['name = ?', 'industry = ?', 'constitution = ?', 'cin = ?', 'pan = ?', 'address = ?', 'state = ?', 'pin = ?'];
      const values = [v.name, master.industry.trim() || null, v.constitution, v.cin || null, v.pan || null,
        master.address.trim() || null, master.state.trim() || null, master.pin.trim() || null];
      if (v.hasAddressType) { sets.push('address_type = ?'); values.push(v.addressType || null); }
      for (const key of ['contact_person', 'contact_email', 'contact_phone', 'notes', 'tally_company']) {
        if (key in x) { sets.push(`${key} = ?`); values.push(x[key] || null); }
      }
      if ('tally_access' in x) { sets.push('tally_access = ?'); values.push(x.tally_access); }
      db.prepare(`UPDATE clients SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...values, clientId);
      renameOpenEngagements(db, clientId, v.name);
    } else {
      const row = db.prepare(`INSERT INTO clients (name, industry, constitution, cin, pan, address, state, pin, address_type,
        contact_person, contact_email, contact_phone, notes, tally_access, tally_company, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
        .get(v.name, master.industry.trim() || null, v.constitution, v.cin || null, v.pan || null,
          master.address.trim() || null, master.state.trim() || null, master.pin.trim() || null, v.addressType || null,
          x.contact_person || null, x.contact_email || null, x.contact_phone || null, x.notes || null,
          x.tally_access ?? 0, x.tally_company || null, context.userId);
      id = row.id;
    }
    db.exec('COMMIT');
    return id;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function saveEntity(db, context, clientId, details, audit = null) {
  assertAccess(db, context, clientId);
  if (!details || Object.getPrototypeOf(details) !== Object.prototype) throw new TypeError('Invalid entity details.');
  const fields = ['tradeName', 'incorporationDate', 'incorporationPlace', 'tan', 'groupDetails', 'auditPartner', 'keyPersonnel'];
  for (const key of fields) {
    if (typeof details[key] !== 'string' || details[key].length > 4096) throw new TypeError(`Invalid ${key}.`);
  }
  if (!Array.isArray(details.branches) || details.branches.length > 200
      || details.branches.some((value) => typeof value !== 'string' || !value.trim() || value.length > 1000)) {
    throw new TypeError('Invalid branch addresses.');
  }
  if (details.incorporationDate) requirePastOrToday(details.incorporationDate, 'Date of incorporation');
  const previousRow = db.prepare(`SELECT trade_name AS tradeName, incorporation_date AS incorporationDate,
    incorporation_place AS incorporationPlace, tan, branches_json AS branchesJson, group_details AS groupDetails,
    audit_partner AS auditPartner, key_personnel AS keyPersonnel FROM permanent_file_entities WHERE client_id = ?`).get(clientId);
  const previous = previousRow ? { ...previousRow, branches: JSON.parse(previousRow.branchesJson), branchesJson: undefined } : null;
  db.exec('BEGIN IMMEDIATE');
  try {
  db.prepare(`INSERT INTO permanent_file_entities
    (client_id, trade_name, incorporation_date, incorporation_place, tan, branches_json, group_details, audit_partner, key_personnel, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(client_id) DO UPDATE SET trade_name=excluded.trade_name, incorporation_date=excluded.incorporation_date,
      incorporation_place=excluded.incorporation_place, tan=excluded.tan, branches_json=excluded.branches_json,
      group_details=excluded.group_details, audit_partner=excluded.audit_partner, key_personnel=excluded.key_personnel,
      updated_by=excluded.updated_by, updated_at=datetime('now')`)
    .run(clientId, details.tradeName.trim(), details.incorporationDate || null, details.incorporationPlace.trim(),
      details.tan.trim(), JSON.stringify(details.branches.map((value) => value.trim())), details.groupDetails.trim(),
      details.auditPartner.trim(), details.keyPersonnel.trim(), context.userId);
  if (audit) {
    const revised = { tradeName: details.tradeName.trim(), incorporationDate: details.incorporationDate || null,
      incorporationPlace: details.incorporationPlace.trim(), tan: details.tan.trim(), branches: details.branches.map((value) => value.trim()),
      groupDetails: details.groupDetails.trim(), auditPartner: details.auditPartner.trim(), keyPersonnel: details.keyPersonnel.trim() };
    audit.event({ clientId, recordType: 'entity_details', recordId: clientId, action: previous ? 'entity.amended' : 'entity.created', previous, revised });
    audit.revise({ clientId, recordType: 'entity_details', recordId: clientId, previous, snapshot: revised });
  }
  db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

module.exports = { readEntity, saveEntity, saveClientMaster, saveClient };
