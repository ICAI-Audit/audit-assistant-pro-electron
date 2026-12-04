'use strict';

// Overview, completeness and partner view (PAF step 4). The requirement checklist is a
// DRAFT until a named domain reviewer confirms it (OD-09); the result says so.

const { PafError } = require('./guard.cjs');
const { versionIntegrity } = require('./evidence.cjs');
const { startYear } = require('./registers.cjs');

const TOOLTIP = 'Calculated based on the availability of applicable documents. This percentage does not represent verification, professional review, audit completion or compliance with Standards on Auditing.';
const pad = (n) => String(n).padStart(2, '0');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const group = (constitution) => (['company', 'private_limited_company', 'unlisted_public_company'].includes(constitution) ? 'company' : constitution ?? '');

function yearContext(financialYear) {
  const start = startYear(financialYear);
  if (!start) return { year: 'current', on: localToday(), past: false };
  const end = `${start + 1}-03-31`;
  const past = end < localToday();
  return { year: `${start}-${pad((start + 1) % 100)}`, on: past ? end : localToday(), past };
}

function requirements(db, clientId, financialYear, storageRoot, { showRestricted = true } = {}) {
  const context = yearContext(financialYear);
  const client = db.prepare('SELECT constitution FROM clients WHERE id = ?').get(clientId);
  const rows = db.prepare(`SELECT code, category, title, obligation, needs_current_validity AS needsValidity, approved_by AS approvedBy
    FROM paf_requirements WHERE retired_on IS NULL AND constitution IN ('all', ?) ORDER BY category, code`).all(group(client?.constitution));
  const chosen = db.prepare('SELECT applicability, reason FROM paf_client_requirements WHERE client_id = ? AND requirement_code = ? AND financial_year = ?');
  const linked = db.prepare(`SELECT d.id, d.name, ifnull(f.sensitivity, 'unclassified') AS sensitivity FROM paf_requirement_documents r
    JOIN permanent_file_documents d ON d.id = r.document_id LEFT JOIN paf_document_flags f ON f.document_id = d.id
    WHERE r.client_id = ? AND r.requirement_code = ? AND r.ended_at IS NULL`);
  const versions = db.prepare(`SELECT v.id, v.verification_status AS verification, v.expiry_date AS expiry, v.uploaded_at AS uploadedAt, v.storage_key AS storageKey,
    v.size_bytes AS sizeBytes, v.sha256, f.effective_from AS effectiveFrom, f.disposed_at AS disposedAt
    FROM permanent_file_versions v LEFT JOIN paf_version_flags f ON f.version_id = v.id WHERE v.document_id = ? ORDER BY v.version DESC`);
  return rows.map((row) => {
    const choice = chosen.get(clientId, row.code, context.year);
    const applicability = row.obligation === 'mandatory' ? 'applicable' : choice?.applicability ?? (row.obligation === 'optional' ? 'optional' : 'undetermined');
    const documents = linked.all(clientId, row.code);
    let satisfied = null;
    let dateUnknown = false;
    for (const document of documents) {
      for (const version of versions.all(document.id)) {
        if (version.verification === 'rejected' || version.disposedAt) continue;
        let effective = version.effectiveFrom;
        // Without an effective date the upload date serves for the current year only (OD-19).
        if (!effective) {
          if (context.past) { dateUnknown = true; continue; }
          effective = String(version.uploadedAt).slice(0, 10);
        }
        if (effective > context.on) continue;
        if (Number(row.needsValidity) === 1 && version.expiry && version.expiry < context.on) continue;
        if (versionIntegrity(storageRoot, version) !== 'ok') continue;
        satisfied = version;
        break;
      }
      if (satisfied) break;
    }
    return {
      code: row.code, category: row.category, title: row.title, obligation: row.obligation, confirmed: Boolean(row.approvedBy),
      applicability, reason: choice?.reason ?? null, available: Boolean(satisfied), verification: satisfied?.verification ?? null,
      expiry: satisfied?.expiry ?? null, dateUnknown: !satisfied && dateUnknown,
      documents: documents.map((d) => (d.sensitivity === 'restricted' && !showRestricted ? { id: null, name: 'Restricted document' } : { id: d.id, name: d.name })),
    };
  });
}

