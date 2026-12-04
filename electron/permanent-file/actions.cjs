'use strict';

// Routes the actions of PAF steps 2.1 to 4: capability check first, then one transaction
// per change. Called by ipc.cjs after client access and migrations.

const { PafError, requireCapability } = require('./guard.cjs');
const registers = require('./registers.cjs');
const review = require('./review.cjs');
const retention = require('./retention.cjs');
const dashboard = require('./dashboard.cjs');

const can = (db, context, clientId, capability) => {
  try {
    requireCapability(db, context, capability, clientId);
    return true;
  } catch (error) {
    if (error instanceof PafError) return false;
    throw error;
  }
};

const restricted = (db, documentId) => db.prepare('SELECT sensitivity FROM paf_document_flags WHERE document_id = ?').get(documentId)?.sensitivity === 'restricted';

// action -> [capability, handler(db, context, clientId, request, audit)]
const WRITES = {
  'requirement.setApplicability': ['edit', dashboard.setApplicability],
  'requirement.linkDocument': ['edit', dashboard.linkDocument],
  'registration.renew': ['edit', registers.renewRegistration],
  'ratio.save': ['edit', registers.saveRatioSet],
  'observation.respond': ['edit', registers.observationAction],
  'observation.setStatus': ['edit', registers.observationAction],
  'observation.considerForEngagement': ['edit', registers.observationAction],
  'verification.record': ['verify', review.recordVerification],
  'review.submit': ['create', review.submit],
  'review.resubmit': ['create', review.transition],
  'review.start': ['review', review.transition],
  'review.requestChanges': ['review', review.transition],
  'review.complete': ['review', review.transition],
  'review.reopen': ['reopen', review.transition],
  'query.raise': ['review', review.query],
  'query.respond': ['edit', review.query],
  'query.resolve': ['review', review.query],
  'query.reopen': ['review', review.query],
  'retention.extend': ['approve', retention.extend],
  'hold.impose': ['legal_hold', retention.imposeHold],
  'hold.release': ['legal_hold', retention.releaseHold],
};

function classify(db, context, clientId, request, audit) {
  const document = db.prepare('SELECT id FROM permanent_file_documents WHERE id = ? AND client_id = ?').get(request.documentId, clientId);
  if (!document) throw new PafError('Document not found for this client.', 'NOT_FOUND');
  if (!['unclassified', 'normal', 'restricted'].includes(request.sensitivity)) throw new PafError('Choose a classification.', 'INVALID');
  const reason = typeof request.reason === 'string' ? request.reason.trim().slice(0, 1000) || null : null;
  const before = db.prepare('SELECT sensitivity FROM paf_document_flags WHERE document_id = ?').get(document.id)?.sensitivity ?? 'unclassified';
  db.prepare(`INSERT INTO paf_document_flags (document_id, sensitivity, reason, set_by, set_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(document_id) DO UPDATE SET sensitivity = excluded.sensitivity, reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at`)
    .run(document.id, request.sensitivity, reason, context.userId, new Date().toISOString());
  audit.event({ clientId, recordType: 'document', recordId: document.id, action: 'document.classified',
    previous: { sensitivity: before }, revised: { sensitivity: request.sensitivity }, reason });
  return { saved: true };
}
WRITES['classify.document'] = ['sensitive', classify];

// A second client with the same PAN needs an approved exception (OD-05, OD-12).
function approvePanException(db, context, clientId, request, audit) {
  const value = String(request.value ?? '').trim().toUpperCase();
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(value)) throw new PafError('Enter a valid PAN.', 'INVALID');
  const reason = String(request.reason ?? '').trim();
  if (reason.length < 10 || reason.length > 1000) throw new PafError('Enter a reason of at least 10 characters.', 'INVALID');
  db.prepare("INSERT INTO paf_identifier_exceptions (id, client_id, identifier, value, reason, approved_by, approved_at) VALUES (lower(hex(randomblob(16))), ?, 'PAN', ?, ?, ?, ?)")
    .run(clientId, value, reason, context.userId, new Date().toISOString());
  audit.event({ clientId, recordType: 'client', recordId: clientId, action: 'pan.exception_approved', reason, sensitive: true });
  return { saved: true };
}
WRITES['pan.exception.approve'] = ['approve', approvePanException];

// Refuses a changed PAN that another client already holds, unless someone else approved an exception.
function checkDuplicatePan(db, context, clientId, pan) {
  const value = String(pan ?? '').trim().toUpperCase();
  if (!value) return;
  const current = db.prepare('SELECT pan FROM clients WHERE id = ?').get(clientId);
  if (String(current?.pan ?? '').trim().toUpperCase() === value) return;
  if (!db.prepare('SELECT 1 FROM clients WHERE id <> ? AND upper(trim(pan)) = ?').get(clientId, value)) return;
  const exception = db.prepare('SELECT 1 FROM paf_identifier_exceptions WHERE client_id = ? AND value = ? AND revoked_at IS NULL AND approved_by <> ?')
    .get(clientId, value, context.userId);
  if (!exception) throw new PafError('This PAN is already recorded for another client. Someone with approval rights must record an exception first (Review and security).', 'CONFLICT');
}

