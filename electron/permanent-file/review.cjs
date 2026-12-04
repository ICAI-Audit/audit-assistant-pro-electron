'use strict';

// Verification, review and queries (PAF step 2.1). Review classes were approved on
// 4 December 2026 (OD-05). A review is of one document version or one record revision.
// "Preparer" is everyone who created or edited the record, or uploaded the version.

const crypto = require('node:crypto');
const { PafError } = require('./guard.cjs');
const { requirePastOrToday } = require('./domain.cjs');

const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const clean = (value, label, minimum = 1, max = 1000) => {
  if (typeof value !== 'string' || value.trim().length < minimum || value.length > max) throw new PafError(`Enter ${label}.`, 'INVALID');
  return value.trim();
};

function versionRow(db, clientId, versionId) {
  const row = db.prepare(`SELECT v.id, v.uploaded_by AS uploadedBy, v.verification_status AS status, d.category, d.name, v.version
    FROM permanent_file_versions v JOIN permanent_file_documents d ON d.id = v.document_id WHERE v.id = ? AND d.client_id = ?`).get(versionId, clientId);
  if (!row) throw new PafError('Document version not found for this client.', 'NOT_FOUND');
  return row;
}

function recordVerification(db, context, clientId, request, audit) {
  const row = versionRow(db, clientId, request.versionId);
  if (!['unverified', 'verified', 'rejected'].includes(request.outcome)) throw new PafError('Choose an outcome.', 'INVALID');
  requirePastOrToday(request.verifiedOn, 'Verification date');
  const reason = request.outcome === 'rejected' ? clean(request.reason, 'a reason of at least 10 characters', 10) : request.reason?.trim() || null;
  db.prepare('INSERT INTO paf_verifications (id, version_id, outcome, verified_on, reason, user_id, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(newId(), row.id, request.outcome, request.verifiedOn, reason, context.userId, now());
  db.prepare('UPDATE permanent_file_versions SET verification_status = ?, reviewed_date = ? WHERE id = ?').run(request.outcome, request.verifiedOn, row.id);
  audit.event({ clientId, recordType: 'version', recordId: row.id, versionId: row.id, action: `version.${request.outcome}`,
    previous: { verificationStatus: row.status }, revised: { verificationStatus: request.outcome, verifiedOn: request.verifiedOn }, reason });
  return { saved: true };
}

// The thing to be reviewed, its type and who prepared it.
function targetOf(db, clientId, request) {
  if (request.versionId) {
    const row = versionRow(db, clientId, request.versionId);
    const type = row.category === 'PF-02' ? 'constitutionalDocument' : 'otherDocument';
    return { versionId: row.id, revisionId: null, type, preparers: new Set([row.uploadedBy]) };
  }
  const revision = db.prepare(`SELECT id, record_type AS type, record_id AS recordId FROM paf_record_revisions
    WHERE record_type = ? AND record_id = ? AND client_id = ? ORDER BY revision_no DESC LIMIT 1`).get(request.recordType, request.recordId, clientId);
  if (!revision) throw new PafError('Save the record before submitting it for review.', 'NOT_FOUND');
  const preparers = new Set(db.prepare('SELECT created_by AS u FROM paf_record_revisions WHERE record_type = ? AND record_id = ?')
    .all(revision.type, revision.recordId).map((r) => r.u));
  return { versionId: null, revisionId: revision.id, type: revision.type, preparers };
}

const policyClass = (db, type) => db.prepare('SELECT class FROM paf_review_policy WHERE record_type = ?').get(type)?.class ?? 'review_by_policy';

function submit(db, context, clientId, request, audit) {
  const target = targetOf(db, clientId, request);
  const cls = policyClass(db, target.type);
  if (cls === 'none') throw new PafError('This record needs no separate review.', 'INVALID');
  const open = db.prepare(`SELECT 1 FROM paf_reviews WHERE version_id IS ? AND revision_id IS ? AND state IN ('submitted', 'in_progress', 'changes_requested', 'reopened')`)
    .get(target.versionId, target.revisionId);
  if (open) throw new PafError('A review of this is already open.', 'CONFLICT');
  const reviewId = newId();
  db.prepare(`INSERT INTO paf_reviews (id, client_id, version_id, revision_id, state, policy_class, submitted_by, submitted_at, approval)
    VALUES (?, ?, ?, ?, 'submitted', ?, ?, ?, ?)`)
    .run(reviewId, clientId, target.versionId, target.revisionId, cls, context.userId, now(), cls === 'verification_only' ? 'not_required' : 'pending');
  audit.event({ clientId, recordType: 'review', recordId: reviewId, versionId: target.versionId, action: 'review.submitted', revised: { type: target.type, policyClass: cls } });
  return { reviewId };
}

function reviewRow(db, clientId, reviewId) {
  const row = db.prepare('SELECT * FROM paf_reviews WHERE id = ? AND client_id = ?').get(reviewId, clientId);
  if (!row) throw new PafError('Review not found for this client.', 'NOT_FOUND');
  return row;
}

function preparersOf(db, clientId, review) {
  if (review.version_id) return targetOf(db, clientId, { versionId: review.version_id }).preparers;
  const revision = db.prepare('SELECT record_type AS recordType, record_id AS recordId FROM paf_record_revisions WHERE id = ?').get(review.revision_id);
  return targetOf(db, clientId, revision).preparers;
}

const TRANSITIONS = {
  'review.start': { from: ['submitted'], to: 'in_progress', done: 'review.started' },
  'review.requestChanges': { from: ['in_progress'], to: 'changes_requested', done: 'review.changes_requested' },
  'review.resubmit': { from: ['changes_requested', 'reopened'], to: 'submitted', done: 'review.resubmitted' },
  'review.complete': { from: ['in_progress'], to: 'reviewed', done: 'review.completed' },
  'review.reopen': { from: ['reviewed'], to: 'reopened', done: 'review.reopened' },
};

function transition(db, context, clientId, request, audit) {
  const step = TRANSITIONS[request.action];
  const review = reviewRow(db, clientId, request.reviewId);
  if (!step || !step.from.includes(review.state)) throw new PafError('That step is not available for this review.', 'CONFLICT');
  const set = { state: step.to };
  if (request.action === 'review.start') Object.assign(set, { reviewer_id: context.userId, started_at: now() });
  if (request.action === 'review.requestChanges') set.comments = clean(request.comments, 'what must change');
  if (request.action === 'review.reopen') set.reopen_reason = clean(request.comments, 'a reason of at least 10 characters', 10);
  if (request.action === 'review.complete') {
    const independent = !preparersOf(db, clientId, review).has(context.userId);
    // Only administrative verification may be self-completed, and it is shown as such.
    if (!independent && review.policy_class !== 'verification_only') {
      throw new PafError('You prepared this. It stays awaiting an independent reviewer.', 'DENIED');
    }
    if (db.prepare("SELECT 1 FROM paf_review_queries WHERE review_id = ? AND status <> 'resolved'").get(review.id)) {
      throw new PafError('Resolve every query before completing the review.', 'CONFLICT');
    }
    requirePastOrToday(request.completedOn, 'Completion date');
    const approval = review.policy_class === 'verification_only' ? 'not_required' : request.approval;
    if (!['approved', 'not_approved', 'not_required'].includes(approval)) throw new PafError('Choose approved or not approved.', 'INVALID');
    Object.assign(set, { reviewer_id: context.userId, completed_on: request.completedOn, extent: clean(request.extent, 'the extent of the review'),
      conclusion: clean(request.conclusion, 'the conclusion'), comments: request.comments?.trim() || null, approval, independent: independent ? 1 : 0 });
  }
  const columns = Object.keys(set);
  db.prepare(`UPDATE paf_reviews SET ${columns.map((c) => `${c} = ?`).join(', ')}, row_version = row_version + 1 WHERE id = ?`).run(...Object.values(set), review.id);
  audit.event({ clientId, recordType: 'review', recordId: review.id, versionId: review.version_id, action: step.done,
    previous: { state: review.state }, revised: set, reason: set.reopen_reason ?? null });
  return { state: step.to };
}

// Messages are only ever added.
function query(db, context, clientId, request, audit) {
  const body = request.action === 'query.resolve' ? request.body?.trim() || 'Resolved.' : clean(request.body, 'the message');
  let queryId = request.queryId;
  if (request.action === 'query.raise') {
    const review = reviewRow(db, clientId, request.reviewId);
    if (!['submitted', 'in_progress', 'changes_requested'].includes(review.state)) throw new PafError('Queries can be raised only on an open review.', 'CONFLICT');
    queryId = newId();
    db.prepare("INSERT INTO paf_review_queries (id, review_id, status, raised_by, raised_at) VALUES (?, ?, 'open', ?, ?)").run(queryId, review.id, context.userId, now());
  } else {
    const row = db.prepare('SELECT q.id FROM paf_review_queries q JOIN paf_reviews r ON r.id = q.review_id WHERE q.id = ? AND r.client_id = ?').get(queryId, clientId);
    if (!row) throw new PafError('Query not found for this client.', 'NOT_FOUND');
    const next = { 'query.respond': 'answered', 'query.resolve': 'resolved', 'query.reopen': 'reopened' }[request.action];
    db.prepare('UPDATE paf_review_queries SET status = ?, resolved_by = ?, resolved_at = ? WHERE id = ?')
      .run(next, next === 'resolved' ? context.userId : null, next === 'resolved' ? now() : null, queryId);
  }
  db.prepare('INSERT INTO paf_query_messages (id, query_id, body, user_id, recorded_at) VALUES (?, ?, ?, ?, ?)').run(newId(), queryId, body, context.userId, now());
  audit.event({ clientId, recordType: 'review_query', recordId: queryId, action: request.action, revised: { body } });
  return { queryId };
}

function listReviews(db, clientId) {
  const label = db.prepare('SELECT record_type AS type, revision_no AS revisionNo FROM paf_record_revisions WHERE id = ?');
  return db.prepare(`SELECT id, version_id AS versionId, revision_id AS revisionId, state, policy_class AS policyClass, completed_on AS completedOn,
    extent, conclusion, comments, approval, independent FROM paf_reviews WHERE client_id = ? ORDER BY rowid DESC LIMIT 300`)
    .all(clientId).map((review) => {
      const v = review.versionId ? versionRow(db, clientId, review.versionId) : null;
      const r = v ? null : label.get(review.revisionId);
      const queries = db.prepare('SELECT id, status FROM paf_review_queries WHERE review_id = ? ORDER BY rowid').all(review.id)
        .map((q) => ({ ...q, messages: db.prepare('SELECT body, recorded_at AS recordedAt FROM paf_query_messages WHERE query_id = ? ORDER BY rowid').all(q.id) }));
      return { ...review, queries, subject: v ? `${v.name} (version ${v.version})` : `${r.type} (revision ${r.revisionNo})`,
        independent: review.independent === null ? null : Number(review.independent) === 1 };
    });
}

module.exports = { listReviews, policyClass, query, recordVerification, submit, transition };
