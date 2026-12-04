'use strict';

// Retention and legal holds (PAF step 2.2). The period is a DRAFT until a named domain
// reviewer confirms it (OD-17), and disposal stays switched off: nothing here removes a file.

const crypto = require('node:crypto');
const { PafError } = require('./guard.cjs');
const { requireValidDate } = require('./domain.cjs');

const DRAFT_NOTE = 'Draft retention period (7 years from the later report date). Not confirmed by a reviewer.';
const DISPOSAL_OFF = 'Disposal is switched off until a reviewer confirms the retention periods.';
const now = () => new Date().toISOString();
const today = () => now().slice(0, 10);
const reasonOf = (value) => {
  if (typeof value !== 'string' || value.trim().length < 10 || value.length > 1000) throw new PafError('Enter a reason of at least 10 characters.', 'INVALID');
  return value.trim();
};

// 29 February maps to 1 March, the later date (OD-14).
function addYears(date, years) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y + years, m - 1, d)).toISOString().slice(0, 10);
}

function requireDocument(db, clientId, documentId) {
  if (!db.prepare('SELECT 1 FROM permanent_file_documents WHERE id = ? AND client_id = ?').get(documentId, clientId)) {
    throw new PafError('Document not found for this client.', 'NOT_FOUND');
  }
}

// A hold with no listed documents covers the whole client.
function holdCount(db, clientId, documentId) {
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM paf_legal_holds h WHERE h.client_id = ? AND h.released_on IS NULL AND (
      NOT EXISTS (SELECT 1 FROM paf_legal_hold_items i WHERE i.hold_id = h.id)
      OR EXISTS (SELECT 1 FROM paf_legal_hold_items i WHERE i.hold_id = h.id AND i.document_id = ?))`).get(clientId, documentId).n);
}

function status(db, clientId, documentId) {
  requireDocument(db, clientId, documentId);
  const relied = db.prepare('SELECT DISTINCT engagement_id AS engagementId FROM paf_engagement_evidence WHERE document_id = ?').all(documentId);
  let undetermined = Number(db.prepare("SELECT COUNT(*) AS n FROM paf_legacy_links WHERE document_id = ? AND status = 'unresolved'").get(documentId).n) > 0;
  let retainUntil = null;
  for (const { engagementId } of relied) {
    const assembly = db.prepare('SELECT report_date AS r, group_report_date AS g FROM paf_engagement_assembly WHERE engagement_id = ?').get(engagementId);
    if (!assembly?.r) { undetermined = true; continue; }
    const until = addYears(assembly.g && assembly.g > assembly.r ? assembly.g : assembly.r, 7);
    if (!retainUntil || until > retainUntil) retainUntil = until;
  }
  const extended = db.prepare('SELECT MAX(retain_until) AS u FROM paf_retention_extensions WHERE client_id = ? AND (document_id = ? OR document_id IS NULL)')
    .get(clientId, documentId).u;
  if (extended && (!retainUntil || extended > retainUntil)) retainUntil = extended;
  const holds = holdCount(db, clientId, documentId);
  const blockers = [];
  if (relied.length) blockers.push('Relied upon by an engagement');
  if (undetermined) blockers.push('Retention date cannot be determined');
  else if (retainUntil && retainUntil >= today()) blockers.push(`Retain until ${retainUntil}`);
  if (holds) blockers.push('Under legal hold');
  blockers.push(DISPOSAL_OFF);
  return { documentId, retainUntil: undetermined ? null : retainUntil, undetermined, holds, eligible: false, blockers };
}

function overview(db, clientId) {
  return {
    note: DRAFT_NOTE,
    disposalNote: DISPOSAL_OFF,
    documents: db.prepare('SELECT id, name FROM permanent_file_documents WHERE client_id = ? ORDER BY name').all(clientId)
      .map((d) => ({ ...status(db, clientId, d.id), name: d.name })),
    holds: db.prepare(`SELECT id, reason, imposed_on AS imposedOn, released_on AS releasedOn, release_reason AS releaseReason
      FROM paf_legal_holds WHERE client_id = ? ORDER BY rowid DESC`).all(clientId),
  };
}

function extend(db, context, clientId, request, audit) {
  requireValidDate(request.retainUntil, 'Retain until');
  const documentId = request.documentId || null;
  if (documentId) {
    const current = status(db, clientId, documentId).retainUntil;
    if (current && request.retainUntil <= current) throw new PafError('An extension must be later than the present date.', 'INVALID');
  }
  const reason = reasonOf(request.reason);
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO paf_retention_extensions (id, client_id, document_id, retain_until, reason, approved_by, approved_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, clientId, documentId, request.retainUntil, reason, context.userId, now());
  audit.event({ clientId, recordType: 'retention', recordId: id, action: 'retention.extended', revised: { documentId, retainUntil: request.retainUntil }, reason });
  return { id };
}

function imposeHold(db, context, clientId, request, audit) {
  const reason = reasonOf(request.reason);
  const documentIds = Array.isArray(request.documentIds) ? [...new Set(request.documentIds)] : [];
  documentIds.forEach((documentId) => requireDocument(db, clientId, documentId));
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO paf_legal_holds (id, client_id, reason, imposed_on, imposed_by) VALUES (?, ?, ?, ?, ?)').run(id, clientId, reason, today(), context.userId);
  for (const documentId of documentIds) db.prepare('INSERT INTO paf_legal_hold_items (hold_id, document_id) VALUES (?, ?)').run(id, documentId);
  audit.event({ clientId, recordType: 'legal_hold', recordId: id, action: 'hold.imposed', revised: { documentIds }, reason });
  return { id };
}

// Release needs a second person (OD-05).
function releaseHold(db, context, clientId, request, audit) {
  const hold = db.prepare('SELECT id, imposed_by AS imposedBy, released_on AS releasedOn FROM paf_legal_holds WHERE id = ? AND client_id = ?').get(request.holdId, clientId);
  if (!hold) throw new PafError('Hold not found for this client.', 'NOT_FOUND');
  if (hold.releasedOn) throw new PafError('The hold is already released.', 'CONFLICT');
  if (hold.imposedBy === context.userId) throw new PafError('The person who imposed a hold cannot release it.', 'DENIED');
  const reason = reasonOf(request.reason);
  db.prepare('UPDATE paf_legal_holds SET released_on = ?, released_by = ?, release_reason = ? WHERE id = ?').run(today(), context.userId, reason, hold.id);
  audit.event({ clientId, recordType: 'legal_hold', recordId: hold.id, action: 'hold.released', reason });
  return { released: true };
}

module.exports = { DISPOSAL_OFF, DRAFT_NOTE, addYears, extend, imposeHold, overview, releaseHold, status };
