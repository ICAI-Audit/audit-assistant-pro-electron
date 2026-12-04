'use strict';

// PAF registers (roadmap step 3). One engine serves every register: each type names its
// table and fields, and the same description draws the forms in the renderer. Every save
// writes an audit event and an immutable revision in the caller's transaction. No row is
// deleted. Reference: docs/project/paf/PAF_FUNCTIONAL_SPECIFICATIONS.md.

const crypto = require('node:crypto');
const { PafError } = require('./guard.cjs');
const { requirePastOrToday, requireValidDate } = require('./domain.cjs');

const field = (kind, extra) => (name, label, more = {}) => ({ name, label, kind, ...extra, ...more });
const text = field('text', { max: 200 });
const long = field('long', { max: 4000 });
const date = field('date');
const past = field('pastDate');
const int = field('int');
const money = field('money');
const bool = field('bool');
const pick = (name, label, options, more = {}) => ({ name, label, kind: 'enum', options, ...more });
const ref = (name, label, to, more = {}) => ({ name, label, kind: 'ref', to, ...more });
const doc = (more = {}) => ref('versionId', 'Supporting document version', 'version', more);

const TYPES = {
  entityProfile: { section: 'entity', title: 'Entity profile', table: 'paf_entity_profile', key: 'client_id', singleton: true, rowVersion: true, fields: [
    text('llpin', 'LLPIN', { format: 'llpin' }), text('lei', 'LEI', { format: 'lei' }), past('formationDate', 'Formation date'), text('clientReference', 'Client reference'),
    text('natureOfBusiness', 'Nature of business'), long('businessDescription', 'Business description'),
    pick('msmeClass', 'MSME class', ['micro', 'small', 'medium', 'not_msme']), text('udyamRef', 'Udyam number', { format: 'udyam' }),
    pick('listedStatus', 'Listed status', ['listed', 'unlisted']), bool('regulated', 'Regulated entity'), text('regulator', 'Regulator')] },
  location: { section: 'entity', title: 'Locations', table: 'paf_locations', order: ['effectiveFrom', 'effectiveUntil'], fields: [
    pick('type', 'Type', ['registered', 'corporate', 'branch', 'factory', 'warehouse', 'other'], { required: true }), long('address', 'Address', { required: true }),
    text('city', 'City'), text('district', 'District'), text('state', 'State'), text('pin', 'PIN'), text('country', 'Country', { initial: 'India' }),
    bool('active', 'Active', { initial: true, notNull: true }), date('effectiveFrom', 'Effective from'), date('effectiveUntil', 'Effective until')] },
  contact: { section: 'entity', title: 'Contacts', table: 'paf_contacts', sensitive: true, fields: [
    text('name', 'Name', { required: true }), text('designation', 'Designation'), text('department', 'Department'), text('email', 'Email'),
    text('telephone', 'Telephone'), text('mobile', 'Mobile'), bool('authorisedRepresentative', 'Authorised representative', { notNull: true }),
    bool('active', 'Active', { initial: true, notNull: true })] },
  shareClass: { section: 'ownership', title: 'Share classes', table: 'paf_share_classes', fields: [
    text('name', 'Class name', { required: true }), pick('type', 'Type', ['equity', 'preference', 'other'], { required: true }),
    int('votesNum', 'Votes (numerator)'), int('votesDen', 'Votes (denominator)', { min: 1 }), text('votingRestrictions', 'Voting restrictions'), doc()] },
  shareCapital: { section: 'ownership', title: 'Outstanding shares', table: 'paf_share_capital', parent: { field: 'classId', table: 'paf_share_classes', column: 'class_id' },
    order: ['effectiveFrom', 'effectiveUntil'], fields: [
      ref('classId', 'Share class', 'shareClass', { required: true }), int('outstanding', 'Outstanding shares', { required: true }),
      date('effectiveFrom', 'Effective from', { required: true }), date('effectiveUntil', 'Effective until'), doc()] },
  shareholdingDetail: { section: 'ownership', title: 'Shareholdings', table: 'paf_shareholding_detail', key: 'person_id', person: 'shareholder', sensitive: true, fields: [
    ref('personId', 'Shareholder (from history)', 'person:shareholder', { required: true }), pick('holderType', 'Holder type', ['individual', 'entity'], { required: true }),
    ref('classId', 'Share class', 'shareClass', { required: true }), int('shares', 'Number of shares', { required: true })] },
  directorDetail: { section: 'ownership', title: 'Director details', table: 'paf_director_detail', key: 'person_id', person: 'director', fields: [
    ref('personId', 'Director (from history)', 'person:director', { required: true }), text('din', 'DIN', { format: 'din' }), text('designation', 'Designation')] },
  kmpDetail: { section: 'ownership', title: 'KMP details', table: 'paf_kmp_detail', key: 'person_id', person: 'kmp', fields: [
    ref('personId', 'KMP (from history)', 'person:kmp', { required: true }), text('designation', 'Designation')] },
  partnerDetail: { section: 'ownership', title: 'Partner details', table: 'paf_partner_detail', key: 'person_id', person: 'partner', fields: [
    ref('personId', 'Partner (from history)', 'person:partner', { required: true }), money('agreedCapitalMinor', 'Agreed capital contribution'),
    text('currency', 'Currency', { initial: 'INR' }), long('remunerationTerms', 'Remuneration terms'), long('capitalInterestTerms', 'Interest on capital'), long('otherInterestClauses', 'Other clauses')] },
  registration: { section: 'registrations', title: 'Registrations and licences', table: 'paf_registrations', fields: [
    pick('type', 'Type', ['gst', 'pan', 'tan', 'mca', 'llp', 'udyam', 'iec', 'epfo', 'esic', 'factory', 'fssai', 'trade'], { required: true }),
    text('number', 'Number', { required: true, upper: true }), text('registeredName', 'Registered name'), text('authority', 'Authority'), past('registeredOn', 'Registered on'),
    text('state', 'State'), long('address', 'Address'), pick('status', 'Status', ['unknown', 'active', 'applied', 'suspended', 'cancelled', 'surrendered'], { initial: 'unknown', notNull: true }),
    bool('nonExpiring', 'Does not expire')] },
  auditReport: { section: 'reports', title: 'Historical audit reports', table: 'paf_audit_reports', order: ['periodStart', 'periodEnd'], fields: [
    pick('type', 'Type', ['statutory', 'tax'], { required: true }), text('financialYear', 'Financial year', { required: true }), text('assessmentYear', 'Assessment year'),
    date('periodStart', 'Period start'), date('periodEnd', 'Period end'), past('reportDate', 'Report date'), text('auditorName', 'Auditor'),
    ref('engagementId', 'Engagement', 'engagement'), doc({ required: true }), ref('replacesId', 'Replaces report', 'auditReport')] },
  relationship: { section: 'relationships', title: 'Group and related parties', table: 'paf_relationships',
    notice: 'A limited reference register. It is not an SA 550 assessment or a complete list of related parties.', fields: [
      text('relatedName', 'Name', { required: true }), pick('type', 'Relationship', ['holding', 'subsidiary', 'associate', 'joint_venture', 'common_control', 'kmp'], { required: true }),
      text('identifier', 'Identifier'), long('description', 'Description'), doc(), bool('active', 'Active', { initial: true, notNull: true })] },
  observation: { section: 'observations', title: 'Continuing observations', table: 'paf_observations', rowVersion: true, fields: [
    text('title', 'Title', { required: true }), long('description', 'Description', { required: true }),
    ref('sourceEngagementId', 'Source engagement', 'engagement')] },
  appointment: { section: 'appointments', title: 'Auditor appointments', table: 'paf_auditor_appointments', order: ['periodStart', 'periodEnd'], fields: [
    text('auditorName', 'Auditor or firm', { required: true }), text('auditType', 'Audit type', { required: true }), past('appointedOn', 'Appointment date'),
    date('periodStart', 'Period start'), date('periodEnd', 'Period end'), text('frn', 'Firm registration number'), text('membershipNo', 'Membership number'),
    text('tenure', 'Tenure'), bool('joint', 'Joint auditor', { notNull: true }), long('remarks', 'Remarks'), doc()] },
  property: { section: 'properties', title: 'Properties', table: 'paf_properties', notice: 'Records what documents say. It does not confirm valid title.', fields: [
    text('description', 'Description', { required: true }), text('type', 'Property type', { required: true }), long('address', 'Address'), text('referenceNo', 'Reference number'),
    text('area', 'Area', { format: 'decimal' }), text('areaUnit', 'Area unit'),
    pick('ownership', 'Ownership', ['not_verified', 'owned', 'joint', 'leasehold', 'other'], { initial: 'not_verified', notNull: true }), text('ownerName', 'Owner name'), doc()] },
  propertyDocument: { section: 'properties', title: 'Title documents', table: 'paf_property_documents', parent: { field: 'propertyId', table: 'paf_properties', column: 'property_id' }, fields: [
    ref('propertyId', 'Property', 'property', { required: true }), text('deedRef', 'Deed reference'), text('registrationNo', 'Registration number'),
    past('registrationDate', 'Registration date'), text('authority', 'Authority'), doc({ required: true })] },
  lease: { section: 'properties', title: 'Leases', table: 'paf_property_leases', parent: { field: 'propertyId', table: 'paf_properties', column: 'property_id' },
    order: ['commencedOn', 'expiresOn'], fields: [
      ref('propertyId', 'Property', 'property', { required: true }), text('lessor', 'Lessor'), text('lessee', 'Lessee'),
      date('commencedOn', 'Commenced on'), date('expiresOn', 'Expires on'), text('deedRef', 'Deed reference'), doc()] },
  valuation: { section: 'properties', title: 'Reported valuations (not the carrying amount)', table: 'paf_property_valuations', parent: { field: 'propertyId', table: 'paf_properties', column: 'property_id' }, fields: [
    ref('propertyId', 'Property', 'property', { required: true }), past('reportDate', 'Valuation date'), text('valuer', 'Valuer'),
    money('amountMinor', 'Reported amount'), text('currency', 'Currency', { initial: 'INR' }), text('purpose', 'Purpose'), doc({ required: true })] },
};

