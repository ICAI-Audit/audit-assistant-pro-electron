'use strict';

// Evidence Vault file links in every module (T-141, F-013), main process. One service decides who may link,
// list, remove and delete; every module reaches it through window.electronAPI.evidenceLinks. Plan and rulings:
// .superpowers/sdd/2026-12-05-evidence-linking/plan.md (shared interface).
//
// Three storages, one set of rules:
//   audit-program  audit_program_attachments (Audit Execution, by file_path; no foreign key to the file row)
//   tax-clause     tax_audit_clause_evidence (Tax Audit Form 3CD and Form No. 26)
//   generic        evidence_file_links (every other module; a kind is a few lines with registerPlaceKind)
// Only db.prepare(sql).get/all/run with positional parameters and db.exec are used, so the same code runs on
// better-sqlite3 (the app) and node:sqlite (the tests). Transactions are SAVEPOINTs for the same reason.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const authorization = require('./sqlite-authorization.cjs');
const { boxPlaceName, clausePlaceName, taxRowOpensOnScreen } = require('./global-search.cjs');
// Main's two locks (closed assignment, finalised audit report): the service writes without the query channel, so it
// asks the same rules (integration round with main e3feb65).
const engagementLocks = require('./engagement-locks.cjs');

const { hasEngagementAccess, findCanonicalEvidenceFile, rowIsAuthorized } = authorization;

const MESSAGES = {
  noPermission: 'You do not have permission to do this.',
  otherEngagement: 'This file belongs to another assignment.',
  boxLocked: 'This box is locked.',
  lineItemLocked: 'This line item is locked.',
  // T-143 fix round 1 (M-3): the Audit Execution screen's own words for the same refusal.
  lineItemHoldsLocked: 'This line item is locked or holds a locked box, so it was not deleted. Unlock it first.',
  clauseLocked: 'This clause is locked.',
  clauseSignOff: 'Only a Manager, Partner or Admin can approve, lock or unlock a clause.',
  reviewNoteUnlock: 'Only a Manager, Partner or Admin can unlock this review note.',
  boxUnlock: 'Only a Manager, Partner or Admin can unlock this box.',
  reviewNoteLock: 'Only a Manager, Partner or Admin can approve and lock this review note.',
  reviewNoteApprove: 'Only a Manager, Partner or Admin can mark a review note as reviewed or approve it.',
  keptDraft: 'This Form 3CD draft was converted to Form No. 26. Attach files there.',
  lockedUse: 'This file cannot be deleted yet.',
  // Whole-branch review C-1 (fail closed): a link whose record moved to another assignment, or no longer exists.
  strayUse: 'This record cannot be shown in this assignment now, so its files stay. Put back what changed in it to free the file.',
  elsewhereUse: 'This record is in another assignment, so its files stay.',
  strayLink: 'This link points to a record of another assignment, so it cannot be removed here.',
  fileGone: 'This file is no longer in the Evidence Vault.',
  placeGone: 'This place no longer exists.',
  unknownKind: 'Files cannot be linked here.',
  wrongPlace: 'This box or line item is not part of this audit execution.',
  inUse: 'This file is used in other places. Check where before you delete it.',
  usesChanged: 'The places this file is used in have changed. Check them again before you delete it.',
  wrongClause: 'This clause is not part of this tax audit.',
  clauseOnly: 'Files can be attached only to a clause.',
  damaged: 'The file could not be deleted and may be damaged. Restore it from a backup.',
  inUseHere: 'This file is used in other places, so it cannot be deleted here. Delete it from the Evidence Vault.',
  sealed: 'This file is approved or locked, so it cannot be deleted. A Manager, Partner or Admin must unlock it first.',
  sealedChange: 'This file is approved or locked. Only a Manager, Partner or Admin can unlock it.',
  bytesBusy: 'The file could not be deleted. Close it if it is open in another program, then try again.',
  badPath: 'The file could not be deleted because its place in the Evidence Vault is not valid. Ask an Admin to check it.',
  signIn: 'Sign in first.',
  failed: 'This could not be done. Try again.',
  notOpenable: 'This type of file is not opened here. Download it instead.',
  openFailed: 'This file could not be opened. Please try again.',
  tooLarge: 'This file is larger than 50 MB and cannot be added.',
  deleteInVault: 'Delete this file from the Evidence Vault.',
  alreadyHere: 'This file is already attached here.',
  placeLockedPlain: 'This place takes no change now.',
  noReplace: 'A file in the Evidence Vault is never replaced. Add the new version as a new file.',
  typeRefused: 'This type of file cannot be added to the Evidence Vault.',
  // T-143 (lane B): "Edit details" in the Evidence Vault.
  nameEmpty: 'Give the file a name.',
  nameUnusable: 'This name cannot be used. Leave out \\ / : * ? " < > | and do not end it with a dot or a space.',
  keepEnding: 'The name must keep its ending (such as .pdf), so the file still opens as before.',
  // T-143 fix round 1 (I-4, concern 4).
  lockedUseDetails: 'The details of this file cannot be changed now.',
  typeFixed: 'The type of this file was set where it was added, so it stays as it is.',
  typeGeneral: 'Choose one of the Evidence Vault types: Document, Screenshot, Confirmation, Analysis or Other.',
};

/** T-143 fix round 1 (concern 4): the Vault's own types (src/lib/evidenceDetails.ts VAULT_FILE_TYPES; a test keeps them equal). */
const VAULT_FILE_TYPES = new Set(['document', 'screenshot', 'confirmation', 'analysis', 'other']);
/** A file with no type counts as one of the Vault's own. */
const isVaultFileType = (type) => !String(type ?? '').trim() || VAULT_FILE_TYPES.has(String(type));
/** The details "Edit details" changes. */
const DETAIL_FIELDS = ['name', 'file_type', 'workpaper_ref'];

/**
 * T-143 (lane B): a change of an existing Vault row's details. The name stays a usable file name (the screens' rule,
 * src/lib/evidenceLinks.ts isUsableFileName) and keeps its ending, so a renamed file never opens as another type; the
 * size and kind of the stored bytes never change (rule 6). Plain words, or null.
 */