function summarise(items) {
  const applicable = items.filter((i) => i.applicability === 'applicable');
  const satisfied = applicable.filter((i) => i.available).length;
  return {
    applicable: applicable.length, satisfied, missing: applicable.length - satisfied,
    undetermined: items.filter((i) => i.applicability === 'undetermined').length,
    percentage: applicable.length ? ((satisfied * 100) / applicable.length).toFixed(2) : null,
  };
}

// Latest version of each document and latest period of each registration; the bands do not overlap.
function expiries(db, clientId) {
  const today = localToday();
  const dates = [
    ...db.prepare(`SELECT v.expiry_date AS d FROM permanent_file_documents p JOIN permanent_file_versions v ON v.document_id = p.id
      WHERE p.client_id = ? AND v.version = (SELECT MAX(version) FROM permanent_file_versions x WHERE x.document_id = p.id) AND v.expiry_date IS NOT NULL`).all(clientId),
    ...db.prepare(`SELECT p.valid_until AS d FROM paf_registrations r JOIN paf_registration_periods p ON p.registration_id = r.id
      WHERE r.client_id = ? AND p.valid_until IS NOT NULL AND p.rowid = (SELECT MAX(rowid) FROM paf_registration_periods x WHERE x.registration_id = r.id)`).all(clientId),
  ].map((r) => r.d);
  const within = (from, to) => dates.filter((d) => d >= addDays(today, from) && d <= addDays(today, to)).length;
  return { expired: dates.filter((d) => d < today).length, in7: within(0, 7), in30: within(8, 30), in60: within(31, 60), in90: within(61, 90) };
}

function clientDashboard(db, context, clientId, request, storageRoot, rights) {
  const year = yearContext(request.financialYear);
  const items = requirements(db, clientId, request.financialYear, storageRoot, { showRestricted: rights.sensitive });
  const bySection = new Map();
  for (const item of items) bySection.set(item.category, [...(bySection.get(item.category) ?? []), item]);
  const changes = rights.auditView ? db.prepare(`SELECT action, occurred_at AS occurredAt FROM paf_audit_events
    WHERE client_id = ? AND result = 'success' AND (? = 1 OR sensitive = 0) ORDER BY seq DESC LIMIT 15`).all(clientId, rights.sensitive ? 1 : 0) : [];
  const recent = db.prepare(`SELECT v.id AS versionId, d.name, v.version FROM paf_recent_access r
    JOIN permanent_file_versions v ON v.id = r.version_id JOIN permanent_file_documents d ON d.id = v.document_id
    LEFT JOIN paf_document_flags f ON f.document_id = d.id
    WHERE r.user_id = ? AND d.client_id = ? AND (? = 1 OR ifnull(f.sensitivity, '') <> 'restricted') ORDER BY r.accessed_at DESC LIMIT 10`)
    .all(context.userId, clientId, rights.sensitive ? 1 : 0);
  return {
    financialYear: year.year, asAt: year.on, tooltip: TOOLTIP,
    draftNote: items.some((i) => !i.confirmed) ? 'Draft checklist: not confirmed by a reviewer.' : null,
    ...summarise(items),
    sections: [...bySection].map(([category, list]) => ({ category, ...summarise(list) })),
    missingItems: items.filter((i) => i.applicability === 'applicable' && !i.available).map((i) => i.title),
    expiries: expiries(db, clientId), changes, recent,
  };
}