const columnOf = (f) => f.name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const keyOf = (type) => type.key ?? 'id';

function leiValid(value) {
  if (!/^[0-9A-Z]{18}\d{2}$/.test(value)) return false;
  let rest = 0;
  for (const ch of value) for (const digit of String(parseInt(ch, 36))) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

const FORMATS = {
  llpin: (v) => /^[A-Z]{3}-\d{4}$/.test(v),
  lei: leiValid,
  udyam: (v) => /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/.test(v),
  din: (v) => /^\d{8}$/.test(v),
  decimal: (v) => /^\d{1,12}(\.\d{1,4})?$/.test(v),
};
const REGISTRATION_FORMATS = {
  pan: /^[A-Z]{5}\d{4}[A-Z]$/, tan: /^[A-Z]{4}\d{5}[A-Z]$/, udyam: /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/, llp: /^[A-Z]{3}-\d{4}$/,
  mca: /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/, gst: /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]{3}$/,
};

function requireType(name) {
  if (typeof name !== 'string' || !Object.hasOwn(TYPES, name)) throw new PafError('Unknown register.', 'INVALID');
  return TYPES[name];
}

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// Cross-client references are refused here (database design note).
function checkReference(db, clientId, f, value) {
  const checks = {
    version: 'SELECT 1 FROM permanent_file_versions v JOIN permanent_file_documents d ON d.id = v.document_id WHERE v.id = ? AND d.client_id = ?',
    engagement: 'SELECT 1 FROM engagements WHERE id = ? AND client_id = ?',
    shareClass: 'SELECT 1 FROM paf_share_classes WHERE id = ? AND client_id = ?',
    property: 'SELECT 1 FROM paf_properties WHERE id = ? AND client_id = ?',
    auditReport: 'SELECT 1 FROM paf_audit_reports WHERE id = ? AND client_id = ?',
  };
  const person = f.to.startsWith('person:');
  const sql = person ? 'SELECT 1 FROM permanent_file_people WHERE id = ? AND client_id = ? AND kind = ?' : checks[f.to];
  const params = person ? [value, clientId, f.to.slice(7)] : [value, clientId];
  if (!db.prepare(sql).get(...params)) throw new PafError(`${f.label}: not found for this client.`, 'NOT_FOUND');
}

