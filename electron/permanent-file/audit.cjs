'use strict';

// Audit events and record revisions (PAF step 1.4). Events are appended inside
// the same transaction as the change they describe, so a change that rolls back
// leaves no event and an event that cannot be written stops the change. Each
// event carries the hash of the one before it; verifyChain() finds an edit,
// removal or insertion made with the database file open (the triggers only stop
// the application). The user always comes from the session, never the request.

const crypto = require('node:crypto');

const MAX_JSON = 64 * 1024;

function toJson(value) {
  if (value === undefined || value === null) return null;
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text, 'utf8') > MAX_JSON) return JSON.stringify({ truncated: true, bytes: Buffer.byteLength(text, 'utf8') });
  return text;
}

function eventHash(fields, prevHash) {
  return crypto.createHash('sha256').update(JSON.stringify([...fields, prevHash])).digest('hex');
}

function fieldsOf(row) {
  return [row.id, row.client_id, row.engagement_id, row.record_type, row.record_id, row.version_id, row.action,
    row.previous_json, row.revised_json, row.reason, row.user_id, row.occurred_at, row.result, row.correlation_id, row.sensitive];
}

function appendEvent(db, input) {
  if (typeof input.userId !== 'string' || !input.userId) throw new TypeError('An audit event needs the signed-in user.');
  if (typeof input.action !== 'string' || !input.action || typeof input.recordType !== 'string' || !input.recordType) {
    throw new TypeError('An audit event needs a record type and an action.');
  }
  const reason = input.reason ?? null;
  if (reason !== null && (typeof reason !== 'string' || reason.length > 1000)) throw new TypeError('Invalid reason.');
  const last = db.prepare('SELECT hash FROM paf_audit_events ORDER BY seq DESC LIMIT 1').get();
  const row = {
    id: crypto.randomUUID(), client_id: input.clientId ?? null, engagement_id: input.engagementId ?? null,
    record_type: input.recordType, record_id: input.recordId ?? null, version_id: input.versionId ?? null, action: input.action,
    previous_json: toJson(input.previous), revised_json: toJson(input.revised), reason, user_id: input.userId,
    occurred_at: new Date().toISOString(), result: input.result ?? 'success', correlation_id: input.correlationId,
    sensitive: input.sensitive ? 1 : 0,
  };
  const prevHash = last ? last.hash : null;
  const hash = eventHash(fieldsOf(row), prevHash);
  db.prepare(`INSERT INTO paf_audit_events (id, client_id, engagement_id, record_type, record_id, version_id, action,
    previous_json, revised_json, reason, user_id, occurred_at, result, correlation_id, sensitive, prev_hash, hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.client_id, row.engagement_id, row.record_type, row.record_id, row.version_id, row.action,
      row.previous_json, row.revised_json, row.reason, row.user_id, row.occurred_at, row.result, row.correlation_id,
      row.sensitive, prevHash, hash);
  return row.id;
}

// Appends the next immutable revision of a record. When the record has none yet
// (a row that existed before revisions) and its earlier state is given, that
// state is stored first as revision 1, so the change is visible from the start.
function appendRevision(db, { clientId, recordType, recordId, previous, snapshot, userId }) {
  const insert = (no, value, note) => {
    const json = JSON.stringify(note ? { ...value, _note: note } : value);
    db.prepare(`INSERT INTO paf_record_revisions (id, client_id, record_type, record_id, revision_no, snapshot_json, sha256, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(crypto.randomUUID(), clientId, recordType, recordId, no, json, crypto.createHash('sha256').update(json).digest('hex'), userId, new Date().toISOString());
  };
  let last = db.prepare('SELECT MAX(revision_no) AS n FROM paf_record_revisions WHERE record_type = ? AND record_id = ?').get(recordType, recordId).n ?? 0;
  if (last === 0 && previous) {
    insert(1, previous, 'state before the first recorded revision (existing record; original author and date not captured)');
    last = 1;
  }
  insert(last + 1, snapshot, null);
  return last + 1;
}

// One audit handle per request: the user and a correlation id are fixed here.
function createAudit(db, { userId, correlationId = crypto.randomUUID() }) {
  return {
    correlationId,
    event: (input) => appendEvent(db, { ...input, userId, correlationId }),
    revise: (input) => appendRevision(db, { ...input, userId }),
  };
}

// A refusal is recorded on its own; if even that cannot be written the refusal stands.
function recordDenied(db, { userId, clientId, action, correlationId = crypto.randomUUID(), reason }) {
  try {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'paf_audit_events'").get();
    if (!exists || typeof userId !== 'string' || !userId) return;
    db.exec('BEGIN IMMEDIATE');
    try {
      appendEvent(db, { userId, correlationId, clientId: typeof clientId === 'string' && clientId.length <= 100 ? clientId : null,
        recordType: 'request', action: `${String(action).slice(0, 60)}.denied`, result: 'denied', reason: reason ?? null });
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } catch {
    // Nothing to do: the request was already refused.
  }
}

function verifyChain(db) {
  let previous = null;
  let checked = 0;
  for (const row of db.prepare('SELECT * FROM paf_audit_events ORDER BY seq').iterate()) {
    if (row.prev_hash !== previous || row.hash !== eventHash(fieldsOf(row), row.prev_hash)) {
      return { ok: false, checked, brokenAtSeq: Number(row.seq) };
    }
    previous = row.hash;
    checked += 1;
  }
  return { ok: true, checked, brokenAtSeq: null };
}

function listEvents(db, { clientId, recordType, limit = 50, offset = 0 }) {
  const bounded = Math.min(Math.max(Number.isInteger(limit) ? limit : 50, 1), 200);
  const skip = Math.max(Number.isInteger(offset) ? offset : 0, 0);
  const rows = db.prepare(`
    SELECT seq, id, record_type AS recordType, record_id AS recordId, version_id AS versionId, action,
           previous_json AS previousJson, revised_json AS revisedJson, reason, user_id AS userId,
           occurred_at AS occurredAt, result, correlation_id AS correlationId
    FROM paf_audit_events
    WHERE client_id = ? AND sensitive = 0 AND (? IS NULL OR record_type = ?)
    ORDER BY seq DESC LIMIT ? OFFSET ?`).all(clientId, recordType ?? null, recordType ?? null, bounded, skip);
  return rows.map(({ previousJson, revisedJson, ...row }) => ({
    ...row,
    previous: previousJson ? JSON.parse(previousJson) : null,
    revised: revisedJson ? JSON.parse(revisedJson) : null,
  }));
}

module.exports = { appendEvent, appendRevision, createAudit, listEvents, recordDenied, verifyChain };