// Only clients the user is assigned to, whatever their role (OD-10).
function portfolio(db, context, request, storageRoot) {
  const clients = db.prepare(`SELECT DISTINCT c.id, c.name, c.constitution FROM clients c JOIN engagements e ON e.client_id = c.id
    JOIN engagement_assignments a ON a.engagement_id = e.id WHERE a.user_id = ? ORDER BY c.name LIMIT 200`).all(context.userId);
  return clients.map((client) => {
    const summary = summarise(requirements(db, client.id, request.financialYear, storageRoot, { showRestricted: false }));
    const bands = expiries(db, client.id);
    const last = db.prepare("SELECT occurred_at AS at FROM paf_audit_events WHERE client_id = ? AND result = 'success' AND sensitive = 0 ORDER BY seq DESC LIMIT 1").get(client.id);
    return { clientId: client.id, name: client.name, constitution: client.constitution, percentage: summary.percentage, missing: summary.missing,
      expiring: bands.expired + bands.in7 + bands.in30, lastChange: last?.at ?? null };
  });
}

function setApplicability(db, context, clientId, request, audit) {
  const row = db.prepare('SELECT code, obligation FROM paf_requirements WHERE code = ?').get(request.code);
  if (!row || row.obligation === 'mandatory') throw new PafError('Only conditional or optional items can be changed.', 'INVALID');
  if (!['applicable', 'not_applicable', 'undetermined'].includes(request.applicability)) throw new PafError('Choose applicability.', 'INVALID');
  const reason = request.reason?.trim() || null;
  if (request.applicability === 'not_applicable' && !reason) throw new PafError('Enter why it does not apply.', 'INVALID');
  const year = yearContext(request.financialYear).year;
  db.prepare(`INSERT INTO paf_client_requirements (id, client_id, requirement_code, financial_year, applicability, reason, set_by, set_at)
    VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(client_id, requirement_code, financial_year) DO UPDATE SET applicability = excluded.applicability, reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at`)
    .run(clientId, row.code, year, request.applicability, reason, context.userId, new Date().toISOString());
  audit.event({ clientId, recordType: 'requirement', recordId: row.code, action: 'requirement.applicability_set', revised: { year, applicability: request.applicability }, reason });
  return { saved: true };
}

function linkDocument(db, context, clientId, request, audit) {
  if (!db.prepare('SELECT 1 FROM paf_requirements WHERE code = ?').get(request.code)) throw new PafError('Unknown checklist item.', 'NOT_FOUND');
  if (!db.prepare('SELECT 1 FROM permanent_file_documents WHERE id = ? AND client_id = ?').get(request.documentId, clientId)) {
    throw new PafError('Document not found for this client.', 'NOT_FOUND');
  }
  const at = new Date().toISOString();
  db.prepare(`INSERT INTO paf_requirement_documents (client_id, requirement_code, document_id, linked_by, linked_at, ended_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(client_id, requirement_code, document_id) DO UPDATE SET ended_at = excluded.ended_at, linked_by = excluded.linked_by, linked_at = excluded.linked_at`)
    .run(clientId, request.code, request.documentId, context.userId, at, request.remove === true ? at : null);
  audit.event({ clientId, recordType: 'requirement', recordId: request.code, action: request.remove === true ? 'requirement.document_unlinked' : 'requirement.document_linked',
    revised: { documentId: request.documentId } });
  return { saved: true };
}

function noteAccess(db, userId, versionId) {
  db.prepare(`INSERT INTO paf_recent_access (user_id, version_id, accessed_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id, version_id) DO UPDATE SET accessed_at = excluded.accessed_at`).run(userId, versionId, new Date().toISOString());
  db.prepare(`DELETE FROM paf_recent_access WHERE user_id = ? AND version_id NOT IN
    (SELECT version_id FROM paf_recent_access WHERE user_id = ? ORDER BY accessed_at DESC LIMIT 20)`).run(userId, userId);
}

module.exports = { TOOLTIP, clientDashboard, linkDocument, noteAccess, portfolio, requirements, setApplicability, yearContext };