// The stored value of one field, or null when it was left empty.
function readValue(db, clientId, f, raw) {
  const empty = raw === undefined || raw === null || raw === '';
  if (f.kind === 'bool') {
    if (empty) return f.notNull ? (f.initial ? 1 : 0) : null;
    return raw === true || raw === 1 || raw === 'true' ? 1 : 0;
  }
  if (empty) {
    if (f.required) throw new PafError(`Enter ${f.label}.`, 'INVALID');
    return f.initial ?? null;
  }
  if (f.kind === 'int') {
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n < (f.min ?? 0)) throw new PafError(`${f.label} must be a whole number.`, 'INVALID');
    return n;
  }
  if (f.kind === 'money') {
    const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(String(raw).trim());
    if (!match) throw new PafError(`${f.label} must be an amount with at most two decimals.`, 'INVALID');
    return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  }
  if (typeof raw !== 'string') throw new PafError(`${f.label} is not valid.`, 'INVALID');
  let value = raw.trim();
  if (f.kind === 'date' || f.kind === 'pastDate') {
    if (f.kind === 'pastDate') requirePastOrToday(value, f.label);
    else requireValidDate(value, f.label);
    return value;
  }
  if (f.kind === 'enum') {
    if (!f.options.includes(value)) throw new PafError(`Choose ${f.label}.`, 'INVALID');
    return value;
  }
  if (f.kind === 'ref') {
    checkReference(db, clientId, f, value);
    return value;
  }
  if (value.length > f.max) throw new PafError(`${f.label} is too long.`, 'INVALID');
  if (f.upper || ['llpin', 'lei', 'udyam'].includes(f.format)) value = value.toUpperCase();
  if (f.format && !FORMATS[f.format](value)) throw new PafError(`Format of ${f.label} is not valid.`, 'INVALID');
  return value;
}

