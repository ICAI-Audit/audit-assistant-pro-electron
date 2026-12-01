'use strict';

// Version-specific engagement evidence, legacy link reconciliation and the
// assembly record (PAF step 1.5). Everything here runs inside a transaction
// the caller opens, with the audit handle of the request; capabilities are
// checked by the caller (guard.cjs). The database triggers repeat the
// assembly lock, so a caller that forgets a check still cannot change an
// assembled file.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PafError } = require('./guard.cjs');
const { requirePastOrToday, requireValidDate } = require('./domain.cjs');

const LOCKED = 'Locked: this file is assembled. Add an amendment.';
const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ASSEMBLY_NOTE = 'An assembly record is administrative. It freezes this Permanent File\'s evidence for the engagement and implies no new audit procedure. It does not lock any other part of the application.';

function requireId(value, label) {
  if (typeof value !== 'string' || !value || value.length > 100) throw new PafError(`${label} is required.`, 'INVALID');
  return value;
}

function requireReason(value, minimum = 10) {
  if (typeof value !== 'string' || value.trim().length < minimum || value.length > 1000) {
    throw new PafError(`Enter a reason of at least ${minimum} characters.`, 'INVALID');
  }
  return value.trim();
}

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function engagementOf(db, engagementId, clientId) {
  const row = db.prepare('SELECT id FROM engagements WHERE id = ? AND client_id = ?').get(requireId(engagementId, 'Engagement'), clientId);
  if (!row) throw new PafError('Engagement not found for this client.', 'NOT_FOUND');
}

function isAssembled(db, engagementId) {
  return Boolean(db.prepare('SELECT 1 FROM paf_engagement_assembly WHERE engagement_id = ? AND assembled_on IS NOT NULL').get(engagementId));
}

// Engagement-specific actions need assignment to that engagement, except a
// Partner on a client already assigned to them (security matrix, scope rule).
function requireEngagementAccess(db, context, engagementId) {
  const roles = context.roles ? [...context.roles] : [];
  if (roles.includes('partner')) return;
  if (!db.prepare('SELECT 1 FROM engagement_assignments WHERE engagement_id = ? AND user_id = ?').get(engagementId, context.userId)) {
    throw new PafError('Permanent-file access denied.', 'DENIED');
  }
}

function versionOf(db, clientId, versionId) {
  const row = db.prepare(`SELECT v.id, v.document_id AS documentId FROM permanent_file_versions v
    JOIN permanent_file_documents d ON d.id = v.document_id WHERE v.id = ? AND d.client_id = ?`).get(requireId(versionId, 'Version'), clientId);
  if (!row) throw new PafError('Document version not found for this client.', 'NOT_FOUND');
  return row;
}

function revisionOf(db, clientId, revisionId) {
  const row = db.prepare('SELECT id FROM paf_record_revisions WHERE id = ? AND client_id = ?').get(requireId(revisionId, 'Revision'), clientId);
  if (!row) throw new PafError('Record revision not found for this client.', 'NOT_FOUND');
  return row;
}

// Effective rows: an amendment row that supersedes another makes that one superseded.
const EFFECTIVE_STATUS = `CASE WHEN e.status = 'unlinked' THEN 'unlinked'
  WHEN EXISTS (SELECT 1 FROM paf_engagement_evidence s WHERE s.supersedes_id = e.id) THEN 'superseded' ELSE e.status END`;

function insertEvidence(db, context, clientId, row) {
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO paf_engagement_evidence (id, client_id, engagement_id, document_id, version_id, revision_id, status,
    supersedes_id, after_assembly, reason, linked_by, linked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, clientId, row.engagementId, row.documentId ?? null, row.versionId ?? null, row.revisionId ?? null, row.status ?? 'active',
      row.supersedesId ?? null, row.afterAssembly ? 1 : 0, row.reason ?? null, context.userId, new Date().toISOString());
  return id;
}

function target(db, clientId, request) {
  const hasVersion = request.versionId !== undefined && request.versionId !== null;
  const hasRevision = request.revisionId !== undefined && request.revisionId !== null;
  if (hasVersion === hasRevision) throw new PafError('Name exactly one version or one record revision.', 'INVALID');
  if (hasVersion) {
    const v = versionOf(db, clientId, request.versionId);
    return { versionId: v.id, documentId: v.documentId };
  }
  return { revisionId: revisionOf(db, clientId, request.revisionId).id };
}

