'use strict';

const path = require('node:path');
const { canAccessPermanentFile } = require('./authorization.cjs');
const { PafError, DENIED_MESSAGE, giveGrant, listGrants, requireCapability, requireGlobalCapability, revokeGrant } = require('./guard.cjs');
const { runMigrations, appliedVersion } = require('./migrations/index.cjs');
const { createBackup, restoreToFolder, verifyBackup } = require('../backup/backup-service.cjs');
const { createAudit, listEvents, recordDenied } = require('./audit.cjs');
const evidence = require('./evidence.cjs');
const { can, checkDuplicatePan, handleAction, restricted } = require('./actions.cjs');
const { noteAccess } = require('./dashboard.cjs');
const session = require('./session.cjs');
const { CATEGORIES, documentReference, compareYearEnds, requirePastOrToday, requireValidDate } = require('./domain.cjs');
const { MAX_FILE_BYTES, uploadVersion, downloadVersion, inspectStorage } = require('./documents.cjs');
const { upgradePermanentFile } = require('./migration.cjs');
const { addHistory, readHistory, endHistory } = require('./records.cjs');
const { readEntity, saveEntity, saveClientMaster, saveClient } = require('./entities.cjs');

function inTransaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function defaultOpenReadonly(file) {
  try {
    const Database = require('better-sqlite3');
    return new Database(file, { readonly: true });
  } catch {
    const { DatabaseSync } = require('node:sqlite');
    return new DatabaseSync(file, { readOnly: true });
  }
}

// Whole-installation backup actions (Admin only). Folders are chosen in a
// main-process dialog (hooks.chooseDirectory); no path comes from or goes to
// the renderer.
async function backupAction(db, context, action, hooks, options, audit) {
  requireGlobalCapability(context, 'backup');
  if (!hooks || typeof hooks.chooseDirectory !== 'function' || typeof hooks.dataRoot !== 'string') {
    throw new PafError('Backup is not available.', 'NOT_FOUND');
  }
  const protectedDirs = hooks.protectedDirs ?? [];
  const cancelled = { success: false, error: 'No folder was chosen.', code: 'CANCELLED' };
  const report = (problems) => problems.map(({ type, path: relative }) => ({ type, path: relative }));
  if (action === 'backup.create') {
    const destRoot = await hooks.chooseDirectory('backup-destination');
    if (!destRoot) return cancelled;
    const rel = path.relative(path.resolve(hooks.dataRoot), path.resolve(destRoot));
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
      throw new PafError('Choose a folder outside the application data folder.', 'INVALID');
    }
    const made = createBackup({ db, filesRoot: hooks.dataRoot, destRoot, openDb: options.openDb,
      appVersion: options.appVersion, migrationVersion: appliedVersion(db), scope: 'all', label: 'backup' });
    inTransaction(db, () => audit.event({ recordType: 'backup', recordId: made.name, action: 'backup.created',
      revised: { name: made.name, fileCount: made.fileCount, tableCount: made.tableCount } }));
    return { success: true, data: { name: made.name, fileCount: made.fileCount, tableCount: made.tableCount, createdAt: made.createdAt } };
  }
  if (action === 'backup.verify') {
    const source = await hooks.chooseDirectory('backup-source');
    if (!source) return cancelled;
    const result = verifyBackup({ backupDir: source, openDb: options.openDb });
    inTransaction(db, () => audit.event({ recordType: 'backup', recordId: path.basename(source), action: 'backup.verified',
      revised: { ok: result.ok, problemCount: result.problems.length } }));
    return { success: true, data: { ok: result.ok, fileCount: result.fileCount, problems: report(result.problems) } };
  }
  if (action === 'backup.restoreToFolder') {
    const source = await hooks.chooseDirectory('backup-source');
    if (!source) return cancelled;
    const targetDir = await hooks.chooseDirectory('restore-target');
    if (!targetDir) return cancelled;
    const result = restoreToFolder({ backupDir: source, targetDir, openDb: options.openDb, protectedDirs });
    inTransaction(db, () => audit.event({ recordType: 'backup', recordId: path.basename(source), action: 'backup.restored_to_folder',
      revised: { ok: result.ok, problemCount: result.problems.length } }));
    return { success: true, data: { ok: result.ok, fileCount: result.fileCount, problems: report(result.problems) } };
  }
  throw new Error('Unsupported permanent-file action.');
}