function toRecord(type, row) {
  if (!row) return null;
  const out = { id: row[keyOf(type)] };
  for (const f of type.fields) {
    let value = row[columnOf(f)] ?? null;
    if (value !== null && f.kind === 'bool') value = Number(value) === 1;
    else if (value !== null && f.kind === 'money') value = (Number(value) / 100).toFixed(2);
    else if (typeof value === 'bigint') value = Number(value);
    out[f.name] = value;
  }
  if (row.status !== undefined) out.status = row.status;
  if (row.carry_ref !== undefined) out.carryRef = row.carry_ref;
  if (row.person_name !== undefined) out.personName = row.person_name;
  return out;
}

function selectSql(type) {
  if (type.person) {
    return `SELECT t.*, json_extract(p.attributes_json, '$.name') AS person_name FROM ${type.table} t
      JOIN permanent_file_people p ON p.id = t.person_id WHERE p.client_id = ?`;
  }
  if (type.parent) return `SELECT t.* FROM ${type.table} t JOIN ${type.parent.table} p ON p.id = t.${type.parent.column} WHERE p.client_id = ?`;
  return `SELECT t.* FROM ${type.table} t WHERE t.client_id = ?`;
}

const latestRevision = (db, typeName, id) => Number(db.prepare('SELECT COALESCE(MAX(revision_no), 0) AS n FROM paf_record_revisions WHERE record_type = ? AND record_id = ?').get(typeName, id).n);

function listRecords(db, clientId, typeName) {
  const type = requireType(typeName);
  const records = db.prepare(`${selectSql(type)} ORDER BY t.rowid DESC LIMIT 500`).all(clientId).map((row) => toRecord(type, row));
  const review = db.prepare(`SELECT v.state FROM paf_reviews v JOIN paf_record_revisions r ON r.id = v.revision_id
    WHERE r.record_type = ? AND r.record_id = ? AND r.revision_no = ? ORDER BY v.rowid DESC LIMIT 1`);
  for (const record of records) {
    record.revisionNo = latestRevision(db, typeName, record.id);
    record.reviewState = review.get(typeName, record.id, record.revisionNo)?.state ?? null;
    if (typeName === 'registration') {
      record.periods = db.prepare(`SELECT id, valid_from AS validFrom, valid_until AS validUntil, renewed_on AS renewedOn, last_verified_on AS lastVerifiedOn
        FROM paf_registration_periods WHERE registration_id = ? ORDER BY rowid DESC`).all(record.id);
      const until = record.periods[0]?.validUntil;
      if (record.status === 'active' && until && until < today()) record.status = 'expired';
    }
    if (typeName === 'observation') {
      record.responses = db.prepare('SELECT response, recorded_at AS recordedAt FROM paf_observation_responses WHERE observation_id = ? ORDER BY rowid').all(record.id);
      record.engagements = db.prepare(`SELECT o.engagement_id AS engagementId, e.name, e.financial_year AS financialYear, o.consideration, o.note
        FROM paf_observation_engagements o JOIN engagements e ON e.id = o.engagement_id WHERE o.observation_id = ? ORDER BY e.financial_year`).all(record.id);
    }
  }
  return records;
}