// Links one exact version (or record revision) to an engagement. Idempotent for
// a link that is already active. Refused once the engagement's file is assembled.
function linkEvidence(db, context, clientId, request, audit) {
  engagementOf(db, request.engagementId, clientId);
  requireEngagementAccess(db, context, request.engagementId);
  if (isAssembled(db, request.engagementId)) throw new PafError(LOCKED, 'LOCKED');
  const t = target(db, clientId, request);
  const existing = db.prepare(`SELECT id FROM paf_engagement_evidence WHERE engagement_id = ? AND status = 'active' AND after_assembly = 0
    AND ((? IS NOT NULL AND version_id = ?) OR (? IS NOT NULL AND revision_id = ?))`)
    .get(request.engagementId, t.versionId ?? null, t.versionId ?? null, t.revisionId ?? null, t.revisionId ?? null);
  if (existing) return { evidenceId: existing.id, created: false };
  const reason = request.reason ? requireReason(request.reason, 1) : null;
  const evidenceId = insertEvidence(db, context, clientId, { ...t, engagementId: request.engagementId, reason });
  audit.event({ clientId, engagementId: request.engagementId, recordType: 'evidence', recordId: evidenceId, versionId: t.versionId ?? null,
    action: 'evidence.linked', revised: { ...t, engagementId: request.engagementId }, reason });
  return { evidenceId, created: true };
}

function unlinkEvidence(db, context, clientId, request, audit) {
  const row = db.prepare('SELECT * FROM paf_engagement_evidence WHERE id = ? AND client_id = ?').get(requireId(request.evidenceId, 'Evidence'), clientId);
  if (!row) throw new PafError('Evidence link not found for this client.', 'NOT_FOUND');
  requireEngagementAccess(db, context, row.engagement_id);
  if (isAssembled(db, row.engagement_id)) throw new PafError(LOCKED, 'LOCKED');
  if (row.status !== 'active') throw new PafError('The link is not active.', 'CONFLICT');
  const reason = requireReason(request.reason);
  db.prepare("UPDATE paf_engagement_evidence SET status = 'unlinked' WHERE id = ?").run(row.id);
  audit.event({ clientId, engagementId: row.engagement_id, recordType: 'evidence', recordId: row.id, versionId: row.version_id,
    action: 'evidence.unlinked', previous: { status: 'active' }, revised: { status: 'unlinked' }, reason });
  return { unlinked: true };
}

// After assembly: a new row with a reason. The original is never edited; a
// withdrawal or replacement row points at it through supersedes_id.
function amendEvidence(db, context, clientId, request, audit) {
  engagementOf(db, request.engagementId, clientId);
  if (!isAssembled(db, request.engagementId)) throw new PafError('The file is not assembled; link or unlink the evidence directly.', 'CONFLICT');
  const reason = requireReason(request.reason);
  const kind = request.kind;
  if (!['add', 'withdraw', 'replace'].includes(kind)) throw new PafError('Choose add, withdraw or replace.', 'INVALID');
  let supersedes = null;
  if (kind !== 'add') {
    supersedes = db.prepare('SELECT * FROM paf_engagement_evidence WHERE id = ? AND client_id = ? AND engagement_id = ?')
      .get(requireId(request.evidenceId, 'Evidence'), clientId, request.engagementId);
    if (!supersedes) throw new PafError('Evidence link not found for this engagement.', 'NOT_FOUND');
    const effective = db.prepare(`SELECT ${EFFECTIVE_STATUS} AS s FROM paf_engagement_evidence e WHERE e.id = ?`).get(supersedes.id).s;
    if (effective !== 'active') throw new PafError('Only a link that is still in force can be withdrawn or replaced.', 'CONFLICT');
  }
  const base = { engagementId: request.engagementId, afterAssembly: true, reason };
  let rowInput;
  if (kind === 'withdraw') {
    rowInput = { ...base, status: 'unlinked', supersedesId: supersedes.id, documentId: supersedes.document_id, versionId: supersedes.version_id, revisionId: supersedes.revision_id };
  } else {
    rowInput = { ...base, status: 'active', supersedesId: supersedes ? supersedes.id : null, ...target(db, clientId, request) };
  }
  const evidenceId = insertEvidence(db, context, clientId, rowInput);
  audit.event({ clientId, engagementId: request.engagementId, recordType: 'evidence', recordId: evidenceId, versionId: rowInput.versionId ?? null,
    action: 'evidence.amended', previous: supersedes ? { evidenceId: supersedes.id, versionId: supersedes.version_id } : null,
    revised: { kind, versionId: rowInput.versionId ?? null, revisionId: rowInput.revisionId ?? null }, reason });
  return { evidenceId, awaitingReview: true };
}

