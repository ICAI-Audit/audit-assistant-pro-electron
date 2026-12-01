'use strict';

const path = require('node:path');
const { canAccessPermanentFile } = require('./authorization.cjs');
const { PafError, DENIED_MESSAGE, giveGrant, listGrants, requireCapability, requireGlobalCapability, revokeGrant } = require('./guard.cjs');
const { runMigrations, appliedVersion } = require('./migrations/index.cjs');
const { createBackup, restoreToFolder, verifyBackup } = require('../backup/backup-service.cjs');
const { CATEGORIES, documentReference, compareYearEnds, requirePastOrToday, requireValidDate } = require('./domain.cjs');
const { MAX_FILE_BYTES, uploadVersion, downloadVersion, inspectStorage } = require('./documents.cjs');
const { upgradePermanentFile } = require('./migration.cjs');
const { addHistory, readHistory, endHistory } = require('./records.cjs');
const { readEntity, saveEntity, saveClientMaster } = require('./entities.cjs');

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
async function backupAction(db, context, action, hooks, options) {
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
    return { success: true, data: { name: made.name, fileCount: made.fileCount, tableCount: made.tableCount, createdAt: made.createdAt } };
  }
  if (action === 'backup.verify') {
    const source = await hooks.chooseDirectory('backup-source');
    if (!source) return cancelled;
    const result = verifyBackup({ backupDir: source, openDb: options.openDb });
    return { success: true, data: { ok: result.ok, fileCount: result.fileCount, problems: report(result.problems) } };
  }
  if (action === 'backup.restoreToFolder') {
    const source = await hooks.chooseDirectory('backup-source');
    if (!source) return cancelled;
    const targetDir = await hooks.chooseDirectory('restore-target');
    if (!targetDir) return cancelled;
    const result = restoreToFolder({ backupDir: source, targetDir, openDb: options.openDb, protectedDirs });
    return { success: true, data: { ok: result.ok, fileCount: result.fileCount, problems: report(result.problems) } };
  }
  throw new Error('Unsupported permanent-file action.');
}

function createPermanentFileHandler({ getDb, getContext, backupDir, storageDir, openDb = defaultOpenReadonly, appVersion = null, backupHooks = null }) {
  return async (event, request) => {
    try {
      const db = getDb();
      if (!db) throw new Error('Database is unavailable.');
      const context = getContext(db, event);
      if (!request || typeof request !== 'object' || Array.isArray(request)) {
        throw new TypeError('Invalid permanent-file request.');
      }
      const { action, clientId } = request;
      if (typeof action !== 'string') throw new TypeError('Invalid permanent-file request.');
      if (action.startsWith('backup.')) return await backupAction(db, context, action, backupHooks, { openDb, appVersion });
      if (!canAccessPermanentFile(db, context, clientId)) throw new PafError(DENIED_MESSAGE, 'DENIED');
      upgradePermanentFile(db, backupDir);
      runMigrations(db, { backupDir, filesRoot: storageDir, openDb, appVersion });
      // Who may do what is decided here, from the session's roles and recorded
      // grants only. The request never supplies a user, role or grant.
      const need = (capability) => requireCapability(db, context, capability, clientId);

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
        `).all(clientId).map((row) => ({
          ...row,
          reference: documentReference(clientId, row.category, row.documentNumber, row.version),
          engagementIds: db.prepare('SELECT engagement_id FROM permanent_file_engagements WHERE document_id = ? ORDER BY engagement_id')
            .all(row.id).map((link) => link.engagement_id),
        }));
        const inspection = inspectStorage({ db, root: storageDir });
        return { success: true, data: {
          client, documents, categories: CATEGORIES,
          engagements: db.prepare('SELECT id, name, financial_year AS financialYear FROM engagements WHERE client_id = ? ORDER BY name, financial_year, id').all(clientId),
          storageWarning: inspection.orphaned.length + inspection.missing.length + inspection.unexpected.length > 0,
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
        const result = downloadVersion({ db, root: storageDir, context, clientId, versionId: request.versionId });
        return { success: true, data: { fileName: result.fileName, bytes: result.bytes } };
      }
      if (action === 'updateMetadata') {
        need('edit');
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
        const current = db.prepare('SELECT verification_status AS status FROM permanent_file_versions WHERE id = ?').get(versionId);
        if (current.status !== verificationStatus) need('verify');
        const belongs = db.prepare('SELECT 1 FROM engagements WHERE id = ? AND client_id = ?');
        if (engagementIds.some((id) => !belongs.get(id, clientId))) throw new Error('Linked engagement does not belong to this client.');
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(`UPDATE permanent_file_versions SET verification_status = ?, reviewed_date = ?, expiry_date = ?,
            document_year = ?, keywords = ? WHERE id = ?`).run(verificationStatus, reviewedDate, expiryDate, documentYear, keywords, versionId);
          db.prepare('DELETE FROM permanent_file_engagements WHERE document_id = ?').run(row.id);
          const link = db.prepare('INSERT OR IGNORE INTO permanent_file_engagements (document_id, engagement_id) VALUES (?, ?)');
          engagementIds.forEach((id) => link.run(row.id, id));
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
        saveClientMaster(db, context, clientId, request.master);
        return { success: true, data: { updated: true } };
      }
      if (action === 'saveEntity') {
        need('edit');
        saveEntity(db, context, clientId, request.details);
        return { success: true, data: { updated: true } };
      }
      if (action === 'addHistory') {
        need('create');
        const id = addHistory(db, context, clientId, request.entry);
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
        endHistory(db, context, clientId, request.historyId, request.effectiveUntil);
        return { success: true, data: { ended: true } };
      }
      if (action === 'grant.list') {
        need('configure');
        return { success: true, data: { grants: listGrants(db, context, clientId) } };
      }
      if (action === 'grant.give') {
        need('configure');
        return { success: true, data: giveGrant(db, context, { ...request, clientId }) };
      }
      if (action === 'grant.revoke') {
        need('configure');
        return { success: true, data: revokeGrant(db, context, request) };
      }
      throw new Error('Unsupported permanent-file action.');
    } catch (error) {
      const failure = { success: false, error: error instanceof Error ? error.message : 'Permanent-file operation failed.' };
      if (error instanceof PafError || (error && error.code === 'MAINTENANCE') || (error && (error.name === 'BackupError'))) failure.code = error.code;
      return failure;
    }
  };
}

module.exports = { createPermanentFileHandler };