function saveRecord(db, context, clientId, request, audit) {
  const typeName = request.recordType;
  const type = requireType(typeName);
  const data = request.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new PafError('Nothing to save.', 'INVALID');
  const values = {};
  for (const f of type.fields) values[f.name] = readValue(db, clientId, f, data[f.name]);
  if (type.order) {
    const [from, to] = type.order;
    if (values[from] && values[to] && values[to] < values[from]) throw new PafError('The end date must not be before the start date.', 'INVALID');
  }
  if (typeName === 'registration' && REGISTRATION_FORMATS[values.type] && !REGISTRATION_FORMATS[values.type].test(values.number)) {
    throw new PafError('Format of the registration number is not valid.', 'INVALID');
  }
  if (typeName === 'shareClass' && (values.votesNum === null) !== (values.votesDen === null)) {
    throw new PafError('Enter both parts of the votes fraction, or neither.', 'INVALID');
  }

  const readRow = (key) => db.prepare(`${selectSql(type)} AND t.${keyOf(type)} = ?`).get(clientId, key);
  let id = type.singleton ? clientId : type.person ? values.personId : request.id || null;
  const before = id ? toRecord(type, readRow(id)) : null;
  if (!type.singleton && !type.person && id && !before) throw new PafError('Record not found for this client.', 'NOT_FOUND');
  const reason = typeof request.reason === 'string' ? request.reason.trim() : '';
  if (before) {
    if (Number(request.expectedRevision ?? -1) !== latestRevision(db, typeName, id)) throw new PafError('Changed by another user; reload.', 'CONFLICT');
    if (reason.length < 10) throw new PafError('Enter a reason of at least 10 characters.', 'INVALID');
  }
  if (typeName === 'appointment' && values.periodStart) {
    const clash = db.prepare(`SELECT 1 FROM paf_auditor_appointments WHERE client_id = ? AND id <> ? AND lower(auditor_name) = lower(?) AND lower(audit_type) = lower(?)
      AND ifnull(period_start, '') <= ? AND ifnull(period_end, '9999-12-31') >= ?`)
      .get(clientId, id ?? '', values.auditorName, values.auditType, values.periodEnd ?? '9999-12-31', values.periodStart);
    if (clash) throw new PafError('This auditor already has an overlapping appointment of this audit type.', 'CONFLICT');
  }

  const fields = type.fields.filter((f) => !(type.person && f.name === 'personId'));
  const columns = fields.map(columnOf);
  const params = fields.map((f) => values[f.name]);
  try {
    if (before) {
      const bump = type.rowVersion ? ', row_version = row_version + 1' : '';
      db.prepare(`UPDATE ${type.table} SET ${columns.map((c) => `${c} = ?`).join(', ')}${bump} WHERE ${keyOf(type)} = ?`).run(...params, id);
    } else {
      const extra = {};
      if (type.person) extra.person_id = id;
      else {
        if (!type.singleton) { id = crypto.randomUUID(); extra.id = id; }
        if (!type.parent) extra.client_id = clientId;
      }
      if (typeName === 'observation') {
        const n = Number(db.prepare('SELECT COUNT(*) AS n FROM paf_observations WHERE client_id = ?').get(clientId).n);
        Object.assign(extra, { status: 'open', carry_ref: `OBS-${String(n + 1).padStart(3, '0')}`, created_by: context.userId, created_at: new Date().toISOString() });
      }
      const all = [...Object.keys(extra), ...columns];
      db.prepare(`INSERT INTO ${type.table} (${all.join(', ')}) VALUES (${all.map(() => '?').join(', ')})`).run(...Object.values(extra), ...params);
    }
  } catch (error) {
    if (/UNIQUE/i.test(String(error.message))) throw new PafError('A record with the same details already exists.', 'CONFLICT');
    throw error;
  }
  const after = toRecord(type, readRow(id));
  audit.event({ clientId, recordType: typeName, recordId: id, action: before ? `${typeName}.amended` : `${typeName}.created`,
    previous: before, revised: after, reason: reason || null, sensitive: type.sensitive === true });
  audit.revise({ clientId, recordType: typeName, recordId: id, previous: before, snapshot: after });
  return { id };
}