// The review of an amendment is recorded by the reviewer when they act, never
// pre-filled, and never by the person who made the amendment.
function reviewAmendment(db, context, clientId, request, audit) {
  const row = db.prepare('SELECT * FROM paf_engagement_evidence WHERE id = ? AND client_id = ? AND after_assembly = 1')
    .get(requireId(request.evidenceId, 'Amendment'), clientId);
  if (!row) throw new PafError('Amendment not found for this client.', 'NOT_FOUND');
  if (row.linked_by === context.userId) throw new PafError('The person who made an amendment cannot review it.', 'DENIED');
  if (!['accepted', 'not_accepted'].includes(request.outcome)) throw new PafError('Choose accepted or not accepted.', 'INVALID');
  const comments = request.comments ? requireReason(request.comments, 1) : null;
  const id = crypto.randomUUID();
  try {
    db.prepare(`INSERT INTO paf_amendment_reviews (id, evidence_id, reviewer_id, reviewed_on, outcome, comments, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, row.id, context.userId, today(), request.outcome, comments, new Date().toISOString());
  } catch (error) {
    if (/UNIQUE/i.test(String(error.message))) throw new PafError('You have already reviewed this amendment.', 'CONFLICT');
    throw error;
  }
  audit.event({ clientId, engagementId: row.engagement_id, recordType: 'evidence', recordId: row.id, versionId: row.version_id,
    action: 'evidence.amendment_reviewed', revised: { outcome: request.outcome }, reason: comments });
  return { reviewId: id };
}

function versionIntegrity(root, row) {
  if (!row.storageKey || !KEY_PATTERN.test(row.storageKey)) return 'unreadable';
  const file = path.join(root, row.storageKey);
  if (!fs.existsSync(file)) return 'missing';
  try {
    const bytes = fs.readFileSync(file);
    if (bytes.length !== row.sizeBytes) return 'mismatch';
    return crypto.createHash('sha256').update(bytes).digest('hex') === row.sha256 ? 'ok' : 'mismatch';
  } catch {
    return 'unreadable';
  }
}

// The evidence of one engagement or one version, with each version's file
// checked against its recorded size and SHA-256 (TC-EVD-06).
function listEvidence(db, clientId, request, storageRoot) {
  if (request.engagementId) engagementOf(db, request.engagementId, clientId);
  const rows = db.prepare(`
    SELECT e.id, e.engagement_id AS engagementId, e.document_id AS documentId, e.version_id AS versionId, e.revision_id AS revisionId,
           ${EFFECTIVE_STATUS} AS status, e.supersedes_id AS supersedesId, e.after_assembly AS afterAssembly, e.reason,
           e.linked_by AS linkedBy, e.linked_at AS linkedAt,
           v.version, v.file_name AS fileName, v.storage_key AS storageKey, v.size_bytes AS sizeBytes, v.sha256
    FROM paf_engagement_evidence e
    LEFT JOIN permanent_file_versions v ON v.id = e.version_id
    WHERE e.client_id = ? AND (? IS NULL OR e.engagement_id = ?) AND (? IS NULL OR e.version_id = ?)
    ORDER BY e.linked_at, e.id LIMIT 500`)
    .all(clientId, request.engagementId ?? null, request.engagementId ?? null, request.versionId ?? null, request.versionId ?? null);
  const reviews = db.prepare('SELECT evidence_id AS evidenceId, reviewer_id AS reviewerId, reviewed_on AS reviewedOn, outcome FROM paf_amendment_reviews');
  const reviewRows = reviews.all();
  return rows.map(({ storageKey, sizeBytes, sha256, ...row }) => ({
    ...row,
    afterAssembly: row.afterAssembly === 1,
    integrity: row.versionId ? versionIntegrity(storageRoot, { storageKey, sizeBytes, sha256 }) : null,
    reviews: row.afterAssembly === 1 ? reviewRows.filter((r) => r.evidenceId === row.id) : [],
  }));
}

function activeEngagementIds(db, versionId) {
  return db.prepare(`SELECT DISTINCT e.engagement_id AS id FROM paf_engagement_evidence e
    WHERE e.version_id = ? AND ${EFFECTIVE_STATUS} = 'active' ORDER BY e.engagement_id`).all(versionId).map((row) => row.id);
}

// ---- legacy links -------------------------------------------------------

function listLegacy(db, clientId, request = {}) {
  const rows = db.prepare(`
    SELECT l.document_id AS documentId, l.engagement_id AS engagementId, l.status, l.evidence_id AS evidenceId, l.reason,
           l.resolved_by AS resolvedBy, l.resolved_at AS resolvedAt, d.name AS documentName, d.client_id AS documentClientId,
           e.client_id AS engagementClientId,
           (SELECT COUNT(*) FROM permanent_file_versions v WHERE v.document_id = d.id) AS versionCount,
           (SELECT v.id FROM permanent_file_versions v WHERE v.document_id = d.id ORDER BY v.version LIMIT 1) AS onlyVersionId
    FROM paf_legacy_links l
    JOIN permanent_file_documents d ON d.id = l.document_id
    JOIN engagements e ON e.id = l.engagement_id
    WHERE d.client_id = ? AND (? IS NULL OR l.engagement_id = ?)
    ORDER BY d.name, l.engagement_id`).all(clientId, request.engagementId ?? null, request.engagementId ?? null);
  return rows.map(({ documentClientId, engagementClientId, versionCount, onlyVersionId, ...row }) => ({
    ...row,
    crossClient: engagementClientId !== documentClientId,
    // One version: it can be suggested for confirmation. Several: the user must choose.
    suggestedVersionId: versionCount === 1 && engagementClientId === documentClientId ? onlyVersionId : null,
  }));
}

// Resolves legacy links one by one, all or nothing. `confirmed` needs an exact
// version (or acceptSuggestion for a single-version document) and creates the
// evidence row; `not_established` needs a reason. Never automatic.
function resolveLegacy(db, context, clientId, request, audit) {
  if (!Array.isArray(request.items) || request.items.length < 1 || request.items.length > 200) {
    throw new PafError('Send between 1 and 200 links to resolve.', 'INVALID');
  }
  const results = [];
  for (const item of request.items) {
    const documentId = requireId(item.documentId, 'Document');
    const engagementId = requireId(item.engagementId, 'Engagement');
    const link = db.prepare(`SELECT l.status, d.client_id AS documentClientId, e.client_id AS engagementClientId
      FROM paf_legacy_links l JOIN permanent_file_documents d ON d.id = l.document_id JOIN engagements e ON e.id = l.engagement_id
      WHERE l.document_id = ? AND l.engagement_id = ?`).get(documentId, engagementId);
    if (!link || link.documentClientId !== clientId) throw new PafError('Legacy link not found for this client.', 'NOT_FOUND');
    if (link.status !== 'unresolved') throw new PafError('The link has already been resolved.', 'CONFLICT');
    if (link.engagementClientId !== clientId) {
      throw new PafError('This link joins a document and an engagement of different clients and cannot be confirmed.', 'INVALID');
    }
    requireEngagementAccess(db, context, engagementId);
    if (item.outcome === 'confirmed') {
      if (isAssembled(db, engagementId)) throw new PafError(LOCKED, 'LOCKED');
      let versionId = item.versionId;
      if (versionId === undefined || versionId === null) {
        if (item.acceptSuggestion !== true) throw new PafError('Name the exact version this link relied on.', 'INVALID');
        const versions = db.prepare('SELECT id FROM permanent_file_versions WHERE document_id = ?').all(documentId);
        if (versions.length !== 1) throw new PafError('The document has several versions; name the one that was relied on.', 'INVALID');
        versionId = versions[0].id;
      }
      const version = versionOf(db, clientId, versionId);
      if (version.documentId !== documentId) throw new PafError('The version belongs to another document.', 'INVALID');
      const reason = item.reason ? requireReason(item.reason, 1) : 'Confirmed from a document-level link recorded before version evidence existed';
      const linked = linkEvidence(db, context, clientId, { engagementId, versionId, reason }, audit);
      db.prepare(`UPDATE paf_legacy_links SET status = 'confirmed', evidence_id = ?, reason = ?, resolved_by = ?, resolved_at = ?
        WHERE document_id = ? AND engagement_id = ?`).run(linked.evidenceId, reason, context.userId, new Date().toISOString(), documentId, engagementId);
      audit.event({ clientId, engagementId, recordType: 'legacy_link', recordId: `${documentId}:${engagementId}`, versionId,
        action: 'legacy_link.confirmed', previous: { status: 'unresolved' }, revised: { status: 'confirmed', evidenceId: linked.evidenceId }, reason });
    } else if (item.outcome === 'not_established') {
      const reason = requireReason(item.reason);
      db.prepare(`UPDATE paf_legacy_links SET status = 'not_established', reason = ?, resolved_by = ?, resolved_at = ?
        WHERE document_id = ? AND engagement_id = ?`).run(reason, context.userId, new Date().toISOString(), documentId, engagementId);
      audit.event({ clientId, engagementId, recordType: 'legacy_link', recordId: `${documentId}:${engagementId}`,
        action: 'legacy_link.not_established', previous: { status: 'unresolved' }, revised: { status: 'not_established' }, reason });
    } else {
      throw new PafError('Choose confirmed or not_established.', 'INVALID');
    }
    results.push({ documentId, engagementId, outcome: item.outcome });
  }
  return { resolved: results };
}

// ---- assembly -----------------------------------------------------------

function readAssembly(db, clientId, engagementId) {
  engagementOf(db, engagementId, clientId);
  const row = db.prepare(`SELECT report_date AS reportDate, group_report_date AS groupReportDate, assembled_on AS assembledOn,
    assembled_by AS assembledBy, recorded_by AS recordedBy, recorded_at AS recordedAt
    FROM paf_engagement_assembly WHERE engagement_id = ?`).get(engagementId);
  return {
    engagementId,
    ...(row ?? { reportDate: null, groupReportDate: null, assembledOn: null, assembledBy: null, recordedBy: null, recordedAt: null }),
    status: row?.assembledOn ? 'assembled' : 'not_assembled',
    // The 60-day assembly period is not calculated: its wording and period await the domain reviewer (OD-17).
    dueDate: null,
    note: ASSEMBLY_NOTE,
  };
}

function setReportDate(db, context, clientId, request, audit) {
  engagementOf(db, request.engagementId, clientId);
  if (isAssembled(db, request.engagementId)) throw new PafError(LOCKED, 'LOCKED');
  requirePastOrToday(request.reportDate, 'Report date');
  const group = request.groupReportDate ?? null;
  if (group !== null) requirePastOrToday(group, 'Group auditor\'s report date');
  const before = readAssembly(db, clientId, request.engagementId);
  db.prepare(`INSERT INTO paf_engagement_assembly (engagement_id, client_id, report_date, group_report_date, recorded_by, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(engagement_id) DO UPDATE SET report_date = excluded.report_date, group_report_date = excluded.group_report_date,
      recorded_by = excluded.recorded_by, recorded_at = excluded.recorded_at`)
    .run(request.engagementId, clientId, request.reportDate, group, context.userId, new Date().toISOString());
  audit.event({ clientId, engagementId: request.engagementId, recordType: 'assembly', recordId: request.engagementId, action: 'assembly.report_date_set',
    previous: { reportDate: before.reportDate, groupReportDate: before.groupReportDate }, revised: { reportDate: request.reportDate, groupReportDate: group } });
  return readAssembly(db, clientId, request.engagementId);
}

// A Partner's act (OD-03). It cannot be undone; later changes are amendments.
function assemble(db, context, clientId, request, audit) {
  engagementOf(db, request.engagementId, clientId);
  const current = readAssembly(db, clientId, request.engagementId);
  if (current.status === 'assembled') throw new PafError('The file is already assembled.', 'CONFLICT');
  if (!current.reportDate) throw new PafError('Record the auditor\'s report date before assembling the file.', 'INVALID');
  const on = request.assembledOn ?? today();
  requirePastOrToday(on, 'Assembly date');
  requireValidDate(on, 'Assembly date');
  if (on < current.reportDate) throw new PafError('The assembly date cannot be before the report date.', 'INVALID');
  db.prepare('UPDATE paf_engagement_assembly SET assembled_on = ?, assembled_by = ? WHERE engagement_id = ? AND assembled_on IS NULL')
    .run(on, context.userId, request.engagementId);
  audit.event({ clientId, engagementId: request.engagementId, recordType: 'assembly', recordId: request.engagementId, action: 'engagement.assembled',
    previous: { status: 'not_assembled' }, revised: { status: 'assembled', assembledOn: on, reportDate: current.reportDate } });
  return readAssembly(db, clientId, request.engagementId);
}

module.exports = {
  LOCKED, activeEngagementIds, amendEvidence, assemble, isAssembled, linkEvidence, listEvidence, listLegacy, readAssembly,
  resolveLegacy, reviewAmendment, setReportDate, unlinkEvidence, versionIntegrity,
};