function fileDetailsError(old, next) {
  if (['file_size', 'mime_type'].some((key) => String(old[key] ?? '') !== String(next[key] ?? ''))) return MESSAGES.noReplace;
  // Fix round 1 (concern 4): a module's own type stays; the Vault's own types change only among themselves.
  if (String(old.file_type ?? '') !== String(next.file_type ?? '')) {
    if (!isVaultFileType(old.file_type)) return MESSAGES.typeFixed;
    if (!VAULT_FILE_TYPES.has(String(next.file_type ?? ''))) return MESSAGES.typeGeneral;
  }
  if (String(old.name ?? '') === String(next.name ?? '')) return null;
  const name = typeof next.name === 'string' ? next.name : '';
  const ending = extensionOf(name);
  if (!name.trim() || !name.slice(0, name.length - ending.length).trim()) return MESSAGES.nameEmpty;
  if (name.length > 200 || /[\\/:*?"<>|\x00-\x1f]/.test(name) || /[. ]$/.test(name) || name === '.' || name === '..') return MESSAGES.nameUnusable;
  return ending === extensionOf(String(old.name ?? '')) ? null : MESSAGES.keepEnding;
}

/**
 * T-141 step 1: the only types handed to the system's default application (PDF, common images, Word, Excel,
 * PowerPoint, text, CSV). Decided by the extension of the stored file, which is what the system uses to pick the
 * application. Anything else (executables, scripts, shortcuts, macro-enabled documents, unknown) is downloaded.
 */
const OPENABLE_EXTENSIONS = new Set([
  '.pdf',
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.tif', '.tiff',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.txt', '.csv',
]);

/** The lower-case extension of the last path segment ('' when none). */
function extensionOf(filePath) {
  const name = String(filePath).split(/[\\/]/).pop() || '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

const isOpenableName = (filePath) => OPENABLE_EXTENSIONS.has(extensionOf(filePath));

/**
 * T-141 step 1, fix round 1: the types that may go into the Evidence Vault, checked again here for every write of an
 * evidence_files row through the query channel. The same list as ALLOWED_UPLOAD_EXTENSIONS in src/lib/evidenceLinks.ts
 * (a test keeps the two equal). E-mail, zip and macro workbooks may be stored but are never opened (download only).
 */
const UPLOAD_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg',
  '.gif', '.bmp', '.tif', '.tiff', '.webp', '.csv', '.txt', '.ppt', '.pptx',
  '.msg', '.eml', '.zip', '.xlsm',
]);
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/**
 * Types an application may open with macros or formulas: opened only from a copy that carries the mark of the web
 * (so Office uses Protected View and blocks macros); when the mark cannot be written they are downloaded instead.
 */
const NEEDS_MARK_EXTENSIONS = new Set(['.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.csv']);

/**
 * PR #167's seal rule (sqlite-authorization isSealedEvidence), merged and used. The local rule (locked, or approved)
 * is kept only so a delete never fails open should that helper go; its own test keeps the two equal.
 */
function isSealedFile(file) {
  if (typeof authorization.isSealedEvidence === 'function') return Boolean(authorization.isSealedEvidence(file));
  return Boolean(Number(file?.locked)) || file?.approval_stage === 'approved';
}
/**
 * The words for a refused delete of a sealed file: always about deleting (#167's message speaks of changing it,
 * which a delete screen should not say). One wording for the service's delete check, its delete and file-delete.
 */
const sealedMessage = () => MESSAGES.sealed;
/** The words for a change refused on a sealed file: #167's own (main.cjs's evidenceWrite says the same). */
const sealedChangeMessage = () => authorization.SEALED_EVIDENCE_MESSAGE || MESSAGES.sealedChange;

/** A refusal with a reason and plain words; thrown inside transactions so they roll back. */
class Refusal extends Error {
  constructor(reason, message, extra = {}) {
    super(message);
    this.reason = reason;
    this.extra = extra;
  }
}

const fail = (reason, message, extra = {}) => ({ ok: false, reason, message, ...extra });
const isTrue = (value) => value === true || value === 1 || value === '1' || value === 'true';
/** T-143 fix round 1 (M-1): a review note's `locked` as the screen reads it (Boolean(Number(...))), or as isTrue does. */
const isNoteLocked = (value) => isTrue(value) || Boolean(Number(value));
const text = (value) => (typeof value === 'string' && value ? value : null);

/** One transaction on better-sqlite3 and node:sqlite alike; nests safely. */
function inTransaction(db, work) {
  db.exec('SAVEPOINT evidence_links');
  try {
    const out = work();
    db.exec('RELEASE evidence_links');
    return out;
  } catch (error) {
    db.exec('ROLLBACK TO evidence_links');
    db.exec('RELEASE evidence_links');
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Place kinds
// ---------------------------------------------------------------------------

const KINDS = new Map();

/**
 * Register a place kind. `resolve(db, id)` returns null when the place does not exist, otherwise
 * { engagementId, label, route, locked } plus what its storage needs. `storage` is 'generic' unless given.
 * `exists(db, id)` (optional): whether the record is there at all, by its primary key, whatever resolve says. Only a
 * use whose record is truly absent (or whose kind is unknown) is freed: it does not block a delete and a Manager or
 * above may remove it. Without `exists`, a use that does not resolve stays locked (fail closed).
 * Returns a function that removes the kind again (for tests).
 */
function registerPlaceKind(def) {
  if (!def || typeof def.kind !== 'string' || !def.kind || typeof def.resolve !== 'function' || typeof def.module !== 'string') {
    throw new Error('A place kind needs kind, module and resolve.');
  }
  const entry = { storage: 'generic', lockedMessage: 'This is locked.', ...def };
  if (!STORAGES[entry.storage]) throw new Error(`Unknown link storage: ${entry.storage}`);
  KINDS.set(entry.kind, entry);
  return () => { if (KINDS.get(entry.kind) === entry) KINDS.delete(entry.kind); };
}

/** exists(db, id) for a kind whose id is its table's primary key. */
const rowExists = (table) => (db, id) => Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(String(id)));

const programRoute = (programId) => `/audit-execution?program=${encodeURIComponent(programId)}`;
// T-143 (lane A): a line item or a box opens at that place; the screen reads ?section= and ?box= (the same address as
// src/lib/auditExecutionPlaces.ts executionRoute).
const executionRoute = (programId, sectionId, boxId) => {
  const params = new URLSearchParams({ program: String(programId) });
  if (sectionId) params.set('section', String(sectionId));
  if (sectionId && boxId) params.set('box', String(boxId));
  return `/audit-execution?${params.toString()}`;
};

// Audit Execution: the execution, a line item (section) or a box. Labels as Global Search names them.
const AUDIT_EXECUTION = 'Audit Execution';

function resolveProgram(db, id) {
  const row = db.prepare('SELECT id, engagement_id, name FROM audit_programs_new WHERE id = ?').get(id);
  if (!row) return null;
  return { engagementId: row.engagement_id, label: row.name, route: programRoute(row.id), locked: false,
    programId: row.id, sectionId: null, boxId: null };
}

// T-143 closing wave (D-5): a box's and a line item's name as the screen shows it, never an id. A box shows its title
// (an older title as the screen renames it: src/types/auditExecution.ts LEGACY_BOX_HEADER_MAP, a test keeps them
// equal); with no title, its place, "Box 3", and a line item with no name "Line item 2".
const LEGACY_BOX_HEADERS = {
  'Accounting Policies and Relevant Disclosures': 'Purpose',
  'Substantive Analytical Procedures': 'Procedure',
  'Working Paper Reference': 'Source of Working',
  'Source': 'Source of Working',
  'Auditor Conclusion': 'Conclusion',
};

/** 1-based place of a row among its siblings, in the screen's order ("order", then id). */
function placeAmong(db, table, parentColumn, row) {
  return db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${parentColumn} = ? AND ("order" < ? OR ("order" = ? AND id < ?))`)
    .get(row.parent, row.order ?? 0, row.order ?? 0, row.id).n + 1;
}

function lineItemName(db, { id, name, programId, order }) {
  const own = String(name ?? '').trim();
  return own || `Line item ${placeAmong(db, 'audit_program_sections', 'audit_program_id', { id, parent: programId, order })}`;
}

function boxName(db, { id, header, sectionId, order }) {
  const own = String(header ?? '').trim();
  if (own) return Object.prototype.hasOwnProperty.call(LEGACY_BOX_HEADERS, own) ? LEGACY_BOX_HEADERS[own] : own;
  return `Box ${placeAmong(db, 'audit_program_boxes', 'section_id', { id, parent: sectionId, order })}`;
}

const BOX_ROW_SQL = `SELECT b.id, b.header, b.locked, b."order" AS box_order, s.id AS section_id, s.name AS section_name,
    s."order" AS section_order, p.id AS program_id, p.engagement_id
  FROM audit_program_boxes b JOIN audit_program_sections s ON s.id = b.section_id
  JOIN audit_programs_new p ON p.id = s.audit_program_id WHERE b.id = ?`;

/** "Line item › Box" names of a box row read with BOX_ROW_SQL. */
function boxNamesOf(db, row) {
  return {
    lineItem: lineItemName(db, { id: row.section_id, name: row.section_name, programId: row.program_id, order: row.section_order }),
    box: boxName(db, { id: row.id, header: row.header, sectionId: row.section_id, order: row.box_order }),
  };
}

function resolveSection(db, id) {
  const row = db.prepare(`SELECT s.id, s.name, s.locked, s."order" AS section_order, p.id AS program_id, p.engagement_id
    FROM audit_program_sections s JOIN audit_programs_new p ON p.id = s.audit_program_id WHERE s.id = ?`).get(id);
  if (!row) return null;
  const label = lineItemName(db, { id: row.id, name: row.name, programId: row.program_id, order: row.section_order });
  return { engagementId: row.engagement_id, label, route: executionRoute(row.program_id, row.id), locked: isTrue(row.locked),
    programId: row.program_id, sectionId: row.id, boxId: null };
}

function resolveBox(db, id) {
  const row = db.prepare(BOX_ROW_SQL).get(id);
  if (!row) return null;
  const names = boxNamesOf(db, row);
  return { engagementId: row.engagement_id, label: boxPlaceName(names.lineItem, names.box), route: executionRoute(row.program_id, row.section_id, row.id),
    locked: isTrue(row.locked), programId: row.program_id, sectionId: row.section_id, boxId: row.id };
}

// Tax Audit: id is the clause response row. Locked as the Tax Audit screen decides it (TaxAudit.tsx ClauseEditor,
// taxAuditForm26Review.ts isRowLocked): the row is locked, or its state is approved or locked.
const FORM3CD_WORKPAPER_PREFIX = 'TA-3CD-';
const FORM26_WORKPAPER_PREFIX = 'TA-F26-';

function resolveClause(db, id) {
  const row = db.prepare(`SELECT r.id, r.clause_key, r.clause_no, r.locked, r.review_status, r.workpaper_ref,
      r.statutory_version, r.tax_audit_id, ta.statutory_version AS audit_version, ta.engagement_id, e.financial_year
    FROM tax_audit_clause_responses r JOIN tax_audit_engagements ta ON ta.id = r.tax_audit_id
    LEFT JOIN engagements e ON e.id = ta.engagement_id WHERE r.id = ?`).get(id);
  if (!row) return null;
  // The same rule as Global Search: only a row of the form the screen shows for this year opens at its clause.
  const opens = row.statutory_version === row.audit_version && taxRowOpensOnScreen(row);
  const isForm26 = typeof row.clause_key === 'string' && row.clause_key.startsWith('f26_');
  // A row of its own audit's form that the screen does not open for this year: the Form 3CD draft kept after the
  // conversion to Form No. 26, which the screen shows read only ("View the earlier 3CD draft"). Fix round 5 (I-8): no
  // new file goes there, but it is not locked, so its links can still be removed and a file used only there deleted.
  const keptDraft = row.statutory_version === row.audit_version && !opens && !isForm26;
  return {
    engagementId: row.engagement_id,
    label: keptDraft ? `${clausePlaceName(row.clause_no)} (Form 3CD draft, converted to Form No. 26)` : clausePlaceName(row.clause_no),
    route: opens ? `/tax-audit?clause=${encodeURIComponent(row.clause_key)}` : '/tax-audit',
    locked: isTrue(row.locked) || row.review_status === 'approved' || row.review_status === 'locked',
    taxAuditId: row.tax_audit_id,
    clauseKey: row.clause_key,
    workpaperRef: row.workpaper_ref || `${isForm26 ? FORM26_WORKPAPER_PREFIX : FORM3CD_WORKPAPER_PREFIX}${row.clause_no}`,
    // Review I-3: files go only on a clause of the audit's own form, never on a Form No. 26 table's own row
    // (f26_t_*) or a row kept from another statutory version. list and remove still work, so stray links can go.
    notAddable: keptDraft ? MESSAGES.keptDraft
      : (typeof row.clause_key === 'string' && row.clause_key.startsWith('f26_t_')) || row.statutory_version !== row.audit_version
        ? MESSAGES.clauseOnly : null,
  };
}

// ---------------------------------------------------------------------------
// Storages. Each: list, has, insert, remove (for one place) and uses / removeAllForFile (for one file).
// A list row: { linkId, fileId, file (evidence row or null), name, addedBy, addedAt }.
// ---------------------------------------------------------------------------

function attachmentWhere(target) {
  if (target.boxId) return { sql: 'a.box_id = ?', params: [target.boxId] };
  if (target.sectionId) return { sql: 'a.section_id = ? AND a.box_id IS NULL', params: [target.sectionId] };
  return { sql: 'a.audit_program_id = ? AND a.section_id IS NULL AND a.box_id IS NULL', params: [target.programId] };
}

function attachmentPlace(row) {
  if (row.box_id) return { kind: 'ae-box', id: String(row.box_id) };
  if (row.section_id) return { kind: 'ae-section', id: String(row.section_id) };
  return { kind: 'ae-program', id: String(row.audit_program_id) };
}

const MISSING_PREFIX = 'missing:';

const STORAGES = {
  // audit_program_attachments: the file is named by file_path, copied columns kept filled as the screen does.
  'audit-program': {
    list(db, target) {
      const where = attachmentWhere(target);
      const rows = db.prepare(`SELECT a.id AS link_id, a.file_name, a.uploaded_by AS added_by, a.uploaded_at AS added_at,
          f.id AS file_id, f.name, f.file_type, f.mime_type, f.file_size, f.file_path, f.engagement_id
        FROM audit_program_attachments a LEFT JOIN evidence_files f ON f.file_path = a.file_path AND f.engagement_id = ?
        WHERE ${where.sql} ORDER BY a.uploaded_at, a.id`).all(target.engagementId, ...where.params);
      return rows.map((row) => ({
        linkId: row.link_id,
        // A row whose Vault file is gone has no file id; it is named by the attachment so it can still be removed.
        fileId: row.file_id ?? `${MISSING_PREFIX}${row.link_id}`,
        file: row.file_id ? row : null,
        name: row.file_id ? row.name : row.file_name,
        addedBy: row.added_by,
        addedAt: row.added_at,
      }));
    },
    has(db, target, file) {
      const where = attachmentWhere(target);
      return Boolean(db.prepare(`SELECT 1 FROM audit_program_attachments a WHERE ${where.sql} AND a.file_path = ?`).get(...where.params, file.file_path));
    },
    insert(db, target, file, userId) {
      db.prepare(`INSERT INTO audit_program_attachments
          (audit_program_id, section_id, box_id, file_name, file_path, file_type, file_size, uploaded_by, is_evidence)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`)
        .run(target.programId, target.sectionId, target.boxId, file.name, file.file_path, file.file_type ?? '', file.file_size ?? 0, userId);
    },
    remove(db, target, fileId) {
      const where = attachmentWhere(target);
      if (fileId.startsWith(MISSING_PREFIX)) {
        return db.prepare(`DELETE FROM audit_program_attachments WHERE id = ? AND id IN (SELECT a.id FROM audit_program_attachments a WHERE ${where.sql})`)
          .run(fileId.slice(MISSING_PREFIX.length), ...where.params).changes;
      }
      const file = db.prepare('SELECT file_path FROM evidence_files WHERE id = ? AND engagement_id = ?').get(fileId, target.engagementId);
      if (!file) return 0;
      return db.prepare(`DELETE FROM audit_program_attachments WHERE id IN (SELECT a.id FROM audit_program_attachments a WHERE ${where.sql} AND a.file_path = ?)`)
        .run(...where.params, file.file_path).changes;
    },
    // Every row naming this file's path, in any assignment: the rows deleteFile removes.
    rowsOfFile(db, file) {
      return db.prepare('SELECT audit_program_id, section_id, box_id FROM audit_program_attachments WHERE file_path = ?')
        .all(file.file_path).map(attachmentPlace);
    },
    // rowsOfFile for every Vault file of one assignment at once (usage).
    rowsOfEngagement(db, engagementId) {
      return db.prepare(`SELECT f.id AS file_id, a.audit_program_id, a.section_id, a.box_id FROM audit_program_attachments a
        JOIN evidence_files f ON f.file_path = a.file_path WHERE f.engagement_id = ?`)
        .all(engagementId).map((row) => ({ fileId: row.file_id, place: attachmentPlace(row) }));
    },
    hasAnyForFile(db, file) {
      return Boolean(db.prepare('SELECT 1 FROM audit_program_attachments WHERE file_path = ?').get(file.file_path));
    },
    removeAllForFile(db, file) {
      // Every row naming this path goes: none may point at nothing once the file is deleted.
      db.prepare('DELETE FROM audit_program_attachments WHERE file_path = ?').run(file.file_path);
    },
  },

  'tax-clause': {
    list(db, target) {
      return db.prepare(`SELECT l.id AS link_id, l.evidence_file_id, l.linked_by AS added_by, l.linked_at AS added_at,
          f.id AS file_id, f.name, f.file_type, f.mime_type, f.file_size, f.file_path, f.engagement_id
        FROM tax_audit_clause_evidence l LEFT JOIN evidence_files f ON f.id = l.evidence_file_id
        WHERE l.clause_response_id = ? ORDER BY l.linked_at, l.id`).all(target.place.id)
        .map((row) => ({ linkId: row.link_id, fileId: row.evidence_file_id, file: row.file_id ? row : null, name: row.name ?? '', addedBy: row.added_by, addedAt: row.added_at }));
    },
    has(db, target, file) {
      return Boolean(db.prepare('SELECT 1 FROM tax_audit_clause_evidence WHERE clause_response_id = ? AND evidence_file_id = ?').get(target.place.id, file.id));
    },
    insert(db, target, file, userId) {
      db.prepare(`INSERT INTO tax_audit_clause_evidence (tax_audit_id, clause_response_id, clause_key, evidence_file_id, workpaper_ref, linked_by)
        VALUES (?, ?, ?, ?, ?, ?)`).run(target.taxAuditId, target.place.id, target.clauseKey, file.id, target.workpaperRef, userId);
    },
    remove(db, target, fileId) {
      return db.prepare('DELETE FROM tax_audit_clause_evidence WHERE clause_response_id = ? AND evidence_file_id = ?').run(target.place.id, fileId).changes;
    },
    rowsOfFile(db, file) {
      return db.prepare('SELECT clause_response_id FROM tax_audit_clause_evidence WHERE evidence_file_id = ?')
        .all(file.id).map((row) => ({ kind: 'tax-clause', id: String(row.clause_response_id) }));
    },
    rowsOfEngagement(db, engagementId) {
      return db.prepare(`SELECT l.evidence_file_id, l.clause_response_id FROM tax_audit_clause_evidence l
        JOIN evidence_files f ON f.id = l.evidence_file_id WHERE f.engagement_id = ?`)
        .all(engagementId).map((row) => ({ fileId: row.evidence_file_id, place: { kind: 'tax-clause', id: String(row.clause_response_id) } }));
    },
    hasAnyForFile(db, file) {
      return Boolean(db.prepare('SELECT 1 FROM tax_audit_clause_evidence WHERE evidence_file_id = ?').get(file.id));
    },
    removeAllForFile(db, file) {
      db.prepare('DELETE FROM tax_audit_clause_evidence WHERE evidence_file_id = ?').run(file.id);
    },
  },

  generic: {
    list(db, target) {
      return db.prepare(`SELECT l.id AS link_id, l.evidence_file_id, l.created_by AS added_by, l.created_at AS added_at,
          f.id AS file_id, f.name, f.file_type, f.mime_type, f.file_size, f.file_path, f.engagement_id
        FROM evidence_file_links l LEFT JOIN evidence_files f ON f.id = l.evidence_file_id
        WHERE l.place_kind = ? AND l.place_id = ? ORDER BY l.created_at, l.id`).all(target.place.kind, target.place.id)
        .map((row) => ({ linkId: row.link_id, fileId: row.evidence_file_id, file: row.file_id ? row : null, name: row.name ?? '', addedBy: row.added_by, addedAt: row.added_at }));
    },
    has(db, target, file) {
      return Boolean(db.prepare('SELECT 1 FROM evidence_file_links WHERE evidence_file_id = ? AND place_kind = ? AND place_id = ?')
        .get(file.id, target.place.kind, target.place.id));
    },
    insert(db, target, file, userId) {
      db.prepare('INSERT INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(target.engagementId, file.id, target.place.kind, target.place.id, userId);
    },
    remove(db, target, fileId) {
      return db.prepare('DELETE FROM evidence_file_links WHERE evidence_file_id = ? AND place_kind = ? AND place_id = ?')
        .run(fileId, target.place.kind, target.place.id).changes;
    },
    rowsOfFile(db, file) {
      return db.prepare('SELECT place_kind, place_id FROM evidence_file_links WHERE evidence_file_id = ?')
        .all(file.id).map((row) => ({ kind: row.place_kind, id: String(row.place_id) }));
    },
    rowsOfEngagement(db, engagementId) {
      return db.prepare(`SELECT l.evidence_file_id, l.place_kind, l.place_id FROM evidence_file_links l
        JOIN evidence_files f ON f.id = l.evidence_file_id WHERE f.engagement_id = ?`)
        .all(engagementId).map((row) => ({ fileId: row.evidence_file_id, place: { kind: row.place_kind, id: String(row.place_id) } }));
    },
    hasAnyForFile(db, file) {
      return Boolean(db.prepare('SELECT 1 FROM evidence_file_links WHERE evidence_file_id = ?').get(file.id));
    },
    removeAllForFile(db, file) {
      db.prepare('DELETE FROM evidence_file_links WHERE evidence_file_id = ?').run(file.id);
    },
  },
};

registerPlaceKind({ kind: 'ae-program', storage: 'audit-program', module: AUDIT_EXECUTION, lockedMessage: MESSAGES.boxLocked, resolve: resolveProgram, exists: rowExists('audit_programs_new') });
registerPlaceKind({ kind: 'ae-section', storage: 'audit-program', module: AUDIT_EXECUTION, lockedMessage: MESSAGES.lineItemLocked, resolve: resolveSection, exists: rowExists('audit_program_sections') });
registerPlaceKind({ kind: 'ae-box', storage: 'audit-program', module: AUDIT_EXECUTION, lockedMessage: MESSAGES.boxLocked, resolve: resolveBox, exists: rowExists('audit_program_boxes') });
registerPlaceKind({ kind: 'tax-clause', storage: 'tax-clause', module: 'Tax Audit', lockedMessage: MESSAGES.clauseLocked, resolve: resolveClause, exists: rowExists('tax_audit_clause_responses') });

// T-141 step 4, CARO 2020 working papers (Audit Report screen). id = caro_clause_responses.id, the saved answer of one
// row (clause_id "3(i)(a)(A)") of one engagement's report; the screen saves the row first when it has none. Locked as
// the screen decides it: AuditReport.tsx passes audit_report_setup.locked (set by "Finalize Report") to CARONavigator.
// The Audit Report screen cannot be opened at a tab or clause today, so the route is the screen's own.
// Deleting a row removes its links: trigger caro_clause_responses_remove_evidence_links (04_audit_report_tables.sql).
const CARO_REPORT_LOCKED = 'This audit report is locked.';

function resolveCaroClause(db, id) {
  const row = db.prepare('SELECT id, clause_id, engagement_id FROM caro_clause_responses WHERE id = ?').get(id);
  if (!row) return null;
  // Main's rule (engagement-locks.cjs isFinalisedReport): the setup row is locked, or its status is finalized/locked.
  // Step 15: the Audit Report screen opens the tab ?tab= names (batch B), so a CARO place opens its CARO tab.
  return { engagementId: row.engagement_id, label: `CARO 2020 · Clause ${row.clause_id}`, route: '/audit-report?tab=caro',
    locked: engagementLocks.isFinalisedReport(db, row.engagement_id) };
}

registerPlaceKind({ kind: 'caro-clause', module: 'Audit Report', lockedMessage: CARO_REPORT_LOCKED, resolve: resolveCaroClause, exists: rowExists('caro_clause_responses') });

// Fix round 6: a Staff unlock of a finalised report gets main's own words (engagement-locks.cjs FINAL_MESSAGE: the
// report is finalised, and a Manager, Partner or Admin must unlock it, with a reason), so this door and main's never
// disagree (T-003 :1210 expects "finalised").
const CARO_UNLOCK_ROLE = engagementLocks.FINAL_MESSAGE;
const CARO_REPORT_LOCKED_FIRST = 'The audit report is locked. Unlock it first.';

/**
 * Query-channel doors for CARO (review I-4, I-5), stricter only:
 * - a CARO row of a locked report is not deleted (its working-paper links would go with it, by trigger);
 * - the report lock (audit_report_setup.locked) is lifted only by Manager and above (the screen's rule,
 *   AuditReport.tsx canUnlock, is Partner or Manager; Admin is allowed here as everywhere else in the main process);
 * - a locked setup row is not deleted or moved to another engagement (either would unlock every CARO row).
 * A row this user may not see is left to main.cjs's own access refusal.
 */
function caroReportRefusal(db, context, { table, action, data, whereSql = '', params = [], onConflict }) {
  const visible = (row) => rowIsAuthorized(db, context, table, row);
  const targets = action === 'update' || action === 'delete' ? db.prepare(`SELECT * FROM "${table}"${whereSql}`).all(...params) : [];
  if (targets.some((row) => !visible(row))) return null;
  if (table === 'caro_clause_responses') {
    if (action !== 'delete') return null;
    return targets.some((row) => resolveCaroClause(db, String(row.id))?.locked) ? CARO_REPORT_LOCKED : null;
  }
  // audit_report_setup
  if (action === 'delete') return targets.some((row) => isTrue(row.locked)) ? CARO_REPORT_LOCKED_FIRST : null;
  const rows = [data].flat().filter((row) => row && typeof row === 'object' && !Array.isArray(row));
  let pairs = [];
  if (action === 'update') pairs = targets.map((old) => ({ old, change: rows[0] || {} }));
  else if (action === 'upsert') {
    const columns = typeof onConflict === 'string' ? onConflict.split(',').map((c) => c.trim()).filter(Boolean) : ['id'];
    pairs = rows.map((change) => ({
      change,
      old: columns.every((c) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(c) && change[c] != null)
        ? db.prepare(`SELECT * FROM "${table}" WHERE ${columns.map((c) => `"${c}" = ?`).join(' AND ')}`).get(...columns.map((c) => change[c])) || null
        : null,
    }));
  }
  for (const { old, change } of pairs) {
    if (!old || !isTrue(old.locked)) continue;
    if ('engagement_id' in change && change.engagement_id !== old.engagement_id) return CARO_REPORT_LOCKED_FIRST;
    if ('locked' in change && !isTrue(change.locked) && !context.isManagerOrAbove) return CARO_UNLOCK_ROLE;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Shared steps
// ---------------------------------------------------------------------------

/** The place, checked: a known kind, existing, and in an assignment this user may open. */
function targetOf(db, context, place) {
  if (!place || typeof place !== 'object' || typeof place.kind !== 'string' || !text(place.id)) {
    throw new Refusal('not-found', MESSAGES.placeGone);
  }
  const def = KINDS.get(place.kind);
  if (!def) throw new Refusal('unknown-kind', MESSAGES.unknownKind);
  const resolved = def.resolve(db, place.id);
  if (!resolved || !resolved.engagementId) throw new Refusal('not-found', MESSAGES.placeGone);
  if (!hasEngagementAccess(db, context, resolved.engagementId)) throw new Refusal('no-access', MESSAGES.noPermission);
  const lock = placeLock(db, def, resolved);
  return { ...resolved, ...lock, def, storage: STORAGES[def.storage], place: { kind: def.kind, id: place.id } };
}

/**
 * Whether a place is locked, and the words: a closed assignment first (main's rule, engagement-locks.cjs: read only
 * until a Manager or above reopens it), then the place's own lock (its kind's words, or the place's own).
 */
function placeLock(db, def, resolved, closedCache = null) {
  const id = resolved.engagementId;
  let closed = closedCache?.get(id);
  if (closed === undefined) {
    closed = engagementLocks.isClosedEngagement(db, id);
    closedCache?.set(id, closed);
  }
  if (closed) return { locked: true, lockedMessage: engagementLocks.CLOSED_MESSAGE };
  if (resolved.locked) return { locked: true, lockedMessage: resolved.lockedMessage || def.lockedMessage, finished: Boolean(resolved.finished) };
  return { locked: false, lockedMessage: null };
}

/** The Vault row of a file this user may open. */
function fileOf(db, context, fileId) {
  const file = text(fileId) ? db.prepare('SELECT * FROM evidence_files WHERE id = ?').get(fileId) : null;
  if (!file) throw new Refusal('not-found', MESSAGES.fileGone);
  if (!hasEngagementAccess(db, context, file.engagement_id)) throw new Refusal('no-access', MESSAGES.noPermission);
  return file;
}

// Whole-branch review C-1 and its re-check: a use whose record is truly absent (checked by id) or whose kind is unknown
// points nowhere: it is shown, does not block a delete, and a Manager or above may remove it. A use that does not
// resolve while its record is there, or that resolves to another assignment, fails closed: it counts as locked and is
// never named or opened from here.
const GONE_USE = { module: 'Evidence Vault', label: 'A record that no longer exists', route: '', locked: false };
const ORPHAN_USE = { module: 'Evidence Vault', label: 'A record not shown in this assignment', route: '', locked: true };
/** True when the use points nowhere: its kind is unknown, or its record is absent by its primary key. */
const pointsNowhere = (db, def, id) => !def || (typeof def.exists === 'function' && !def.exists(db, id));
const ELSEWHERE_LABEL = 'Another assignment';
const useKey = (use) => `${use.kind}:${use.id}`;

/**
 * Every place a Vault file is linked: one entry for each place any storage holds a link row for, so exactly the rows
 * deleteFile removes. A place that no longer exists (or of a kind not registered) is "A record that no longer exists";
 * a place in another assignment is shown without its name. Locked only counts in the file's own assignment.
 */
function usesOfFile(db, file, options = {}) {
  return usesFromPlaces(db, file, Object.values(STORAGES).flatMap((storage) => storage.rowsOfFile(db, file)), new Map(), options);
}

/**
 * usesOfFile for every Vault file of one assignment: one query per storage, each place resolved once.
 * Returns { fileId: uses } for the files used somewhere; the same lists usesOfFile gives.
 */
function usesOfEngagement(db, engagementId, removable = null, { managerOrAbove = false, reasons = null } = {}) {
  const files = db.prepare('SELECT * FROM evidence_files WHERE engagement_id = ?').all(engagementId);
  const placesOf = new Map(files.map((file) => [file.id, []]));
  for (const storage of Object.values(STORAGES)) {
    for (const row of storage.rowsOfEngagement(db, engagementId)) placesOf.get(row.fileId)?.push(row.place);
  }
  const resolveCache = new Map();
  const out = {};
  for (const file of files) {
    const places = placesOf.get(file.id);
    if (places.length === 0) continue;
    const keys = removable ? new Set() : null;
    const why = reasons ? new Map() : null;
    const finished = reasons ? new Set() : null;
    out[file.id] = usesFromPlaces(db, file, places, resolveCache, { removableOut: keys, managerOrAbove, reasonsOut: why, finishedOut: finished });
    if (keys?.size) removable[file.id] = [...keys].sort();
    if (why?.size) reasons[file.id] = Object.fromEntries([...why].map(([key, text]) => [key, { text, finished: finished.has(key) }]));
  }
  return out;
}

/**
 * options: removableOut (a Set given the keys this user may remove now), managerOrAbove (a use that points nowhere is
 * removable by a Manager or above only), reasonsOut (a Map given, for each locked use, its kind's own plain reason).
 */
function usesFromPlaces(db, file, places, resolveCache = new Map(), { removableOut = null, managerOrAbove = false, reasonsOut = null, finishedOut = null } = {}) {
  const out = new Map();
  const closedCache = new Map();
  const closed = engagementLocks.isClosedEngagement(db, file.engagement_id);
  for (const link of places) {
    const key = useKey(link);
    if (out.has(key)) continue;
    const def = KINDS.get(link.kind);
    if (!resolveCache.has(key)) resolveCache.set(key, def ? def.resolve(db, link.id) : null);
    const resolved = resolveCache.get(key);
    if (!resolved && pointsNowhere(db, def, link.id)) {
      out.set(key, { kind: link.kind, id: link.id, ...GONE_USE });
      if (managerOrAbove && !closed) removableOut?.add(key);
    } else if (!resolved) {
      out.set(key, { kind: link.kind, id: link.id, ...ORPHAN_USE });
      reasonsOut?.set(key, MESSAGES.strayUse);
    } else if (resolved.engagementId !== file.engagement_id) {
      out.set(key, { kind: link.kind, id: link.id, module: def.module, label: ELSEWHERE_LABEL, route: '', locked: true });
      reasonsOut?.set(key, MESSAGES.elsewhereUse);
    } else {
      const { locked, lockedMessage, finished } = placeLock(db, def, resolved, closedCache);
      out.set(key, { kind: def.kind, id: link.id, module: def.module, label: resolved.label, route: resolved.route, locked });
      if (locked && finished) finishedOut?.add(key);
      if (locked) reasonsOut?.set(key, lockedMessage);
      else removableOut?.add(key);
    }
  }
  return [...out.values()].sort(byPlace);
}

/** "This review note is cleared." -> "this review note is cleared." (a reason after a place's name). */
const lowerFirst = (value) => (/^[A-Z][a-z]/.test(value) ? value[0].toLowerCase() + value.slice(1) : value);

/** The refusal of a delete: each blocking place by name, with its kind's own plain reason (one rule for every kind). */
function lockedUseMessage(uses, reasons, head = MESSAGES.lockedUse) {
  const lines = uses.filter((use) => use.locked).map((use) => `${use.module} · ${use.label}: ${lowerFirst(reasons.get(useKey(use)) || MESSAGES.placeLockedPlain)}`);
  return `${head} ${lines.join(' ')}`;
}

/**
 * T-143 fix round 1 (M-2): Audit Execution's attachments keep a copy of the Vault file's name (the export's
 * "Attachments" sheet and Global Search read it). main.cjs calls this in the same transaction as a Vault rename, so the
 * copy follows. Returns the number of attachments renamed.
 */
function renameCopiedNames(db, old, next) {
  if (!old || typeof next?.name !== 'string' || next.name === old.name || !text(old.file_path)) return 0;
  return db.prepare(`UPDATE audit_program_attachments SET file_name = ? WHERE file_path = ?
    AND audit_program_id IN (SELECT id FROM audit_programs_new WHERE engagement_id = ?)`).run(next.name, old.file_path, old.engagement_id).changes;
}

/**
 * T-143 closing wave (item 17): the activity entry of a change to a Vault file's details (name, type, reference),
 * written by main.cjs in the same transaction as the update, whatever path sent it (the Vault's "Edit details" or any
 * other write through the query channel). One place: the screen no longer writes its own. Same words as the screen
 * wrote: a rename names the old name too. Returns true when an entry was written.
 */
function logDetailsChange(db, context, old, next) {
  if (!old || !context?.userId || !DETAIL_FIELDS.some((key) => key in (next || {}) && String(old[key] ?? '') !== String(next[key] ?? ''))) return false;
  const renamed = typeof next.name === 'string' && next.name !== old.name;
  const what = renamed ? `${next.name} (renamed from ${old.name})` : old.name;
  const person = db.prepare('SELECT full_name, email FROM profiles WHERE user_id = ?').get(context.userId);
  db.prepare(`INSERT INTO activity_logs (user_id, user_name, action, entity, entity_id, engagement_id, details)
    VALUES (?, ?, 'Edited details', 'Evidence', ?, ?, ?)`)
    .run(context.userId, text(person?.full_name) || person?.email || 'Unknown', old.id, old.engagement_id || null, `Edited the details of file: ${what}`);
  return true;
}

/**
 * T-143 fix round 1 (I-4): a file used in a locked or approved place keeps its name, type and reference, as its delete
 * is refused (the same uses and reasons). Null when no detail changes or no use is locked.
 */
function lockedUseDetailsError(db, old, next) {
  if (!DETAIL_FIELDS.some((key) => String(old[key] ?? '') !== String(next[key] ?? ''))) return null;
  const reasons = new Map();
  const uses = usesOfFile(db, old, { reasonsOut: reasons });
  return uses.some((use) => use.locked) ? lockedUseMessage(uses, reasons, MESSAGES.lockedUseDetails) : null;
}

/**
 * For Global Search (step 15): the places a Vault file is used that its result can open, in the service's own words
 * and routes, for every registered kind. Only places of the file's own assignment that still exist (a place elsewhere
 * or gone has no route). The caller has already checked the user may see the file's assignment.
 */
function openableUsesOfFile(db, fileId) {
  const file = text(fileId) ? db.prepare('SELECT * FROM evidence_files WHERE id = ?').get(fileId) : null;
  if (!file) return [];
  return usesOfFile(db, file)
    .filter((use) => use.route)
    .map(({ kind, id, module, label, route }) => ({ kind, id, module, label, route }));
}

const byPlace = (a, b) => a.module.localeCompare(b.module) || a.label.localeCompare(b.label) || a.id.localeCompare(b.id);

/** True when any storage still links this Vault row. */
function fileHasLinks(db, file) {
  return Object.values(STORAGES).some((storage) => storage.hasAnyForFile(db, file));
}

/** Names of the people who added links; the hidden support account is named only to itself, as on other screens. */
function personNames(db, context) {
  const cache = new Map();
  return (userId) => {
    if (!userId) return null;
    if (!cache.has(userId)) {
      const person = db.prepare('SELECT full_name, email, is_hidden FROM profiles WHERE user_id = ?').get(userId);
      const hidden = person && Number(person.is_hidden) === 1 && !context.isSupport;
      cache.set(userId, person && !hidden ? (text(person.full_name) || person.email || null) : null);
    }
    return cache.get(userId);
  };
}

// ---------------------------------------------------------------------------
// Opening a copy (fix round 1, review C-1 / I-1): the system application never gets the Vault's own file. Each open
// makes a read-only copy in its own sub-folder of the app's open-copies folder, marked as from the internet
// (Zone.Identifier, ZoneId=3) so Office opens it in Protected View with macros blocked.
// ---------------------------------------------------------------------------

const ZONE_MARK = '[ZoneTransfer]\r\nZoneId=3\r\n';
/** Copies older than this are swept when a new one is made (one still open in a viewer is simply left). */
const OPEN_COPY_MAX_AGE_MS = 60 * 60 * 1000;

/** The name the viewer shows: the Vault name, made safe for a file name, always with the stored file's extension. */
function viewerName(file, ext) {
  let name = String(file.name || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim();
  if (!name || name === '.' || name === '..') name = 'file';
  if (extensionOf(name) !== ext) name = `${name}${ext}`;
  if (name.length > 150) name = `${name.slice(0, 150 - ext.length)}${ext}`;
  return name;
}

/** Writes the mark of the web on a copy and reads it back; false where the file system has no streams. */
function writeZoneMark(copy, platform) {
  if (platform !== 'win32') return false;
  try {
    fs.writeFileSync(`${copy}:Zone.Identifier`, ZONE_MARK);
    return fs.readFileSync(`${copy}:Zone.Identifier`, 'utf8').includes('ZoneId=3');
  } catch {
    return false;
  }
}

/** Makes a viewing copy (or a folder of them) writable again, so Windows lets it be removed (fix round 3). */
function makeWritable(full) {
  const stat = fs.lstatSync(full);
  if (stat.isDirectory()) {
    fs.chmodSync(full, 0o777);
    for (const entry of fs.readdirSync(full)) makeWritable(path.join(full, entry));
  } else if (!stat.isSymbolicLink()) {
    fs.chmodSync(full, 0o666);
  }
}

/** Removes a viewing copy's folder: read-only files are made writable first (rmSync alone fails with EPERM). */
function removeCopyFolder(full) {
  makeWritable(full);
  fs.rmSync(full, { recursive: true, force: true, maxRetries: 2 });
}

/**
 * Removes every sub-folder of the open-copies folder (at start and at quit), or only those older than maxAgeMs.
 * A folder that cannot be removed (a copy still open in a viewer) is logged and tried again next time.
 */
function clearOpenCopies(tempDir, { maxAgeMs = 0, now = Date.now(), log = (...args) => console.error(...args) } = {}) {
  if (!tempDir || !fs.existsSync(tempDir)) return [];
  const left = [];
  for (const entry of fs.readdirSync(tempDir)) {
    const full = path.join(tempDir, entry);
    try {
      if (maxAgeMs > 0 && now - fs.statSync(full).mtimeMs < maxAgeMs) continue;
      removeCopyFolder(full);
    } catch (error) {
      left.push(entry);
      log('Evidence viewing copy could not be removed (it may still be open):', error?.code || error?.message || error);
    }
  }
  return left;
}

/**
 * Puts a viewing copy of `resolved` in its own new sub-folder of tempDir: read-only, marked as from the internet.
 * Returns the copy's path, or null when a type that needs the mark could not be marked (nothing is left behind).
 */
function makeOpenCopy(resolved, file, tempDir, platform, { log, makeReadOnly = (copy) => fs.chmodSync(copy, 0o444) } = {}) {
  const ext = extensionOf(resolved);
  const root = path.resolve(tempDir);
  fs.mkdirSync(root, { recursive: true });
  const dir = path.join(root, crypto.randomUUID());
  clearOpenCopies(root, { maxAgeMs: OPEN_COPY_MAX_AGE_MS, ...(log ? { log } : {}) });
  fs.mkdirSync(dir);
  const copy = path.join(dir, viewerName(file, ext));
  if (!copy.startsWith(root + path.sep)) throw new Error('The viewing copy is outside its folder.');
  fs.copyFileSync(resolved, copy);
  const marked = writeZoneMark(copy, platform);
  if (!marked && NEEDS_MARK_EXTENSIONS.has(ext)) {
    removeCopyFolder(dir);
    return null;
  }
  try {
    makeReadOnly(copy);
  } catch {
    // A copy that could be saved over is not handed out: it is removed and the file is downloaded instead.
    removeCopyFolder(dir);
    return null;
  }
  return copy;
}

/**
 * After a crash between moving a deleted file's bytes aside and the commit, "<name>.deleting-<pid>-<time>" is left.
 * At the first service call of a run: put it back when its row still exists (and nothing took its place), else
 * remove it. Returns what was done, for the log and the tests.
 */
function recoverParkedDeletes(db, evidenceRoot) {
  const done = { restored: [], removed: [] };
  if (!evidenceRoot || !fs.existsSync(evidenceRoot)) return done;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      const match = /^(.*)\.deleting-\d+-\d+$/.exec(entry.name);
      if (!match) continue;
      const original = path.join(dir, match[1]);
      const relative = path.relative(evidenceRoot, original).split(path.sep).join('/');
      const row = findCanonicalEvidenceFile(db, relative);
      if (row && !fs.existsSync(original)) {
        fs.renameSync(full, original);
        done.restored.push(relative);
      } else {
        fs.unlinkSync(full);
        done.removed.push(relative);
      }
    }
  };
  walk(evidenceRoot);
  return done;
}

/** The activity log row of a Vault delete, as useEvidenceFiles wrote it before T-141 (same table, fields, words). */
function logDeleted(db, context, file) {
  const person = db.prepare('SELECT full_name, email FROM profiles WHERE user_id = ?').get(context.userId);
  db.prepare(`INSERT INTO activity_logs (user_id, user_name, action, entity, entity_id, engagement_id, details)
    VALUES (?, ?, 'Deleted', 'Evidence', ?, ?, ?)`)
    .run(context.userId, text(person?.full_name) || person?.email || 'Unknown', file.id, file.engagement_id || null, `Deleted file: ${file.name}`);
}

function guarded(work) {
  return (...args) => {
    try {
      return work(...args);
    } catch (error) {
      if (error instanceof Refusal) return fail(error.reason, error.message, error.extra);
      throw error;
    }
  };
}

// ---------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------

/** The place of a link that points nowhere (unknown kind, or record absent by id), as { kind, id }; else null. */
function goneLink(db, place) {
  const kind = text(place?.kind);
  const id = text(place?.id);
  if (!kind || !id) return null;
  const def = KINDS.get(kind);
  if (def && (def.storage !== 'generic' || def.resolve(db, id))) return null;
  return pointsNowhere(db, def, id) ? { kind, id } : null;
}

/**
 * The operations of the bridge. Each takes (db, context, payload); context is the signed-in user's
 * getAuthorizationContext. `resolveStoragePath(bucket, relativePath)` is main.cjs's own helper (bytes on disk).
 */
function createService({
  resolveStoragePath, log = (...args) => console.error(...args), openPath = null, tempDir = null, platform = process.platform, makeReadOnly,
}) {
  const bytesPath = (file) => {
    try {
      return resolveStoragePath('evidence', file.file_path).resolved;
    } catch {
      return null;
    }
  };
  const bytesMissing = (file) => {
    const resolved = bytesPath(file);
    return !resolved || !fs.existsSync(resolved);
  };

  const list = guarded((db, context, payload) => {
    const target = targetOf(db, context, payload?.place);
    const nameOf = personNames(db, context);
    const canRemove = !target.locked;
    const seen = new Set();
    const links = [];
    for (const row of target.storage.list(db, target)) {
      if (seen.has(row.fileId)) continue;
      seen.add(row.fileId);
      const file = row.file && row.file.engagement_id === target.engagementId ? row.file : null;
      links.push({
        fileId: row.fileId,
        // A Vault row of another assignment is never named here.
        name: file ? file.name : (row.file ? '' : (row.name || '')),
        fileType: file?.file_type ?? null,
        mimeType: file?.mime_type ?? null,
        fileSize: file?.file_size ?? null,
        filePath: file?.file_path ?? '',
        missing: !file || bytesMissing(file),
        addedBy: nameOf(row.addedBy),
        addedAt: row.addedAt ?? null,
        canRemove,
      });
    }
    // Fix round 6: whether the place takes no change now (its own lock, or a closed assignment), in the words of the
    // rule that locks it, so the kit shows the field read only with the reason before anything is tried.
    return { ok: true, links, locked: Boolean(target.locked), lockedMessage: target.locked ? target.lockedMessage : null };
  });

  // T-143 (lane A follow-up): the lists of one Audit Execution (the execution, each line item, each box) in one call,
  // so a large execution does not ask once per box. Each entry is exactly what list gives for that place (without
  // `ok`), or list's refusal; keyed "<kind>:<id>". The execution's own access and existence are checked first.
  const listExecution = guarded((db, context, payload) => {
    const programId = text(payload?.programId);
    targetOf(db, context, { kind: 'ae-program', id: programId });
    const sections = db.prepare('SELECT id FROM audit_program_sections WHERE audit_program_id = ? ORDER BY id').all(programId);
    const boxes = db.prepare(`SELECT b.id FROM audit_program_boxes b JOIN audit_program_sections s ON s.id = b.section_id
      WHERE s.audit_program_id = ? ORDER BY b.id`).all(programId);
    const places = [{ kind: 'ae-program', id: programId }, ...sections.map((row) => ({ kind: 'ae-section', id: String(row.id) })),
      ...boxes.map((row) => ({ kind: 'ae-box', id: String(row.id) }))];
    const lists = {};
    for (const place of places) {
      const answer = list(db, context, { place });
      if (answer.ok) {
        const { ok, ...one } = answer;
        lists[`${place.kind}:${place.id}`] = one;
      } else lists[`${place.kind}:${place.id}`] = answer;
    }
    return { ok: true, lists };
  });

  const usage = guarded((db, context, payload) => {
    const engagementId = text(payload?.engagementId);
    if (!engagementId) throw new Refusal('not-found', MESSAGES.placeGone);
    if (!hasEngagementAccess(db, context, engagementId)) throw new Refusal('no-access', MESSAGES.noPermission);
    // Fix round 6: a closed assignment (main's rule and words) so the Vault offers no upload there.
    const closed = engagementLocks.isClosedEngagement(db, engagementId);
    // Fix round 6: `removable`, the uses this user may take the file off now ("kind:id" by file id), by the same rule
    // as list's canRemove (a place of this assignment that is not locked), so the Vault's "Used in" offers "Remove
    // from here" exactly where remove succeeds. A place gone or in another assignment is not removable there.
    const removable = {};
    // Closing round: `reasons`, for each place that takes no change, its kind's own words, and whether it is only
    // finished (a cleared review note), so the Vault marks it as the refusal names it.
    const reasons = {};
    const uses = usesOfEngagement(db, engagementId, removable, { managerOrAbove: Boolean(context.isManagerOrAbove), reasons });
    return { ok: true, uses, removable, reasons, closed, closedMessage: closed ? engagementLocks.CLOSED_MESSAGE : null };
  });

  const usageOf = guarded((db, context, payload) => {
    const file = fileOf(db, context, payload?.fileId);
    return { ok: true, uses: usesOfFile(db, file) };
  });

  const add = guarded((db, context, payload) => {
    const target = targetOf(db, context, payload?.place);
    if (target.locked) throw new Refusal('locked', target.lockedMessage);
    if (target.notAddable) throw new Refusal('not-addable', target.notAddable);
    const fileIds = Array.isArray(payload?.fileIds)
      ? [...new Set(payload.fileIds.filter((id) => typeof id === 'string' && id))]
      : [];
    const added = [];
    const already = [];
    const refused = [];
    inTransaction(db, () => {
      for (const fileId of fileIds) {
        const file = db.prepare('SELECT * FROM evidence_files WHERE id = ?').get(fileId);
        if (!file) refused.push({ fileId, message: MESSAGES.fileGone });
        else if (file.engagement_id !== target.engagementId) refused.push({ fileId, message: MESSAGES.otherEngagement });
        else if (target.storage.has(db, target, file)) already.push(fileId);
        else {
          target.storage.insert(db, target, file, context.userId);
          added.push(fileId);
        }
      }
    });
    return { ok: true, added, already, refused };
  });

  const remove = guarded((db, context, payload) => {
    const fileId = text(payload?.fileId);
    const gone = goneLink(db, payload?.place);
    if (gone) {
      // A link that points nowhere (re-check of the final wave): taken off from the Vault's "Used in" by a Manager or above.
      const file = fileOf(db, context, fileId);
      if (!context.isManagerOrAbove) throw new Refusal('role', MESSAGES.noPermission);
      if (engagementLocks.isClosedEngagement(db, file.engagement_id)) throw new Refusal('locked', engagementLocks.CLOSED_MESSAGE);
      const changes = inTransaction(db, () => db.prepare('DELETE FROM evidence_file_links WHERE evidence_file_id = ? AND place_kind = ? AND place_id = ?')
        .run(file.id, gone.kind, gone.id).changes);
      return { ok: true, removed: changes > 0 };
    }
    const target = targetOf(db, context, payload?.place);
    if (!fileId) throw new Refusal('not-found', MESSAGES.fileGone);
    if (target.locked) throw new Refusal('locked', target.lockedMessage);
    // Whole-branch review C-1 (fail closed): a file of another assignment linked here is not taken off here.
    const file = db.prepare('SELECT engagement_id FROM evidence_files WHERE id = ?').get(fileId);
    if (file && file.engagement_id !== target.engagementId) throw new Refusal('locked', MESSAGES.strayLink);
    const changes = inTransaction(db, () => target.storage.remove(db, target, fileId));
    return { ok: true, removed: changes > 0 };
  });

  /** The refusals of a delete in order: not-found, no-access, role, sealed, locked-use. Returns the file and its uses. */
  const deletable = (db, context, fileId) => {
    const file = fileOf(db, context, fileId);
    if (!context.isManagerOrAbove) throw new Refusal('role', MESSAGES.noPermission);
    // Main's rule: nothing of a closed assignment changes (its own Vault delete paths say the same).
    if (engagementLocks.isClosedEngagement(db, file.engagement_id)) throw new Refusal('locked', engagementLocks.CLOSED_MESSAGE);
    // Approved or locked evidence: PR #167's rule when present, the same rule locally until then (isSealedFile).
    if (isSealedFile(file)) throw new Refusal('sealed', sealedMessage());
    const reasons = new Map();
    const uses = usesOfFile(db, file, { reasonsOut: reasons });
    if (uses.some((use) => use.locked)) throw new Refusal('locked-use', lockedUseMessage(uses, reasons), { uses });
    return { file, uses };
  };

  /** May this user delete the file now? Changes nothing; the uses are what the question shows. */
  const deleteCheck = guarded((db, context, payload) => ({ ok: true, uses: deletable(db, context, payload?.fileId).uses }));

  /**
   * Deletes only when the current uses are exactly the ones the user was shown (`shownUses`, "<kind>:<id>" keys).
   * Checks, links in all three storages and the row go in one transaction. The bytes are moved aside first (nothing
   * changes if they cannot be); a failed transaction, its commit included, moves them back; only after the commit
   * is the moved-aside copy removed (if that fails the delete still stands and the copy's path is logged).
   */
  const deleteFile = guarded((db, context, payload) => {
    let parked = null;
    let resolved = null;
    try {
      inTransaction(db, () => {
        const { file, uses } = deletable(db, context, payload?.fileId);
        const shown = payload?.shownUses;
        if (!Array.isArray(shown)) throw new Refusal('in-use', MESSAGES.inUse, { uses });
        const current = new Set(uses.map(useKey));
        const asked = new Set(shown.filter((key) => typeof key === 'string'));
        if (asked.size !== shown.length || asked.size !== current.size || [...asked].some((key) => !current.has(key))) {
          throw new Refusal('in-use', MESSAGES.usesChanged, { uses });
        }
        const canonical = findCanonicalEvidenceFile(db, file.file_path);
        resolved = canonical && canonical.id === file.id ? bytesPath(file) : null;
        if (!resolved) throw new Refusal('failed', MESSAGES.badPath);
        if (fs.existsSync(resolved)) {
          const aside = `${resolved}.deleting-${process.pid}-${Date.now()}`;
          try {
            fs.renameSync(resolved, aside);
          } catch {
            throw new Refusal('failed', MESSAGES.bytesBusy);
          }
          parked = aside;
        }
        for (const storage of Object.values(STORAGES)) storage.removeAllForFile(db, file);
        db.prepare('DELETE FROM evidence_files WHERE id = ?').run(file.id);
        // The activity log row the Vault always wrote ("Deleted"), in the same transaction: it cannot be skipped and
        // goes back with a delete that does not complete.
        logDeleted(db, context, file);
      });
    } catch (error) {
      if (parked) {
        try {
          fs.renameSync(parked, resolved);
        } catch (moveError) {
          log('Evidence delete: the transaction failed and the file could not be put back.', { kept: parked, at: resolved, error: error?.message, moveError: moveError?.message });
          return fail('failed', MESSAGES.damaged);
        }
      }
      throw error;
    }
    if (parked) {
      try {
        fs.unlinkSync(parked);
      } catch (error) {
        log('Evidence delete: the file was deleted but its moved-aside copy could not be removed.', { kept: parked, error: error?.message });
      }
    }
    return { ok: true, deleted: true };
  });

  /** What openFile would open: the checked path inside the evidence root, or a refusal. Changes nothing. */
  const openTarget = guarded((db, context, payload) => {
    const file = fileOf(db, context, payload?.fileId);
    // Only the row's own canonical path, resolved inside the evidence root by main.cjs's helper; never a path from the screen.
    const canonical = findCanonicalEvidenceFile(db, file.file_path);
    const resolved = canonical && canonical.id === file.id ? bytesPath(file) : null;
    if (!resolved || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw new Refusal('not-found', MESSAGES.fileGone);
    if (!isOpenableName(resolved) || !isOpenableName(file.file_path)) throw new Refusal('not-openable', MESSAGES.notOpenable);
    if (typeof openPath !== 'function' || !tempDir) throw new Refusal('not-openable', MESSAGES.notOpenable);
    return { ok: true, resolved, file };
  });

  /**
   * Opens a Vault file in the system's default application, for the safe types only (OPENABLE_EXTENSIONS), from a
   * read-only, marked copy in tempDir: the Vault's own file is never handed to another program.
   */
  const openFile = async (db, context, payload) => {
    const target = openTarget(db, context, payload);
    if (!target.ok) return target;
    let copy;
    try {
      copy = makeOpenCopy(target.resolved, target.file, tempDir, platform, { log, ...(makeReadOnly ? { makeReadOnly } : {}) });
    } catch (error) {
      log('Evidence open: the viewing copy could not be made:', error?.message || error);
      return fail('failed', MESSAGES.openFailed);
    }
    // A type that needs the mark of the web, where it cannot be written: downloaded instead.
    if (!copy) return fail('not-openable', MESSAGES.notOpenable);
    let problem;
    try {
      problem = await openPath(copy);
    } catch (error) {
      problem = error?.message || String(error);
    }
    if (problem) {
      // The system has no program for it (or refused): the kit tells the user and downloads it instead.
      log('Evidence open failed:', problem);
      return fail('open-failed', MESSAGES.openFailed);
    }
    return { ok: true, opened: true };
  };

  /** Changes nothing: a file was uploaded through the general channel; register tells the other windows (fix round 3). */
  const filesAdded = () => ({ ok: true, announced: true });

  return { list, listExecution, usage, usageOf, add, remove, deleteCheck, deleteFile, openFile, filesAdded };
}

// ---------------------------------------------------------------------------
// The general query channel (sqlite-query in main.cjs): the side doors around the service.
// ---------------------------------------------------------------------------

const PLACEMENT_COLUMNS = ['audit_program_id', 'section_id', 'box_id', 'file_path'];

/** Why an Audit Execution attachment row may not be written, or null. */
function attachmentRowError(db, row) {
  const program = text(row?.audit_program_id) && db.prepare('SELECT id, engagement_id FROM audit_programs_new WHERE id = ?').get(row.audit_program_id);
  if (!program) return MESSAGES.placeGone;
  if (row.section_id) {
    const section = db.prepare('SELECT audit_program_id FROM audit_program_sections WHERE id = ?').get(row.section_id);
    if (!section || section.audit_program_id !== program.id) return MESSAGES.wrongPlace;
  }
  if (row.box_id) {
    const box = row.section_id ? db.prepare('SELECT section_id FROM audit_program_boxes WHERE id = ?').get(row.box_id) : null;
    if (!box || box.section_id !== row.section_id) return MESSAGES.wrongPlace;
  }
  const file = findCanonicalEvidenceFile(db, row.file_path);
  if (!file) return MESSAGES.fileGone;
  if (file.engagement_id !== program.engagement_id) return MESSAGES.otherEngagement;
  // Final fix wave (M-1): one file once per place (rule 2), as the service's add keeps it.
  const twin = db.prepare(`SELECT id FROM audit_program_attachments WHERE file_path = ? AND audit_program_id = ?
    AND COALESCE(section_id, '') = COALESCE(?, '') AND COALESCE(box_id, '') = COALESCE(?, '')`)
    .all(row.file_path, program.id, row.section_id ?? null, row.box_id ?? null)
    .some((other) => row.id == null || String(other.id) !== String(row.id));
  if (twin) return MESSAGES.alreadyHere;
  return lockedMessageOf(db, attachmentPlace(row));
}

function lockedMessageOf(db, place) {
  const def = KINDS.get(place.kind);
  const resolved = def ? def.resolve(db, place.id) : null;
  return resolved ? placeLock(db, def, resolved).lockedMessage : null;
}

/** Why a Tax Audit clause link row may not be written, or null: its clause, its tax audit, its file and the lock. */
function taxLinkRowError(db, row) {
  const clause = text(row?.clause_response_id) ? resolveClause(db, row.clause_response_id) : null;
  if (!clause) return MESSAGES.placeGone;
  if (clause.taxAuditId !== row.tax_audit_id || row.clause_key !== clause.clauseKey) return MESSAGES.wrongClause;
  const file = text(row.evidence_file_id) ? db.prepare('SELECT engagement_id FROM evidence_files WHERE id = ?').get(row.evidence_file_id) : null;
  if (!file) return MESSAGES.fileGone;
  if (file.engagement_id !== clause.engagementId) return MESSAGES.otherEngagement;
  return clause.locked ? MESSAGES.clauseLocked : null;
}

/** Why a new Vault row is refused by the upload limits (size and type of its stored path), or null. */
function evidenceRowLimitError(row) {
  const size = Number(row?.file_size);
  if (!Number.isFinite(size) || size < 0) return MESSAGES.failed;
  if (size > MAX_UPLOAD_BYTES) return MESSAGES.tooLarge;
  return UPLOAD_EXTENSIONS.has(extensionOf(row?.file_path ?? '')) ? null : MESSAGES.typeRefused;
}

const firstError = (items, check) => {
  for (const item of items) {
    const message = check(item);
    if (message) return message;
  }
  return null;
};

/**
 * The link rules a general query must keep; returns plain words when it is refused, otherwise null.
 * Called by main.cjs with the request's own filter (whereSql, params) before the write runs. A row this user
 * may not see is left to main.cjs's own access refusal, so nothing about another assignment is told here.
 */
function queryChannelRefusal(db, context, { table, action, data, whereSql = '', params = [], onConflict } = {}) {
  if (action === 'select') return null;
  // Defence in depth (whole-branch review M-3): main.cjs's canAccessTable already refuses every write to
  // evidence_file_links and tax_audit_clause_evidence before this runs; these checks stay should that ever change.
  // T-143 (lane A): the same for audit_program_attachments, once Audit Execution and PDF Tools moved onto the service.
  if (table === 'evidence_file_links') return MESSAGES.noPermission;
  // Fix round 3: a Vault row is deleted only by the service's deleteFile (role, seal, links, the bytes and the log
  // together). No screen deletes it here; a failed upload has its own rollback channel, and an assignment's
  // permanent delete removes its rows in main.cjs itself. The words tell nothing about the row.
  if (table === 'evidence_files' && action === 'delete') return MESSAGES.deleteInVault;
  // T-141 step 3 (Tax Audit): a locked or approved clause response is not deleted through this channel, since its
  // evidence links would go with it (ON DELETE CASCADE). The Tax Audit screens never delete a clause response.
  if (table === 'tax_audit_clause_responses' && action === 'delete') {
    const responses = db.prepare(`SELECT * FROM "${table}"${whereSql}`).all(...params);
    if (responses.some((row) => !rowIsAuthorized(db, context, table, row))) return null;
    return firstError(responses, (row) => lockedMessageOf(db, { kind: 'tax-clause', id: String(row.id) }));
  }
  // Fix round 6 (user test J2/J8): approving, locking and unlocking a tax audit clause (Form 3CD and Form No. 26) is
  // for a Manager, Partner or Admin, as on screen (taxAuditForm26Review.ts canApproveForm26). Main has no permission key
  // for it, so this is the role rule. Stricter only: other changes are left to main.cjs.
  if (table === 'tax_audit_clause_responses' && ['insert', 'update', 'upsert'].includes(action) && !context?.isManagerOrAbove) {
    return taxClauseSealRefusal(db, context, { table, action, data, whereSql, params, onConflict });
  }
  // Fix round 7 (batches review I-1): a locked review note is not deleted here, by anyone, since its links would go
  // with it (trigger review_notes_remove_evidence_links). The screen's own rule: Delete is off on a locked note
  // (ReviewNotes.tsx canDelete={!note.locked}); a cleared note the screen still deletes, so that is left as it is.
  if (table === 'review_notes' && action === 'delete') {
    const notes = db.prepare(`SELECT * FROM "${table}"${whereSql}`).all(...params);
    if (notes.some((row) => !rowIsAuthorized(db, context, table, row))) return null;
    return notes.some((row) => isNoteLocked(row.locked)) ? REVIEW_NOTE_LOCKED : null;
  }
  // T-143 (lane A follow-up): approving a review note locks it (useReviewNotes approveNote), so setting `locked` to 1
  // is for who the screen shows Approve to: useReviewNotes canApprove, a Manager, Partner or Admin (fix round 1, M-5:
  // an Admin counts as a Partner). Any value the screen reads as locked counts (M-1). Stricter only.
  if (table === 'review_notes' && ['insert', 'update', 'upsert'].includes(action) && !mayApproveReviewNote(context)) {
    const pairs = writePairs(db, context, { table, action, data, whereSql, params, onConflict });
    if (pairs && pairs.some(({ old, next }) => isNoteLocked(next.locked) && !(old && isNoteLocked(old.locked)))) return MESSAGES.reviewNoteLock;
  }
  // T-143 closing wave (D-4): a locked note takes no change here, from anyone, except its unlock (below); and marking
  // a note reviewed or approved is for who the screen shows those to (useReviewNotes canReview, canApprove).
  if (table === 'review_notes' && ['insert', 'update', 'upsert'].includes(action)) {
    const refusal = reviewNoteWriteRefusal(writePairs(db, context, { table, action, data, whereSql, params, onConflict }), context);
    if (refusal) return refusal;
  }
  // Fix round 7 (M-5): unlocking a review note is for a Partner or Manager, as on screen (useReviewNotes canUnlock;
  // an Admin counts as a Partner in main's roles). Reopening a cleared note stays open to the team, as Audit
  // Execution's comments let anyone reopen one. Stricter only: other changes are left to main.cjs.
  if (table === 'review_notes' && ['update', 'upsert'].includes(action)) {
    return unlockRefusal(db, context, { table, action, data, whereSql, params, onConflict }, MESSAGES.reviewNoteUnlock, isNoteLocked);
  }
  // T-143 fix round 1 (M-3): a locked box, or a line item that is locked or holds a locked box, is not deleted here, by
  // anyone, since its links would go with it (foreign keys). The screen refuses the same (AuditExecution.tsx).
  if ((table === 'audit_program_boxes' || table === 'audit_program_sections') && action === 'delete') {
    const rows = db.prepare(`SELECT * FROM "${table}"${whereSql}`).all(...params);
    if (rows.some((row) => !rowIsAuthorized(db, context, table, row))) return null;
    if (table === 'audit_program_boxes') return rows.some((row) => isTrue(row.locked)) ? MESSAGES.boxLocked : null;
    // Closing wave (fix round 1 Minor-3): each box's lock is read as the box rule reads it (isTrue), not with SQL `= 1`.
    const boxesOf = db.prepare('SELECT locked FROM audit_program_boxes WHERE section_id = ?');
    const holdsLocked = (sectionId) => boxesOf.all(sectionId).some((box) => isTrue(box.locked));
    return rows.some((row) => isTrue(row.locked) || holdsLocked(row.id)) ? MESSAGES.lineItemHoldsLocked : null;
  }
  // Fix round 7 (Audit Execution ruling): unlocking a locked box is for a Manager, Partner or Admin. There is no
  // column for who locked it, so it is the role rule. Locking stays open to the team. Stricter only.
  if (table === 'audit_program_boxes' && ['update', 'upsert'].includes(action)) {
    return unlockRefusal(db, context, { table, action, data, whereSql, params, onConflict }, MESSAGES.boxUnlock);
  }
  // Review I-1: nor the tax audit row above them, whose delete would cascade to those clauses and their links.
  // No screen deletes a tax audit row.
  if (table === 'tax_audit_engagements' && action === 'delete') {
    const audits = db.prepare(`SELECT * FROM "${table}"${whereSql}`).all(...params);
    if (audits.some((row) => !rowIsAuthorized(db, context, table, row))) return null;
    const hasLockedClause = db.prepare(`SELECT 1 FROM tax_audit_clause_responses WHERE tax_audit_id = ?
      AND (locked = 1 OR review_status IN ('approved', 'locked')) LIMIT 1`);
    return audits.some((row) => hasLockedClause.get(row.id)) ? MESSAGES.clauseLocked : null;
  }
  // T-141 step 4 fix round 1 (review I-4, I-5): CARO rows and the report lock they rely on.
  if (table === 'caro_clause_responses' || table === 'audit_report_setup') {
    return caroReportRefusal(db, context, { table, action, data, whereSql, params, onConflict });
  }
  if (!['evidence_files', 'audit_program_attachments', 'tax_audit_clause_evidence'].includes(table)) return null;
  const rows = [data].flat().filter((row) => row && typeof row === 'object' && !Array.isArray(row));
  const targets = action === 'update' || action === 'delete' ? db.prepare(`SELECT * FROM "${table}"${whereSql}`).all(...params) : [];
  const visible = (row) => rowIsAuthorized(db, context, table, row);
  const change = rows[0] || {};
  // Upsert: the row it would change, found as main.cjs finds it (the conflict columns), else none.
  const conflictColumns = typeof onConflict === 'string' ? onConflict.split(',').map((c) => c.trim()).filter(Boolean) : ['id'];
  const existingOf = (row) => (conflictColumns.every((c) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(c) && row[c] != null)
    ? db.prepare(`SELECT * FROM "${table}" WHERE ${conflictColumns.map((c) => `"${c}" = ?`).join(' AND ')}`).get(...conflictColumns.map((c) => row[c])) || null
    : null);
  const pairs = action === 'upsert' ? rows.map((row) => { const old = existingOf(row); return { old, next: { ...(old || {}), ...row } }; })
    : action === 'update' ? targets.map((old) => ({ old, next: { ...old, ...change } }))
      : action === 'insert' ? rows.map((next) => ({ old: null, next })) : [];
  if (targets.some((row) => !visible(row)) || pairs.some(({ old, next }) => (old && !visible(old)) || !visible(next))) return null;

  if (table === 'evidence_files') {
    // Fix round 1 (review I-5): the upload limits hold here too, whatever the screen checked.
    // Fix round 4 (I-7): a sealed file (locked or approved) is un-sealed only by a Manager, Partner or Admin, as on
    // the screen; and no one moves a sealed file to another assignment or path here (no screen does). #167's
    // evidenceWrite adds the rest (sign-off stamps, unlock reason); this is stricter only and agrees with it.
    if (action === 'update' || action === 'upsert') {
      const sealedChange = firstError(pairs, ({ old, next }) => {
        if (!old || !isSealedFile(old)) return null;
        if (['engagement_id', 'file_path'].some((key) => String(old[key] ?? '') !== String(next[key] ?? ''))) return sealedChangeMessage();
        return !isSealedFile(next) && !context?.isManagerOrAbove ? sealedChangeMessage() : null;
      });
      if (sealedChange) return sealedChange;
      // T-143 (lane B): the Vault's "Edit details". Stricter only; main.cjs keeps the seal, the closed assignment,
      // the path, the assignment and the uploader.
      const detailsChange = firstError(pairs, ({ old, next }) => (old ? fileDetailsError(old, next) || lockedUseDetailsError(db, old, next) : null));
      if (detailsChange) return detailsChange;
    }
    if (action === 'insert' || action === 'upsert') return firstError(pairs, ({ next }) => evidenceRowLimitError(next));
    return null;
  }

  if (table === 'tax_audit_clause_evidence') {
    const lockOf = (row) => lockedMessageOf(db, { kind: 'tax-clause', id: String(row.clause_response_id) });
    if (action === 'delete') return firstError(targets, lockOf);
    return firstError(pairs, ({ old, next }) => (old && lockOf(old)) || taxLinkRowError(db, next));
  }

  // audit_program_attachments
  if (action === 'delete') return firstError(targets, (row) => lockedMessageOf(db, attachmentPlace(row)));
  // Final fix wave (M-1): nothing of an attachment in a locked place changes, its name and notes included.
  if (action === 'update' && !PLACEMENT_COLUMNS.some((column) => column in change)) {
    return firstError(targets, (row) => lockedMessageOf(db, attachmentPlace(row)));
  }
  return firstError(pairs, ({ old, next }) => (old && lockedMessageOf(db, attachmentPlace(old))) || attachmentRowError(db, next));
}

/** A clause response that is approved or locked (the Tax Audit screens' own rule, isRowLocked). */
const isSealedClause = (row) => Boolean(row) && (isTrue(row.locked) || row.review_status === 'approved' || row.review_status === 'locked');

/**
 * Below Manager: a clause response is not approved or locked (insert, update or upsert that seals it), and a sealed one
 * is not unsealed. A row this user may not see is left to main.cjs's own access refusal.
 */
function taxClauseSealRefusal(db, context, request) {
  const pairs = writePairs(db, context, request);
  if (!pairs) return null;
  // Re-check of the final wave: the clause's identity under its sealed evidence (which clause, of which form) stays.
  if (pairs.some(({ old, next }) => isSealedClause(old) && CLAUSE_IDENTITY_FIELDS.some((key) => String(old[key] ?? '') !== String(next[key] ?? '')))) {
    return MESSAGES.clauseLocked;
  }
  return pairs.some(({ old, next }) => isSealedClause(old) !== isSealedClause(next) || (isSealedClause(old) && lockFieldsChanged(old, next)))
    ? MESSAGES.clauseSignOff : null;
}

const CLAUSE_IDENTITY_FIELDS = ['clause_key', 'statutory_version'];

// Fix round 8 (second user test): on an approved or locked clause, none of its sign-off and lock columns is changed below
// Manager, even when the row stays sealed by its other column (`{ locked: 0 }` alone on an approved clause).
const CLAUSE_LOCK_FIELDS = ['locked', 'review_status', 'approved_by', 'approved_at', 'locked_by', 'locked_at', 'unlock_reason'];
const lockFieldsChanged = (old, next) => CLAUSE_LOCK_FIELDS.some((key) => (key === 'locked'
  ? isTrue(old.locked) !== isTrue(next.locked)
  : String(old[key] ?? '') !== String(next[key] ?? '')));

/**
 * The rows an insert, update or upsert would change, each as { old, next } (old is null for a new row), found as
 * main.cjs finds them (the request's filter, or the upsert's conflict columns). Null when any row it would change is one
 * this user may not see: that is left to main.cjs's own access refusal, so nothing about it is told here.
 */
function writePairs(db, context, { table, action, data, whereSql = '', params = [], onConflict }) {
  const rows = [data].flat().filter((row) => row && typeof row === 'object' && !Array.isArray(row));
  const visible = (row) => rowIsAuthorized(db, context, table, row);
  if (action === 'update') {
    const targets = db.prepare(`SELECT * FROM "${table}"${whereSql}`).all(...params);
    if (targets.some((row) => !visible(row))) return null;
    return targets.map((old) => ({ old, next: { ...old, ...(rows[0] || {}) } }));
  }
  if (action === 'upsert') {
    const columns = typeof onConflict === 'string' ? onConflict.split(',').map((c) => c.trim()).filter(Boolean) : ['id'];
    const pairs = rows.map((row) => {
      const old = columns.every((c) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(c) && row[c] != null)
        ? db.prepare(`SELECT * FROM "${table}" WHERE ${columns.map((c) => `"${c}" = ?`).join(' AND ')}`).get(...columns.map((c) => row[c])) || null
        : null;
      return { old, next: { ...(old || {}), ...row } };
    });
    return pairs.some(({ old }) => old && !visible(old)) ? null : pairs;
  }
  return action === 'insert' ? rows.map((next) => ({ old: null, next })) : [];
}

/** The Review Notes screen's Approve: a Manager, Partner or Admin (fix round 1, M-5: an Admin counts as a Partner). */
function mayApproveReviewNote(context) {
  return Boolean(context?.isManagerOrAbove);
}

/** The columns the screen's unlock writes (useReviewNotes unlockNote), with the stamps main may add. */
const NOTE_UNLOCK_COLUMNS = new Set(['locked', 'unlock_reason', 'approval_stage', 'unlocked_at', 'unlocked_by', 'locked_at', 'locked_by', 'updated_at']);
const NOTE_SIGN_OFF_STAGES = new Set(['reviewed', 'approved']);

/**
 * T-143 closing wave (D-4). pairs: writePairs' answer (null: left to main.cjs). A locked note: every write is refused,
 * from anyone, except the unlock itself by an approver (only the unlock's columns, and the note left unapproved). A note
 * not locked: setting the stage to reviewed or approved is for an approver; the note's other fields stay as the screen
 * lets the team change them.
 */
function reviewNoteWriteRefusal(pairs, context) {
  if (!pairs) return null;
  const approver = mayApproveReviewNote(context);
  for (const { old, next } of pairs) {
    if (old && isNoteLocked(old.locked)) {
      if (isNoteLocked(next.locked)) return REVIEW_NOTE_LOCKED;
      if (!approver) return MESSAGES.reviewNoteUnlock;
      const changed = Object.keys(next).filter((key) => String(old[key] ?? '') !== String(next[key] ?? ''));
      if (changed.some((key) => !NOTE_UNLOCK_COLUMNS.has(key)) || next.approval_stage === 'approved') return REVIEW_NOTE_LOCKED;
      continue;
    }
    if (!approver && NOTE_SIGN_OFF_STAGES.has(next.approval_stage) && next.approval_stage !== old?.approval_stage) return MESSAGES.reviewNoteApprove;
  }
  return null;
}

/** Below Manager: a locked row (review note or Audit Execution box) is not unlocked (locked 1 to 0) here. */
function unlockRefusal(db, context, request, message, isLocked = isTrue) {
  if (context?.isManagerOrAbove) return null;
  const pairs = writePairs(db, context, request);
  if (!pairs) return null;
  return pairs.some(({ old, next }) => old && isLocked(old.locked) && !isLocked(next.locked)) ? message : null;
}

/**
 * file-delete (main.cjs) removes the bytes of an evidence file before the screen deletes its row. While the file
 * is linked anywhere the row delete is refused, so the bytes must not go either. Returns the refusal or null.
 */
/**
 * Final fix wave (whole-branch review I-1, M-5): the bytes main.cjs file-save may write. An upload writes a new
 * "<time>-<name>" path once; nothing replaces a Vault file's bytes afterwards (a new version is a new file), so bytes
 * already there, a sealed file and a linked file are refused for everyone, and so are bytes over the 50 MB limit.
 */
function fileSaveRefusal(db, bucket, relativePath, { exists = false, size = 0 } = {}) {
  if (bucket !== 'evidence') return null;
  if (Number(size) > MAX_UPLOAD_BYTES) return MESSAGES.tooLarge;
  if (exists) return MESSAGES.noReplace;
  const file = findCanonicalEvidenceFile(db, relativePath);
  if (file && isSealedFile(file)) return sealedChangeMessage();
  return file && fileHasLinks(db, file) ? MESSAGES.noReplace : null;
}

function fileDeleteRefusal(db, bucket, relativePath) {
  if (bucket !== 'evidence') return null;
  const file = findCanonicalEvidenceFile(db, relativePath);
  if (file && isSealedFile(file)) return sealedMessage();
  return file && fileHasLinks(db, file) ? MESSAGES.inUseHere : null;
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

const CHANNELS = {
  'evidence-links:list': 'list',
  'evidence-links:list-execution': 'listExecution',
  'evidence-links:usage': 'usage',
  'evidence-links:usage-of': 'usageOf',
  'evidence-links:add': 'add',
  'evidence-links:remove': 'remove',
  'evidence-links:delete-check': 'deleteCheck',
  'evidence-links:delete-file': 'deleteFile',
  'evidence-links:open-file': 'openFile',
  'evidence-links:files-added': 'filesAdded',
};

/**
 * Exposes the service on ipcMain. deps: { getDb, getContext(db, event), resolveStoragePath, openPath?, tempDir?,
 * app?, getWindows?, log? }. With getWindows, a successful add, remove or delete is sent to every other window. tempDir (the open-copies folder) is emptied now and, with `app`, at quit. Left-over moved-aside bytes
 * of an interrupted delete are put back or removed at the first call (the database is opened lazily by main.cjs).
 */
function register(ipcMain, deps) {
  const log = deps.log || ((...args) => console.error(...args));
  const service = createService({ resolveStoragePath: deps.resolveStoragePath, log, openPath: deps.openPath || null, tempDir: deps.tempDir || null });
  const clearCopies = () => { try { clearOpenCopies(deps.tempDir, { log }); } catch (error) { log('Evidence open copies could not be cleared:', error?.message || error); } };
  if (deps.tempDir) {
    clearCopies();
    deps.app?.on?.('will-quit', clearCopies);
  }
  let recovered = false;
  const recoverOnce = (db) => {
    if (recovered) return;
    recovered = true;
    try {
      const done = recoverParkedDeletes(db, deps.resolveStoragePath('evidence', '.').storageRoot);
      if (done.restored.length || done.removed.length) log('Evidence delete: interrupted deletes cleaned up.', done);
    } catch (error) {
      log('Evidence delete: interrupted deletes could not be checked:', error?.message || error);
    }
  };
  for (const [channel, operation] of Object.entries(CHANNELS)) {
    ipcMain.handle(channel, async (event, payload) => {
      let db;
      let context;
      try {
        db = deps.getDb();
        if (!db) return fail('failed', MESSAGES.failed);
        recoverOnce(db);
        context = deps.getContext(db, event);
      } catch (error) {
        return fail('no-access', error?.message === 'Authentication required.' ? MESSAGES.signIn : MESSAGES.noPermission);
      }
      try {
        const answer = await service[operation](db, context, payload);
        const change = changeOf(operation, answer);
        if (change && deps.getWindows) {
          try { broadcastChange(deps.getWindows(), event?.sender, change); } catch (error) { log('Evidence change could not be sent to other windows:', error?.message || error); }
        }
        return answer;
      } catch (error) {
        log(`Evidence links (${operation}) failed:`, error?.message || error);
        return fail('failed', MESSAGES.failed);
      }
    });
  }
  return service;
}

/** The channel other windows hear on: { links: true, files: boolean }. The preload turns it into window events. */
const CHANGED_CHANNEL = 'evidence-links:changed';

/** What a successful answer changed, for the other windows; null when nothing changed. */
function changeOf(operation, answer) {
  if (!answer || answer.ok !== true) return null;
  if (operation === 'add') return answer.added?.length ? { links: true, files: false } : null;
  if (operation === 'remove') return answer.removed ? { links: true, files: false } : null;
  if (operation === 'deleteFile') return answer.deleted ? { links: true, files: true } : null;
  // An upload: no assignment data, only "read the Vault list again".
  if (operation === 'filesAdded') return { links: false, files: true };
  return null;
}

/** Sends the change to every open window except the one that made it (it has already told itself). */
function broadcastChange(windows, sender, change) {
  let sent = 0;
  for (const win of windows || []) {
    const contents = win?.webContents;
    if (!contents || win.isDestroyed?.() || contents.isDestroyed?.() || contents === sender) continue;
    contents.send(CHANGED_CHANNEL, change);
    sent += 1;
  }
  return sent;
}

// ---------------------------------------------------------------------------
// T-141 step 5, Appointment document slots. id = "<engagementId>:<slot>"; the slot is the Vault file type the
// tab gives its uploads (src/lib/appointmentEvidence.ts holds the same list). Label = the tab or document name as
// the screen shows it; route = the Appointment screen at that tab (?tab=, read by src/pages/Appointment.tsx).
// Nothing on these tabs is signed off or locked (the checklist's "Save" only switches the form to view; "Edit"
// turns it back for anyone), so a slot is never locked. A slot is not a record of its own: its links go when the
// assignment is deleted (evidence_file_links.engagement_id ON DELETE CASCADE; main.cjs removes them first).
// ---------------------------------------------------------------------------

const APPOINTMENT_MODULE = 'Appointment & Engagement';
const APPOINTMENT_SLOTS = new Map([
  ['eligibility_certificate', { tab: 'eligibility', label: 'Eligibility Cert' }],
  ['engagement_acceptance_checklist_signed', { tab: 'decision', label: 'Acceptance / Continuation Checklist' }],
  ['appointment_letter', { tab: 'appointment', label: 'Appointment Letter' }],
  ['adt1', { tab: 'appointment', label: 'ADT-1' }],
  ['challan', { tab: 'appointment', label: 'Challan' }],
  ['previous_auditor_communication', { tab: 'appointment', label: 'Communication with Previous Auditor' }],
  ['independence_confirmation', { tab: 'declaration', label: 'Independence Declaration' }],
  ['confidentiality_undertaking', { tab: 'declaration', label: 'Confidentiality Declaration' }],
]);

const engagementExists = (db, engagementId) =>
  Boolean(text(engagementId) && db.prepare('SELECT 1 FROM engagements WHERE id = ?').get(engagementId));

function resolveAppointmentDoc(db, id) {
  const value = String(id);
  const cut = value.lastIndexOf(':');
  const engagementId = cut > 0 ? value.slice(0, cut) : '';
  const slot = APPOINTMENT_SLOTS.get(value.slice(cut + 1));
  if (!slot || !engagementExists(db, engagementId)) return null;
  return { engagementId, label: slot.label, route: `/appointment?tab=${slot.tab}`, locked: false };
}

// The signed Form 3CA, uploaded on the Tax Audit screen's 3CA/3CB tab (src/components/appointment/Form3CA.tsx).
// id = the engagement id. The Tax Audit screen cannot be opened at that tab today, so the route is the screen's.
function resolveForm3caDoc(db, id) {
  if (!engagementExists(db, id)) return null;
  return { engagementId: String(id), label: 'Form 3CA', route: '/tax-audit', locked: false };
}

registerPlaceKind({ kind: 'appointment-doc', module: APPOINTMENT_MODULE, resolve: resolveAppointmentDoc });
registerPlaceKind({ kind: 'form-3ca-doc', module: 'Tax Audit', resolve: resolveForm3caDoc });

// ---------------------------------------------------------------------------
// T-141 batch A (plan steps 7, 8, 9, 10, 13): Review Notes, Risk Register, Materiality, Misstatements, Compliance
// Applicability. Generic storage. Every one of these is written by anyone on the assignment's team (no per-person
// permission of PR #167 governs these tables), so a link may be changed by anyone who may open the place, unless
// it is locked. A closed assignment locks them all (placeLock). Deleting the record removes its links by trigger
// (sqlite/schema/13_engagement_records.sql, "T-141 batch A"); the Vault files stay.
// src/lib/recordEvidence.ts holds the same kinds and compliance checks.
// ---------------------------------------------------------------------------

/**
 * A user's text as a label, on one line and whole (third window re-check): the screens cut a long one with "…" and show
 * the full text in a tooltip; the audit file export writes it in full.
 */
function shortLabel(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

// Review note: id = review_notes.id. Its files follow the note's state, as the Review Notes screen shows it:
// - `locked` (after approval) is the note's only lock: Delete, Edit and Respond are off, only a Partner or Manager
//   unlocks it, and the query channel keeps that rule (queryChannelRefusal, fix round 7);
// - a cleared note (status 'resolved', or the older 'cleared') is finished, not locked: its files stay as they are while
//   it is cleared, and can be changed again once it is reopened. Any team member may reopen it (Audit Execution's
//   comments do), so reopening is not guarded (fix round 8).
// The screen opens with ?search= (Global Search's landing), which shows the note by its title.
const REVIEW_NOTE_LOCKED = 'This review note is locked after approval.';
const REVIEW_NOTE_CLEARED = 'This review note is cleared. Its files can be changed again once it is reopened.';

/** A box's comment is stored with the title "Box: <box id>" (src/lib/auditExecutionPlaces.ts boxIdOfNoteTitle). */
const BOX_NOTE_TITLE = /^Box: (\S+)$/;

/**
 * T-143 closing wave (D-5): a note's name as the Review Notes screen shows it, never the box's id: "Comment on
 * <line item> › <box>" for a box's comment (the screen's card), with what its search box finds it by
 * (ReviewNotes.tsx matches box_label); any other note by its title.
 */
function reviewNoteName(db, title) {
  const boxId = BOX_NOTE_TITLE.exec(String(title ?? ''))?.[1];
  if (!boxId) return { label: shortLabel(title), search: String(title ?? '') };
  const row = db.prepare(BOX_ROW_SQL).get(boxId);
  if (!row) return { label: 'Comment on a box that no longer exists', search: '' };
  const names = boxNamesOf(db, row);
  const where = shortLabel(`${names.lineItem} › ${names.box}`);
  return { label: `Comment on ${where}`, search: where };
}

function resolveReviewNote(db, id) {
  const row = db.prepare('SELECT id, engagement_id, title, status, locked FROM review_notes WHERE id = ?').get(id);
  if (!row) return null;
  const locked = isNoteLocked(row.locked);
  const cleared = row.status === 'resolved' || row.status === 'cleared';
  const name = reviewNoteName(db, row.title);
  return {
    engagementId: row.engagement_id,
    label: name.label,
    route: `/review-notes?search=${encodeURIComponent(name.search)}`,
    locked: locked || cleared,
    lockedMessage: locked ? REVIEW_NOTE_LOCKED : cleared ? REVIEW_NOTE_CLEARED : null,
    // Closing round: a cleared note takes no change now but is not a lock; the screens say "cleared", with no padlock.
    finished: !locked && cleared,
  };
}

// Risk: id = risks.id. The register has no approval or lock of its own (only the closed assignment). The screen opens
// with ?search=, which shows the risk by its description.
function resolveRisk(db, id) {
  const row = db.prepare('SELECT id, engagement_id, risk_area, description FROM risks WHERE id = ?').get(id);
  if (!row) return null;
  return {
    engagementId: row.engagement_id,
    label: shortLabel(`${row.risk_area} · ${row.description}`),
    route: `/risks?search=${encodeURIComponent(row.description)}`,
    locked: false,
  };
}

// Materiality: id = materiality_risk_assessment.id, the one materiality record of the assignment. The screen has no
// approval or lock of its own, and cannot be opened at its Materiality view, so the route is the screen's.
function resolveMateriality(db, id) {
  const row = db.prepare('SELECT id, engagement_id FROM materiality_risk_assessment WHERE id = ?').get(id);
  if (!row) return null;
  return { engagementId: row.engagement_id, label: 'Materiality', route: '/materiality', locked: false };
}

// Misstatement: id = engagement_records.id of a 'misstatement' row (its upsert keeps the id). No lock of its own; the
// screen cannot be opened at one misstatement, so the route is the screen's.
function resolveMisstatement(db, id) {
  const row = db.prepare("SELECT id, engagement_id, content_json FROM engagement_records WHERE id = ? AND record_type = 'misstatement'").get(id);
  if (!row) return null;
  let value = {};
  try {
    value = JSON.parse(row.content_json || '{}') || {};
  } catch {
    value = {};
  }
  const description = typeof value.description === 'string' ? value.description : '';
  const area = typeof value.fsArea === 'string' ? value.fsArea : '';
  return {
    engagementId: row.engagement_id,
    label: shortLabel([area, description].filter(Boolean).join(' · ') || 'Misstatement'),
    route: '/misstatements',
    locked: false,
  };
}

// Compliance check: id = "<compliance_applicability.id>:<check>", one of the checks the screen evaluates. No lock of
// its own; the screen cannot be opened at one check, so the route is the screen's.
const COMPLIANCE_ITEMS = new Set([
  'Small Company', 'CARO Applicability', 'Auditor Rotation', 'CSR Applicability', 'Tax Audit Applicability',
  'Cash Flow Statement', 'IFC Reporting', 'AOC-2 (RPT)',
]);

function resolveComplianceItem(db, id) {
  const value = String(id);
  const cut = value.indexOf(':');
  const item = cut > 0 ? value.slice(cut + 1) : '';
  if (!COMPLIANCE_ITEMS.has(item)) return null;
  const row = db.prepare('SELECT id, engagement_id FROM compliance_applicability WHERE id = ?').get(value.slice(0, cut));
  if (!row) return null;
  return { engagementId: row.engagement_id, label: item, route: '/compliance-applicability', locked: false };
}

registerPlaceKind({ kind: 'review-note', module: 'Review Notes', lockedMessage: REVIEW_NOTE_LOCKED, resolve: resolveReviewNote, exists: rowExists('review_notes') });
registerPlaceKind({ kind: 'audit-risk', module: 'Risk Register', resolve: resolveRisk, exists: rowExists('risks') });
registerPlaceKind({ kind: 'materiality', module: 'Materiality & Risk Assessment', resolve: resolveMateriality, exists: rowExists('materiality_risk_assessment') });
registerPlaceKind({ kind: 'misstatement', module: 'Misstatements', resolve: resolveMisstatement, exists: rowExists('engagement_records') });
registerPlaceKind({ kind: 'compliance-item', module: 'Compliance Applicability', resolve: resolveComplianceItem,
  exists: (db, id) => { const cut = String(id).indexOf(':'); return cut > 0 && rowExists('compliance_applicability')(db, String(id).slice(0, cut)); } });

// ---------------------------------------------------------------------------
// T-141 batch B (plan steps 6, 11, 12, 14): Audit Report (key audit matters, the main report), Completion, the signed
// engagement letter and Financial Statement Review adjustments. Generic storage. None of these screens has a
// per-person permission of PR #167: anyone on the assignment's team may change them, so a link may be changed by
// anyone who may open the place, unless it is locked. A closed assignment locks them all (placeLock).
// src/lib/reportEvidence.ts holds the same kinds, Completion items and place ids.
// ---------------------------------------------------------------------------

const MAIN_REPORT_ROUTE = '/audit-report?tab=main-report';

/** A user's title, on one line and whole (the screens cut a long one, with a tooltip). */
function titleOf(value, fallback) {
  return shortLabel(value) || fallback;
}

/** "<engagementId>:<key>" split at the last colon; null when either part is missing. */
function splitPlaceId(id) {
  const value = String(id);
  const cut = value.lastIndexOf(':');
  if (cut <= 0 || cut === value.length - 1) return null;
  return { engagementId: value.slice(0, cut), key: value.slice(cut + 1) };
}

// Key audit matter: id = key_audit_matters.id (made by "Add KAM"). The KAM editor sits in the Main Report's optional
// paragraphs, which MainReportEditor shows only when its KAM_ENABLED switch is on (off today), so this kind is ready
// for that screen. Locked as every part of the report: main's isFinalisedReport. Deleting the matter removes its links (trigger key_audit_matters_remove_evidence_links,
// 04_audit_report_tables.sql); main's lockedWrite already refuses that delete on a finalised report.
function resolveKeyAuditMatter(db, id) {
  const row = db.prepare('SELECT id, engagement_id, title FROM key_audit_matters WHERE id = ?').get(id);
  if (!row) return null;
  return {
    engagementId: row.engagement_id,
    label: `Key audit matter · ${titleOf(row.title, 'Untitled')}`,
    route: MAIN_REPORT_ROUTE,
    locked: engagementLocks.isFinalisedReport(db, row.engagement_id),
  };
}

// The audit report of the assignment, for the signed report (with its UDIN) and its support: id = the engagement id.
// The field is on the Export tab, where the report is produced. Not locked by "Finalize Report": the report is signed
// after it is finalised, so the signed copy is attached then. Only a closed assignment (Completion's "Lock File")
// freezes it. Its links go with the assignment.
function resolveAuditReport(db, id) {
  if (!engagementExists(db, id)) return null;
  return { engagementId: String(id), label: 'Signed report and support', route: '/audit-report?tab=export', locked: false };
}

// Completion checklist item: id = "<engagementId>:<item>", for the items whose evidence is a document (the same list
// as src/lib/reportEvidence.ts). The checklist is a fixed list, so an item is a place whether or not its status is
// saved. Sign-offs and the items whose evidence lives in other modules take no files. No lock of its own; the screen
// cannot be opened at one item, so the route is the screen's. Its links go with the assignment.
const COMPLETION_ITEMS = new Map([
  ['summary_memo', 'Audit summary memorandum prepared'],
  ['representation_letter', 'Management representation letter obtained'],
  ['going_concern', 'Going concern assessment documented'],
  ['subsequent_events', 'Subsequent events review completed'],
  ['misstatements_reviewed', 'Misstatement summary reviewed with management'],
  ['eqr', 'EQR review completed (if applicable)'],
]);

function resolveCompletionItem(db, id) {
  const parts = splitPlaceId(id);
  const label = parts && COMPLETION_ITEMS.get(parts.key);
  if (!label || !engagementExists(db, parts.engagementId)) return null;
  return { engagementId: parts.engagementId, label, route: '/completion', locked: false };
}

// The engagement letter signed by the client and received back: id = the engagement id (the letter record,
// engagement_letter_draft, is one per assignment). Appointment's slots have no signed engagement letter, so this is
// not a duplicate. Nothing on the tab is locked. Its links go with the assignment.
function resolveEngagementLetter(db, id) {
  if (!engagementExists(db, id)) return null;
  return { engagementId: String(id), label: 'Engagement Letter', route: '/appointment?tab=engagement-letter', locked: false };
}

// Financial Statement Review adjustment (AJE): id = "<engagementId>:<tb_aje.id>". The statements of a year are kept
// per client and year and shared by every assignment of that client and year, while the Vault is per assignment, so
// the id names the assignment whose Vault holds the files. That assignment must be of the entity's client and of the
// entry's year or the following one: exactly the teams Financial Statement Review lets change the year
// (electron/fsg/authorization.js canWriteYear). Locked as Financial Statement Review locks every write: the year is
// locked or final. Attaching support does not change the entry's figures, so a posted entry still takes files.
// Deleting the entry (a draft, or its Trial Balance) removes its links (trigger tb_aje_remove_evidence_links,
// 10_fsg_tables.sql). The screen cannot be opened at one entry, so the route is the screen's.
const FS_YEAR_LOCKED = 'This financial year is locked or final in Financial Statement Review. A Manager, Partner or Admin can unlock it in Config, under Financial periods.';
const FS_MISMATCH = "This adjustment entry is no longer of this assignment's client or year, so its files stay. Change the assignment's year or client back to change them.";
const yearStart = (value) => {
  const m = String(value || '').match(/(\d{4})\s*-\s*(\d{2,4})/);
  return m ? Number(m[1]) : null;
};

/** The entry is there (by tb_aje.id), whatever the assignment now is. */
function fsAdjustmentExists(db, id) {
  const parts = splitPlaceId(id);
  return Boolean(parts && /^[1-9]\d*$/.test(parts.key) && db.prepare('SELECT 1 FROM tb_aje WHERE id = ?').get(Number(parts.key)));
}

function resolveFsAdjustment(db, id) {
  const parts = splitPlaceId(id);
  // Fix round 7 (M-3): only the entry's own id as tb_aje writes it ("5", never "05"), so the delete trigger and
  // carryFsAdjustmentLinks always find the link; and no number too large to be read back exactly.
  if (!parts || !/^[1-9]\d*$/.test(parts.key) || !Number.isSafeInteger(Number(parts.key))) return null;
  const row = db.prepare(`SELECT a.aje_no, tb.tb_version, tb.branch_name, ep.locked, ep.is_final, fp.year_label, en.client_id
    FROM tb_aje a JOIN trial_balances tb ON tb.id = a.tb_id JOIN entities en ON en.id = tb.entity_id
    JOIN entity_periods ep ON ep.id = tb.entity_period_id JOIN financial_periods fp ON fp.id = ep.financial_period_id
    WHERE a.id = ?`).get(Number(parts.key));
  if (!row) return null;
  const engagement = db.prepare('SELECT client_id, financial_year FROM engagements WHERE id = ?').get(parts.engagementId);
  const year = yearStart(row.year_label);
  const own = yearStart(engagement?.financial_year);
  if (!engagement) return null;
  const version = row.tb_version ? `_v${row.tb_version}` : '';
  const branch = row.branch_name ? ` [${row.branch_name}]` : '';
  // Re-check of the final wave: when the entry is there but the assignment's client or year no longer matches (its year
  // or client was changed), the place is locked, not gone, so its files are not freed. Changing them back restores it.
  if (!row.client_id || engagement.client_id !== row.client_id || year === null || (own !== year && own !== year + 1)) {
    return { engagementId: parts.engagementId, label: 'Adjustment entry (year or client changed)', route: '', locked: true, lockedMessage: FS_MISMATCH };
  }
  return {
    engagementId: parts.engagementId,
    label: `Adjustment entry ${row.aje_no} · Trial Balance ${row.year_label}${version}${branch}`,
    route: '/financial-statement-review',
    locked: isTrue(row.locked) || isTrue(row.is_final),
    lockedMessage: FS_YEAR_LOCKED,
  };
}

/**
 * "Import and keep AJEs" (aje:carry in electron/fsg/ipc/aje.js) copies a posted entry to a new version of the same
 * year with a new id; the copy keeps the files of the entry it copies, in each assignment that linked them. Called
 * inside that handler's transaction. Returns the number of links copied. Final fix wave (I-3): nothing is added to a
 * closed assignment (engagement-locks.cjs), so its links are not copied; the entry it keeps is the one it linked.
 */
function carryFsAdjustmentLinks(db, fromAjeId, toAjeId) {
  const from = Number(fromAjeId);
  const to = Number(toAjeId);
  if (!Number.isInteger(from) || !Number.isInteger(to)) return 0;
  const rows = db.prepare(`SELECT engagement_id, evidence_file_id, place_id, created_by, created_at FROM evidence_file_links
    WHERE place_kind = 'fs-adjustment' AND place_id LIKE ?`).all(`%:${from}`);
  const insert = db.prepare(`INSERT OR IGNORE INTO evidence_file_links (engagement_id, evidence_file_id, place_kind, place_id, created_by, created_at)
    VALUES (?, ?, 'fs-adjustment', ?, ?, ?)`);
  const canClose = Boolean(db.prepare("SELECT 1 FROM pragma_table_info('engagements') WHERE name = 'closed_at'").get());
  let copied = 0;
  for (const row of rows) {
    const parts = splitPlaceId(row.place_id);
    if (!parts || parts.key !== String(from)) continue;
    if (canClose && engagementLocks.isClosedEngagement(db, row.engagement_id)) continue;
    copied += insert.run(row.engagement_id, row.evidence_file_id, `${parts.engagementId}:${to}`, row.created_by, row.created_at).changes;
  }
  return copied;
}

registerPlaceKind({ kind: 'key-audit-matter', module: 'Audit Report', lockedMessage: CARO_REPORT_LOCKED, resolve: resolveKeyAuditMatter, exists: rowExists('key_audit_matters') });
registerPlaceKind({ kind: 'audit-report', module: 'Audit Report', resolve: resolveAuditReport });
registerPlaceKind({ kind: 'completion-item', module: 'Completion', resolve: resolveCompletionItem });
registerPlaceKind({ kind: 'engagement-letter', module: APPOINTMENT_MODULE, resolve: resolveEngagementLetter });
registerPlaceKind({ kind: 'fs-adjustment', module: 'Financial Statement Review', lockedMessage: FS_YEAR_LOCKED, resolve: resolveFsAdjustment, exists: fsAdjustmentExists });

module.exports = {
  CHANNELS,
  MESSAGES,
  OPENABLE_EXTENSIONS,
  UPLOAD_EXTENSIONS,
  VAULT_FILE_TYPES,
  MAX_UPLOAD_BYTES,
  fileSaveRefusal,
  clearOpenCopies,
  recoverParkedDeletes,
  CHANGED_CHANNEL,
  changeOf,
  broadcastChange,
  createService,
  fileDeleteRefusal,
  fileHasLinks,
  openableUsesOfFile,
  queryChannelRefusal,
  renameCopiedNames,
  logDetailsChange,
  register,
  registerPlaceKind,
  carryFsAdjustmentLinks,
};