function createPermanentFileHandler({ getDb, getContext, backupDir, storageDir, openDb = defaultOpenReadonly, appVersion = null, backupHooks = null }) {
  return async (event, request) => {
    let db;
    let context;
    let audit = null;
    try {
      db = getDb();
      if (!db) throw new Error('Database is unavailable.');
      context = getContext(db, event);
      if (!request || typeof request !== 'object' || Array.isArray(request)) {
        throw new TypeError('Invalid permanent-file request.');
      }
      const { action, clientId } = request;
      if (typeof action !== 'string') throw new TypeError('Invalid permanent-file request.');
      if (action.startsWith('backup.')) {
        requireGlobalCapability(context, 'backup');
        upgradePermanentFile(db, backupDir);
        runMigrations(db, { backupDir, filesRoot: storageDir, openDb, appVersion });
        audit = createAudit(db, { userId: context.userId });
        return await backupAction(db, context, action, backupHooks, { openDb, appVersion }, audit);
      }
      if (!canAccessPermanentFile(db, context, clientId)) throw new PafError(DENIED_MESSAGE, 'DENIED');
      upgradePermanentFile(db, backupDir);
      runMigrations(db, { backupDir, filesRoot: storageDir, openDb, appVersion });
      // Every change below writes its audit event in its own transaction; the
      // user is the session's, never anything in the request.
      audit = createAudit(db, { userId: context.userId });
      // Who may do what is decided here, from the session's roles and recorded
      // grants only. The request never supplies a user, role or grant.
      const need = (capability) => requireCapability(db, context, capability, clientId);
      if (!session.touch(context.userId, session.isProtected(request))) {
        throw new PafError('Signed out of changes after 30 minutes without use. Sign out and sign in again.', 'IDLE');
      }
      const added = handleAction({ db, context, clientId, request, audit, storageRoot: storageDir, inTransaction });
      if (added !== undefined) return { success: true, data: added };
      // A restricted document is hidden, and refused, without the sensitive capability.
      const refuseRestricted = (versionId) => {
        const owner = db.prepare('SELECT document_id AS id FROM permanent_file_versions WHERE id = ?').get(versionId);
        if (owner && restricted(db, owner.id)) need('sensitive');
      };

      if (action === 'list') {
        need('view');
        const client = db.prepare('SELECT id, name FROM clients WHERE id = ?').get(clientId);
        const documents = db.prepare(`
          SELECT d.id, d.name, d.category, d.document_number AS documentNumber,
                 v.id AS versionId, v.version, v.file_name AS fileName,
                 v.uploaded_by AS uploadedBy, v.uploaded_at AS uploadedAt,
                 v.verification_status AS verificationStatus, v.reviewed_date AS reviewedDate,
                 v.expiry_date AS expiryDate, v.document_year AS documentYear, v.keywords
          FROM permanent_file_documents d
          JOIN permanent_file_versions v ON v.document_id = d.id
          WHERE d.client_id = ?
          ORDER BY d.name, v.version DESC
        `).all(clientId).filter((row) => can(db, context, clientId, 'sensitive') || !restricted(db, row.id)).map((row) => ({
          ...row,
          sensitivity: db.prepare('SELECT sensitivity FROM paf_document_flags WHERE document_id = ?').get(row.id)?.sensitivity ?? 'unclassified',
          reference: documentReference(clientId, row.category, row.documentNumber, row.version),
          // The engagements that rely on this exact version (version evidence).
          engagementIds: evidence.activeEngagementIds(db, row.versionId),
        }));
        const inspection = inspectStorage({ db, root: storageDir });
        return { success: true, data: {
          client, documents, categories: CATEGORIES,
          engagements: db.prepare('SELECT id, name, financial_year AS financialYear FROM engagements WHERE client_id = ? ORDER BY name, financial_year, id').all(clientId),
          storageWarning: inspection.orphaned.length + inspection.missing.length + inspection.unexpected.length > 0,
          // Links recorded before version evidence existed, still to be resolved by a person.
          legacyLinks: evidence.listLegacy(db, clientId).filter((link) => link.status === 'unresolved'),
          assembledEngagementIds: db.prepare(`SELECT engagement_id AS id FROM paf_engagement_assembly
            WHERE client_id = ? AND assembled_on IS NOT NULL ORDER BY engagement_id`).all(clientId).map((row) => row.id),
        } };
      }
      if (action === 'upload') {
        need('upload');
        if (!(request.bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(request.bytes)) {
          throw new TypeError('Document contents are required.');
        }
        if (request.bytes.byteLength === 0 || request.bytes.byteLength > MAX_FILE_BYTES) {
          throw new RangeError('Document must contain between 1 byte and 25 MiB.');
        }
        const bytes = Buffer.from(request.bytes);
        const result = uploadVersion({
          db, root: storageDir, context, clientId,
          documentId: request.documentId,
          category: request.category,
          name: request.name,
          fileName: request.fileName,
          engagementIds: request.engagementIds,
          bytes,
          audit,
        });
        return { success: true, data: result };
      }
      if (action === 'download') {
        // Preview is for everyone with access; saving a copy is an export.
        // Limit (PAF step 2.3 closes it): a preview returns the same bytes, so
        // until a secure preview exists the export capability governs what the
        // application offers and records, not what a determined caller can read.
        if (request.purpose !== undefined && request.purpose !== 'preview' && request.purpose !== 'export') {
          throw new PafError('Unknown download purpose.', 'INVALID');
        }
        need(request.purpose === 'export' ? 'export' : 'preview');
        refuseRestricted(request.versionId);
        const result = downloadVersion({ db, root: storageDir, context, clientId, versionId: request.versionId, audit,
          purpose: request.purpose === 'export' ? 'export' : 'preview' });
        noteAccess(db, context.userId, request.versionId);
        return { success: true, data: { fileName: result.fileName, bytes: result.bytes } };
      }
      if (action === 'updateMetadata') {
        need('edit');
        refuseRestricted(request.versionId);
        const { versionId, verificationStatus, reviewedDate, expiryDate, documentYear, keywords, engagementIds } = request;
        if (!['unverified', 'verified', 'rejected'].includes(verificationStatus)) throw new TypeError('Invalid verification status.');
        // A review is something that has happened, so it cannot be dated ahead.
        // An expiry is a deadline and is normally in the future (BD-03); it only
        // has to be a real calendar date.
        if (reviewedDate) requirePastOrToday(reviewedDate, 'Reviewed date');
        else if (reviewedDate !== null) throw new TypeError('Reviewed date must be a date or null.');
        if (expiryDate) requireValidDate(expiryDate, 'Expiry date');
        else if (expiryDate !== null) throw new TypeError('Expiry date must be a date or null.');
        if (documentYear !== null && (typeof documentYear !== 'string' || documentYear.length > 30)) throw new TypeError('Invalid document year.');
        if (keywords !== null && (typeof keywords !== 'string' || keywords.length > 1000)) throw new TypeError('Invalid keywords.');
        if (!Array.isArray(engagementIds) || engagementIds.some((id) => typeof id !== 'string' || !id)) throw new TypeError('Invalid engagement list.');
        const row = db.prepare(`SELECT d.id FROM permanent_file_versions v JOIN permanent_file_documents d ON d.id = v.document_id
          WHERE v.id = ? AND d.client_id = ?`).get(versionId, clientId);
        if (!row) throw new Error('Document version not found for this client.');
        const current = db.prepare(`SELECT verification_status AS status, reviewed_date AS reviewedDate, expiry_date AS expiryDate,
          document_year AS documentYear, keywords FROM permanent_file_versions WHERE id = ?`).get(versionId);
        if (current.status !== verificationStatus) need('verify');
        const reason = request.reason ?? null;
        if (reason !== null && (typeof reason !== 'string' || reason.length > 1000)) throw new TypeError('Invalid reason.');
        const currentLinks = evidence.activeEngagementIds(db, versionId);
        const wanted = [...new Set(engagementIds)].sort();
        const added = wanted.filter((id) => !currentLinks.includes(id));
        const removed = currentLinks.filter((id) => !wanted.includes(id));
        if (added.length > 0 || removed.length > 0) need('link');
        const belongs = db.prepare('SELECT 1 FROM engagements WHERE id = ? AND client_id = ?');
        if (engagementIds.some((id) => !belongs.get(id, clientId))) throw new Error('Linked engagement does not belong to this client.');
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(`UPDATE permanent_file_versions SET verification_status = ?, reviewed_date = ?, expiry_date = ?,
            document_year = ?, keywords = ? WHERE id = ?`).run(verificationStatus, reviewedDate, expiryDate, documentYear, keywords, versionId);
          // Links belong to this exact version; other versions keep theirs.
          for (const id of added) evidence.linkEvidence(db, context, clientId, { engagementId: id, versionId, reason }, audit);
          for (const id of removed) {
            const link = db.prepare(`SELECT id FROM paf_engagement_evidence WHERE engagement_id = ? AND version_id = ? AND status = 'active' AND after_assembly = 0`).get(id, versionId);
            if (link) evidence.unlinkEvidence(db, context, clientId, { evidenceId: link.id, reason }, audit);
            else throw new PafError(evidence.LOCKED, 'LOCKED');
          }
          const before = { reviewedDate: current.reviewedDate, expiryDate: current.expiryDate, documentYear: current.documentYear, keywords: current.keywords };
          const after = { reviewedDate, expiryDate, documentYear, keywords };
          if (JSON.stringify(before) !== JSON.stringify(after)) {
            audit.event({ clientId, recordType: 'version', recordId: versionId, versionId, action: 'version.metadata_amended', previous: before, revised: after, reason });
          }
          if (current.status !== verificationStatus) {
            const verifyAction = { verified: 'version.verified', rejected: 'version.rejected', unverified: 'version.unverified' }[verificationStatus];
            audit.event({ clientId, recordType: 'version', recordId: versionId, versionId, action: verifyAction,
              previous: { verificationStatus: current.status }, revised: { verificationStatus, reviewedDate }, reason });
          }
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        return { success: true, data: { updated: true } };
      }
      if (action === 'history') {
        need('view');
        return { success: true, data: { history: readHistory(db, context, clientId) } };
      }
      if (action === 'entity') {
        need('view');
        return { success: true, data: { entity: readEntity(db, context, clientId) } };
      }
      if (action === 'saveClientMaster') {
        need('edit');
        checkDuplicatePan(db, context, clientId, request.master?.pan);
        saveClientMaster(db, context, clientId, request.master, audit);
        return { success: true, data: { updated: true } };
      }
      if (action === 'saveEntity') {
        need('edit');
        saveEntity(db, context, clientId, request.details, audit);
        return { success: true, data: { updated: true } };
      }
      if (action === 'addHistory') {
        need('create');
        const id = addHistory(db, context, clientId, request.entry, audit);
        return { success: true, data: { historyId: id } };
      }
      if (action === 'compareHistory') {
        need('view');
        requirePastOrToday(request.previousDate, 'Previous year end');
        requirePastOrToday(request.currentDate, 'Current year end');
        const history = readHistory(db, context, clientId);
        return { success: true, data: {
          changes: compareYearEnds(history, request.previousDate, request.currentDate),
          records: history.filter((row) => row.effectiveFrom <= request.currentDate
            && (row.effectiveUntil === null || request.currentDate < row.effectiveUntil)),
        } };
      }
      if (action === 'endHistory') {
        need('edit');
        endHistory(db, context, clientId, request.historyId, request.effectiveUntil, audit);
        return { success: true, data: { ended: true } };
      }
      if (action === 'grant.list') {
        need('configure');
        return { success: true, data: { grants: listGrants(db, context, clientId) } };
      }
      if (action === 'grant.give') {
        need('configure');
        return { success: true, data: inTransaction(db, () => {
          const given = giveGrant(db, context, { ...request, clientId });
          audit.event({ clientId: clientId ?? null, recordType: 'grant', recordId: given.id, action: 'grant.given',
            revised: { userId: request.userId, capability: request.capability, basis: request.basis }, reason: request.basis });
          return given;
        }) };
      }
      if (action === 'grant.revoke') {
        need('configure');
        return { success: true, data: inTransaction(db, () => {
          const grant = db.prepare('SELECT user_id AS userId, capability, client_id AS clientId FROM paf_user_grants WHERE id = ?').get(request.grantId);
          const revoked = revokeGrant(db, context, request);
          audit.event({ clientId: grant?.clientId ?? null, recordType: 'grant', recordId: request.grantId, action: 'grant.revoked',
            previous: grant ? { ...grant } : null });
          return revoked;
        }) };
      }
      if (action === 'evidence.list') {
        need('view');
        return { success: true, data: { evidence: evidence.listEvidence(db, clientId, request, storageDir) } };
      }
      if (action === 'evidence.link') {
        need('link');
        return { success: true, data: inTransaction(db, () => evidence.linkEvidence(db, context, clientId, request, audit)) };
      }
      if (action === 'evidence.unlink') {
        need('link');
        return { success: true, data: inTransaction(db, () => evidence.unlinkEvidence(db, context, clientId, request, audit)) };
      }
      if (action === 'evidence.amend') {
        need('assemble');
        return { success: true, data: inTransaction(db, () => evidence.amendEvidence(db, context, clientId, request, audit)) };
      }
      if (action === 'evidence.amendment.review') {
        need('approve');
        return { success: true, data: inTransaction(db, () => evidence.reviewAmendment(db, context, clientId, request, audit)) };
      }
      if (action === 'evidence.legacy.list') {
        need('view');
        return { success: true, data: { legacyLinks: evidence.listLegacy(db, clientId, request) } };
      }
      if (action === 'evidence.legacy.resolve') {
        need('link');
        if (context.isManagerOrAbove !== true) throw new PafError(DENIED_MESSAGE, 'DENIED');
        return { success: true, data: inTransaction(db, () => evidence.resolveLegacy(db, context, clientId, request, audit)) };
      }
      if (action === 'assembly.get') {
        need('view');
        return { success: true, data: { assembly: evidence.readAssembly(db, clientId, request.engagementId) } };
      }
      if (action === 'assembly.setReportDate') {
        need('assemble');
        return { success: true, data: { assembly: inTransaction(db, () => evidence.setReportDate(db, context, clientId, request, audit)) } };
      }
      if (action === 'assembly.assemble') {
        need('assemble');
        return { success: true, data: { assembly: inTransaction(db, () => evidence.assemble(db, context, clientId, request, audit)) } };
      }
      if (action === 'audit.list') {
        need('audit_view');
        return { success: true, data: { events: listEvents(db, { clientId, recordType: request.recordType, limit: request.limit, offset: request.offset }) } };
      }
      throw new Error('Unsupported permanent-file action.');
    } catch (error) {
      // A refusal is recorded (result "denied") when the user is known.
      if (error instanceof PafError && error.code === 'DENIED' && db && context) {
        recordDenied(db, { userId: context.userId, clientId: request?.clientId, action: request?.action, correlationId: audit?.correlationId });
      }
      const failure = { success: false, error: error instanceof Error ? error.message : 'Permanent-file operation failed.' };
      if (error instanceof PafError || (error && error.code === 'MAINTENANCE') || (error && (error.name === 'BackupError'))) failure.code = error.code;
      return failure;
    }
  };
}

/**
 * Add or edit a client from the Add / Edit Client workspace (decision A1, 3 December 2026): one main-process save with the client
 * master rules, instead of the renderer writing the table directly. request = { clientId: string | null, master: {...} }.
 */
function createClientSaveHandler({ getDb, getContext }) {
  return async (event, request) => {
    try {
      const db = getDb();
      if (!db) throw new Error('Database is unavailable.');
      const context = getContext(db, event);
      if (!request || typeof request !== 'object' || Array.isArray(request)) throw new TypeError('Invalid client request.');
      const { clientId, master } = request;
      if (clientId != null && (typeof clientId !== 'string' || !clientId.trim())) throw new TypeError('Invalid client ID.');
      return { success: true, data: { id: saveClient(db, context, clientId ?? null, master) } };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

module.exports = { createPermanentFileHandler, createClientSaveHandler };