// A renewal adds a period; earlier periods are never edited.
function renewRegistration(db, context, clientId, request, audit) {
  const row = db.prepare('SELECT id FROM paf_registrations WHERE id = ? AND client_id = ?').get(request.registrationId, clientId);
  if (!row) throw new PafError('Registration not found for this client.', 'NOT_FOUND');
  const value = (name, label, check) => { const v = request[name] || null; if (v) check(v, label); return v; };
  const validFrom = value('validFrom', 'Valid from', requireValidDate);
  const validUntil = value('validUntil', 'Valid until', requireValidDate);
  const renewedOn = value('renewedOn', 'Renewed on', requirePastOrToday);
  const lastVerifiedOn = value('lastVerifiedOn', 'Last verified on', requirePastOrToday);
  if (validFrom && validUntil && validUntil < validFrom) throw new PafError('Valid until must not be before valid from.', 'INVALID');
  const versionId = request.versionId || null;
  if (versionId) checkReference(db, clientId, doc(), versionId);
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO paf_registration_periods (id, registration_id, valid_from, valid_until, renewed_on, version_id, last_verified_on, recorded_by, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, row.id, validFrom, validUntil, renewedOn, versionId, lastVerifiedOn, context.userId, new Date().toISOString());
  audit.event({ clientId, recordType: 'registration', recordId: row.id, versionId, action: 'registration.renewed', revised: { validFrom, validUntil, renewedOn, lastVerifiedOn } });
  return { id };
}

const OPEN_STATUSES = ['open', 'awaiting_response', 'under_consideration'];
const OBSERVATION_STATUSES = [...OPEN_STATUSES, 'resolved', 'closed', 'withdrawn', 'cancelled', 'not_applicable'];