// Returns the data for a new action, or undefined when the action is not one of these.
function handleAction({ db, context, clientId, request, audit, storageRoot, inTransaction }) {
  const { action } = request;
  const need = (capability) => requireCapability(db, context, capability, clientId);
  const has = (capability) => can(db, context, clientId, capability);

  if (Object.hasOwn(WRITES, action)) {
    const [capability, handler] = WRITES[action];
    need(capability);
    return inTransaction(db, () => handler(db, context, clientId, request, audit));
  }
  if (action === 'record.save') {
    const type = registers.requireType(request.recordType);
    need(request.id ? 'edit' : 'create');
    if (type.sensitive) need('sensitive');
    return inTransaction(db, () => registers.saveRecord(db, context, clientId, request, audit));
  }
  if (action === 'record.list') {
    need('view');
    if (registers.requireType(request.recordType).sensitive) need('sensitive');
    if (request.recordType === 'observation') inTransaction(db, () => registers.carryForward(db, clientId));
    return { records: registers.listRecords(db, clientId, request.recordType) };
  }
  if (action === 'record.schema') {
    need('view');
    const choices = {
      version: db.prepare(`SELECT v.id, d.name || ' (version ' || v.version || ')' AS label, d.id AS documentId FROM permanent_file_versions v
        JOIN permanent_file_documents d ON d.id = v.document_id WHERE d.client_id = ? ORDER BY d.name, v.version DESC`).all(clientId)
        .filter((row) => has('sensitive') || !restricted(db, row.documentId)).map(({ id, label }) => ({ id, label })),
      engagement: db.prepare("SELECT id, name || ' ' || financial_year AS label FROM engagements WHERE client_id = ? ORDER BY financial_year DESC").all(clientId),
      shareClass: db.prepare('SELECT id, name AS label FROM paf_share_classes WHERE client_id = ? ORDER BY name').all(clientId),
      property: db.prepare('SELECT id, description AS label FROM paf_properties WHERE client_id = ? ORDER BY description').all(clientId),
      auditReport: db.prepare("SELECT id, type || ' ' || financial_year AS label FROM paf_audit_reports WHERE client_id = ? ORDER BY financial_year DESC").all(clientId),
    };
    for (const kind of ['shareholder', 'director', 'partner', 'kmp']) {
      choices[`person:${kind}`] = db.prepare(`SELECT id, subject_id AS subjectId, json_extract(attributes_json, '$.name') || ' (from ' || effective_from || ')' AS label
        FROM permanent_file_people WHERE client_id = ? AND kind = ? ORDER BY effective_from DESC`).all(clientId, kind);
    }
    if (has('configure')) {
      choices.user = db.prepare('SELECT * FROM profiles WHERE is_hidden = 0 AND is_active = 1').all()
        .map((row) => ({ id: row.user_id, label: row.full_name || row.email || row.user_id }));
    }
    const sensitive = has('sensitive');
    return {
      types: registers.schema().filter((type) => sensitive || !type.sensitive), choices,
      observationStatuses: registers.OBSERVATION_STATUSES,
      rights: Object.fromEntries(['create', 'edit', 'verify', 'review', 'approve', 'reopen', 'sensitive', 'legal_hold', 'configure', 'audit_view', 'assemble'].map((c) => [c, has(c)])),
    };
  }
  if (action === 'ownership.asOf') {
    need('view');
    need('sensitive');
    return { classes: registers.ownershipAsOf(db, clientId, request.date) };
  }
  if (action === 'ratio.list') {
    need('view');
    return { sets: registers.ratioList(db, clientId) };
  }
  if (action === 'dashboard.client') {
    need('view');
    return dashboard.clientDashboard(db, context, clientId, request, storageRoot, { sensitive: has('sensitive'), auditView: has('audit_view') });
  }
  if (action === 'dashboard.portfolio') {
    need('view');
    return { clients: dashboard.portfolio(db, context, request, storageRoot) };
  }
  if (action === 'requirement.list') {
    need('view');
    return { items: dashboard.requirements(db, clientId, request.financialYear, storageRoot, { showRestricted: has('sensitive') }) };
  }
  if (action === 'review.list') {
    need('view');
    return { reviews: review.listReviews(db, clientId) };
  }
  if (action === 'retention.overview') {
    need('view');
    const data = retention.overview(db, clientId);
    if (!has('sensitive')) data.documents = data.documents.filter((d) => !restricted(db, d.documentId));
    return data;
  }
  return undefined;
}

module.exports = { can, checkDuplicatePan, handleAction, restricted };