function observationAction(db, context, clientId, request, audit) {
  const row = db.prepare('SELECT id, status FROM paf_observations WHERE id = ? AND client_id = ?').get(request.observationId, clientId);
  if (!row) throw new PafError('Observation not found for this client.', 'NOT_FOUND');
  const now = new Date().toISOString();
  const note = typeof request.text === 'string' ? request.text.trim() : '';
  if (note.length > 1000) throw new PafError('The text is too long.', 'INVALID');
  if (request.action === 'observation.respond') {
    if (!note) throw new PafError('Enter the response.', 'INVALID');
    db.prepare('INSERT INTO paf_observation_responses (id, observation_id, response, recorded_by, recorded_at) VALUES (?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), row.id, note, context.userId, now);
    audit.event({ clientId, recordType: 'observation', recordId: row.id, action: 'observation.responded', revised: { response: note } });
  } else if (request.action === 'observation.setStatus') {
    if (!OBSERVATION_STATUSES.includes(request.status)) throw new PafError('Choose a status.', 'INVALID');
    if (!OPEN_STATUSES.includes(request.status) && note.length < 10) throw new PafError('Enter a reason of at least 10 characters.', 'INVALID');
    db.prepare('UPDATE paf_observations SET status = ?, row_version = row_version + 1 WHERE id = ?').run(request.status, row.id);
    audit.event({ clientId, recordType: 'observation', recordId: row.id, action: 'observation.status_changed',
      previous: { status: row.status }, revised: { status: request.status }, reason: note || null });
  } else {
    const done = db.prepare(`UPDATE paf_observation_engagements SET consideration = 'considered', note = ?, considered_by = ?, considered_at = ?
      WHERE observation_id = ? AND engagement_id = ?`).run(note || null, context.userId, now, row.id, request.engagementId);
    if (Number(done.changes) !== 1) throw new PafError('The observation is not carried to that engagement.', 'NOT_FOUND');
    audit.event({ clientId, engagementId: request.engagementId, recordType: 'observation', recordId: row.id, action: 'observation.considered', revised: { note } });
  }
  return { saved: true };
}

const startYear = (financialYear) => Number(/\d{4}/.exec(String(financialYear))?.[0] ?? 0);

// Idempotent carry-forward (OD-06): each open observation gets one association with every
// other engagement created on or after it whose year is not earlier than its origin year.
function carryForward(db, clientId) {
  const observations = db.prepare(`SELECT o.id, o.created_at AS createdAt, o.source_engagement_id AS sourceId, e.financial_year AS originYear
    FROM paf_observations o LEFT JOIN engagements e ON e.id = o.source_engagement_id
    WHERE o.client_id = ? AND o.status IN ('open', 'awaiting_response', 'under_consideration')`).all(clientId);
  if (observations.length === 0) return;
  const engagements = db.prepare('SELECT * FROM engagements WHERE client_id = ?').all(clientId);
  const insert = db.prepare('INSERT OR IGNORE INTO paf_observation_engagements (observation_id, engagement_id, created_at) VALUES (?, ?, ?)');
  for (const observation of observations) {
    for (const engagement of engagements) {
      if (engagement.id === observation.sourceId || engagement.deleted_at) continue;
      if (String(engagement.created_at ?? '').slice(0, 10) < observation.createdAt.slice(0, 10)) continue;
      if (observation.originYear && startYear(engagement.financial_year) < startYear(observation.originYear)) continue;
      insert.run(observation.id, engagement.id, new Date().toISOString());
    }
  }
}

// ---- ownership ----------------------------------------------------------

const covers = (from, until, on) => from <= on && (!until || on < until);

// Class-wise percentage, four decimals, half-up, integer arithmetic only.
function percentage(held, outstanding) {
  const scaled = (BigInt(held) * 2000000n + BigInt(outstanding)) / (BigInt(outstanding) * 2n);
  return `${scaled / 10000n}.${String(scaled % 10000n).padStart(4, '0')}`;
}

function ownershipAsOf(db, clientId, on) {
  requireValidDate(on, 'Date');
  return db.prepare('SELECT id, name FROM paf_share_classes WHERE client_id = ? ORDER BY name').all(clientId).map((cls) => {
    const capital = db.prepare('SELECT outstanding, effective_from AS f, effective_until AS u FROM paf_share_capital WHERE class_id = ? ORDER BY effective_from DESC')
      .all(cls.id).find((row) => covers(row.f, row.u, on));
    const holders = db.prepare(`SELECT p.subject_id AS subjectId, json_extract(p.attributes_json, '$.name') AS name, d.shares, p.effective_from AS f, p.effective_until AS u
      FROM paf_shareholding_detail d JOIN permanent_file_people p ON p.id = d.person_id WHERE d.class_id = ? AND p.client_id = ?`)
      .all(cls.id, clientId).filter((row) => covers(row.f, row.u, on));
    const held = holders.reduce((sum, row) => sum + BigInt(row.shares), 0n);
    const outstanding = capital ? BigInt(capital.outstanding) : null;
    const warning = !outstanding ? 'Incomplete data' : held > outstanding ? 'Inconsistent data' : null;
    return { classId: cls.id, className: cls.name, outstanding: outstanding === null ? null : String(outstanding), warning,
      holders: holders.map((row) => ({ subjectId: row.subjectId, name: row.name, shares: String(row.shares), percentage: warning ? null : percentage(row.shares, outstanding) })) };
  });
}

function ratioList(db, clientId) {
  const name = db.prepare(`SELECT json_extract(attributes_json, '$.name') AS name FROM permanent_file_people WHERE client_id = ? AND kind = 'partner' AND subject_id = ? LIMIT 1`);
  const share = (num, den) => (num === null ? null : `${num}/${den}`);
  return db.prepare('SELECT id, effective_from AS effectiveFrom, effective_until AS effectiveUntil, state FROM paf_ratio_sets WHERE client_id = ? ORDER BY effective_from DESC')
    .all(clientId).map((set) => ({
      ...set,
      lines: db.prepare('SELECT * FROM paf_ratio_lines WHERE set_id = ?').all(set.id).map((line) => ({
        name: name.get(clientId, line.subject_id)?.name ?? line.subject_id,
        profit: share(line.profit_num, line.profit_den), loss: share(line.loss_num, line.loss_den),
      })),
    }));
}

function totalsOne(lines, num, den) {
  let top = 0n;
  let bottom = 1n;
  for (const line of lines) {
    if (line[num] === null) continue;
    top = top * BigInt(line[den]) + BigInt(line[num]) * bottom;
    bottom *= BigInt(line[den]);
  }
  return top === bottom;
}

// "1/3", "25%" or "12.5%" as an exact fraction.
function fraction(value) {
  const raw = String(value ?? '').replace(/\s/g, '');
  if (!raw) return [null, null];
  const parts = /^(\d{1,9})\/([1-9]\d{0,8})$/.exec(raw);
  if (parts) return [Number(parts[1]), Number(parts[2])];
  const percent = /^(\d{1,3})(?:\.(\d{1,4}))?%$/.exec(raw);
  if (percent) {
    const decimals = percent[2] ?? '';
    return [Number(percent[1] + decimals), 100 * 10 ** decimals.length];
  }
  throw new PafError('Enter each share as a fraction (1/3) or a percentage (25%).', 'INVALID');
}

// A new set closes the previous open one. A complete set needs profit and loss to total exactly 1.
function saveRatioSet(db, context, clientId, request, audit) {
  requireValidDate(request.effectiveFrom, 'Effective from');
  if (!Array.isArray(request.lines) || request.lines.length < 1 || request.lines.length > 100) throw new PafError('Add the partners’ shares.', 'INVALID');
  const lines = request.lines.map((line) => {
    if (!db.prepare("SELECT 1 FROM permanent_file_people WHERE client_id = ? AND kind = 'partner' AND subject_id = ?").get(clientId, line.subjectId)) {
      throw new PafError('Partner not found in this client’s history.', 'NOT_FOUND');
    }
    const [profitNum, profitDen] = fraction(line.profit);
    const [lossNum, lossDen] = fraction(line.loss);
    return { subjectId: line.subjectId, profitNum, profitDen, lossNum, lossDen };
  });
  const state = request.complete === true ? 'complete' : 'draft';
  if (state === 'complete' && (!totalsOne(lines, 'profitNum', 'profitDen') || !totalsOne(lines, 'lossNum', 'lossDen'))) {
    throw new PafError('Profit shares and loss shares must each total exactly 1. Save it as a draft instead.', 'INVALID');
  }
  const versionId = request.versionId || null;
  if (versionId) checkReference(db, clientId, doc(), versionId);
  const id = crypto.randomUUID();
  db.prepare('UPDATE paf_ratio_sets SET effective_until = ? WHERE client_id = ? AND effective_until IS NULL AND effective_from < ?')
    .run(request.effectiveFrom, clientId, request.effectiveFrom);
  try {
    db.prepare('INSERT INTO paf_ratio_sets (id, client_id, effective_from, state, version_id) VALUES (?, ?, ?, ?, ?)').run(id, clientId, request.effectiveFrom, state, versionId);
  } catch (error) {
    if (/UNIQUE/i.test(String(error.message))) throw new PafError('A ratio set already starts on that date.', 'CONFLICT');
    throw error;
  }
  const insert = db.prepare('INSERT INTO paf_ratio_lines (set_id, subject_id, profit_num, profit_den, loss_num, loss_den) VALUES (?, ?, ?, ?, ?, ?)');
  for (const line of lines) insert.run(id, line.subjectId, line.profitNum, line.profitDen, line.lossNum, line.lossDen);
  const snapshot = { id, effectiveFrom: request.effectiveFrom, state, lines };
  audit.event({ clientId, recordType: 'ratioSet', recordId: id, versionId, action: 'ratioSet.created', revised: snapshot });
  audit.revise({ clientId, recordType: 'ratioSet', recordId: id, previous: null, snapshot });
  return { id };
}

// The renderer draws forms from this; it never decides what is accepted.
function schema() {
  return Object.entries(TYPES).map(([name, type]) => ({
    type: name, section: type.section, title: type.title, notice: type.notice ?? null, singleton: type.singleton === true,
    keyedByPerson: Boolean(type.person), sensitive: type.sensitive === true,
    fields: type.fields.map((f) => ({ name: f.name, label: f.label, kind: f.kind, options: f.options, required: f.required === true, to: f.to, initial: f.initial })),
  }));
}

module.exports = {
  OBSERVATION_STATUSES, TYPES, carryForward, listRecords, observationAction, ownershipAsOf, percentage, ratioList,
  renewRegistration, requireType, saveRatioSet, saveRecord, schema, startYear,
};
