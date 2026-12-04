'use strict';

// Whole-database backup with a checksum manifest (PAF step 1.3, OD-08).
// A backup is a new folder: database/audit_assistant.db (VACUUM INTO, so it is
// consistent with the WAL), files/<every stored file, same relative paths> and
// manifest.json (sizes and SHA-256 of everything, table row counts, versions).
// Restore never writes to the live profile: it needs an empty folder chosen by
// the caller and refuses the live profile and anything inside it.
// Not covered by this backup: data the renderer keeps in its own local storage.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const FORMAT = 1;
const DB_RELATIVE = 'database/audit_assistant.db';

class BackupError extends Error {
  constructor(message, code = 'BACKUP') {
    super(message);
    this.name = 'BackupError';
    this.code = code;
  }
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (read === 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function listFiles(root) {
  const out = [];
  if (!fs.existsSync(root)) return out;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue; // never follow links out of the store
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  walk(root);
  return out;
}

const posix = (relative) => relative.split(path.sep).join('/');

function tableCounts(db) {
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const counts = {};
  for (const { name } of names) counts[name] = db.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n;
  return counts;
}

// Violations already in the live database are recorded, not hidden: a backup
// must match its source, and it must not fail only because the source had them.
function databaseProblems(openDb, file, expectedCounts, expectedViolations = 0) {
  const problems = [];
  let copy;
  try {
    copy = openDb(file);
  } catch {
    return [{ type: 'unreadable', path: DB_RELATIVE }];
  }
  try {
    const integrity = copy.prepare('PRAGMA integrity_check').all().map((row) => Object.values(row)[0]);
    if (integrity.length !== 1 || integrity[0] !== 'ok') problems.push({ type: 'integrity', path: DB_RELATIVE });
    if (copy.prepare('PRAGMA foreign_key_check').all().length !== expectedViolations) problems.push({ type: 'foreign_keys', path: DB_RELATIVE });
    const counts = tableCounts(copy);
    for (const name of new Set([...Object.keys(counts), ...Object.keys(expectedCounts)])) {
      if (counts[name] !== expectedCounts[name]) problems.push({ type: 'count', path: name });
    }
  } catch {
    problems.push({ type: 'unreadable', path: DB_RELATIVE });
  } finally {
    copy.close();
  }
  return problems;
}

// Checks a backup folder against its manifest. Reports, never repairs.
function verifyBackup({ backupDir, openDb }) {
  const manifestPath = path.join(backupDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) return { ok: false, problems: [{ type: 'no_manifest', path: 'manifest.json' }], fileCount: 0 };
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return { ok: false, problems: [{ type: 'bad_manifest', path: 'manifest.json' }], fileCount: 0 };
  }
  if (manifest.format !== FORMAT || !Array.isArray(manifest.files) || !manifest.database) {
    return { ok: false, problems: [{ type: 'bad_manifest', path: 'manifest.json' }], fileCount: 0 };
  }
  const problems = [];
  const expected = [{ ...manifest.database, path: DB_RELATIVE }, ...manifest.files];
  const known = new Set();
  for (const entry of expected) {
    if (typeof entry.path !== 'string' || entry.path.split('/').includes('..') || path.isAbsolute(entry.path)) {
      problems.push({ type: 'bad_manifest', path: 'manifest.json' });
      continue;
    }
    known.add(entry.path);
    const full = path.join(backupDir, ...entry.path.split('/'));
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      problems.push({ type: 'missing', path: entry.path });
    } else if (fs.statSync(full).size !== entry.size || sha256File(full) !== entry.sha256) {
      problems.push({ type: 'mismatch', path: entry.path });
    }
  }
  for (const full of listFiles(backupDir)) {
    const relative = posix(path.relative(backupDir, full));
    if (relative !== 'manifest.json' && !known.has(relative)) problems.push({ type: 'unexpected', path: relative });
  }
  const dbFile = path.join(backupDir, ...DB_RELATIVE.split('/'));
  if (!problems.some((p) => p.path === DB_RELATIVE) && fs.existsSync(dbFile)) {
    problems.push(...databaseProblems(openDb, dbFile, manifest.database.tables || {}, manifest.database.foreignKeyViolations || 0));
  }
  return { ok: problems.length === 0, problems, fileCount: manifest.files.length, manifest };
}

function stamp(now) {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

// Creates <destRoot>/<name>/ and verifies it. On any failure the new folder is
// removed (it is ours) and an error is thrown; nothing else is touched.
function createBackup({ db, filesRoot, destRoot, openDb, appVersion = null, migrationVersion = null, scope = 'all', label = 'backup', now = new Date() }) {
  if (typeof destRoot !== 'string' || !destRoot) throw new BackupError('A backup folder is required.', 'INVALID');
  fs.mkdirSync(destRoot, { recursive: true });
  const name = `vera-${label}-${stamp(now)}-${crypto.randomBytes(3).toString('hex')}`;
  const backupDir = path.join(destRoot, name);
  fs.mkdirSync(backupDir);
  try {
    fs.mkdirSync(path.join(backupDir, 'database'));
    const dbTarget = path.join(backupDir, ...DB_RELATIVE.split('/'));
    db.prepare('VACUUM INTO ?').run(dbTarget);
    const files = [];
    for (const source of listFiles(filesRoot)) {
      const relative = posix(path.relative(filesRoot, source));
      const target = path.join(backupDir, 'files', ...relative.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
      files.push({ path: `files/${relative}`, size: fs.statSync(target).size, sha256: sha256File(target) });
    }
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    const copy = openDb(dbTarget);
    let tables;
    let foreignKeyViolations;
    try {
      tables = tableCounts(copy);
      foreignKeyViolations = copy.prepare('PRAGMA foreign_key_check').all().length;
    } finally {
      copy.close();
    }
    const manifest = {
      format: FORMAT,
      createdAt: now.toISOString(),
      scope,
      appVersion,
      pafMigrationVersion: migrationVersion,
      database: { size: fs.statSync(dbTarget).size, sha256: sha256File(dbTarget), tables, foreignKeyViolations },
      files,
      notIncluded: ['renderer local storage'],
    };
    fs.writeFileSync(path.join(backupDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
    const verified = verifyBackup({ backupDir, openDb });
    if (!verified.ok) throw new BackupError('The backup could not be verified and was discarded.', 'VERIFY');
    return { name, backupDir, fileCount: files.length, tableCount: Object.keys(tables).length, createdAt: manifest.createdAt };
  } catch (error) {
    fs.rmSync(backupDir, { recursive: true, force: true });
    throw error;
  }
}

function isInside(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// Restores into an empty folder: <targetDir>/audit_assistant.db and <targetDir>/files/...
// The result is verified again against the manifest. The live profile is refused.
function restoreToFolder({ backupDir, targetDir, openDb, protectedDirs = [] }) {
  if (typeof targetDir !== 'string' || !targetDir) throw new BackupError('A destination folder is required.', 'INVALID');
  for (const live of protectedDirs) {
    if (isInside(live, targetDir) || isInside(targetDir, live)) {
      throw new BackupError('The live application data cannot be a restore destination.', 'INVALID');
    }
  }
  if (isInside(backupDir, targetDir) || isInside(targetDir, backupDir)) {
    throw new BackupError('The destination must be outside the backup.', 'INVALID');
  }
  const before = verifyBackup({ backupDir, openDb });
  if (!before.ok) throw new BackupError('The backup failed verification and was not restored.', 'VERIFY');
  if (fs.existsSync(targetDir)) {
    if (!fs.statSync(targetDir).isDirectory() || fs.readdirSync(targetDir).length > 0) {
      throw new BackupError('The destination folder must be empty.', 'INVALID');
    }
  } else {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  fs.copyFileSync(path.join(backupDir, ...DB_RELATIVE.split('/')), path.join(targetDir, 'audit_assistant.db'), fs.constants.COPYFILE_EXCL);
  for (const entry of before.manifest.files) {
    const target = path.join(targetDir, ...entry.path.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(backupDir, ...entry.path.split('/')), target, fs.constants.COPYFILE_EXCL);
  }
  const problems = [];
  const manifest = before.manifest;
  const dbCopy = path.join(targetDir, 'audit_assistant.db');
  if (sha256File(dbCopy) !== manifest.database.sha256) problems.push({ type: 'mismatch', path: 'audit_assistant.db' });
  else problems.push(...databaseProblems(openDb, dbCopy, manifest.database.tables, manifest.database.foreignKeyViolations || 0));
  for (const entry of manifest.files) {
    const target = path.join(targetDir, ...entry.path.split('/'));
    if (!fs.existsSync(target)) problems.push({ type: 'missing', path: entry.path });
    else if (sha256File(target) !== entry.sha256) problems.push({ type: 'mismatch', path: entry.path });
  }
  return { ok: problems.length === 0, problems, fileCount: manifest.files.length };
}

module.exports = { BackupError, DB_RELATIVE, FORMAT, createBackup, restoreToFolder, sha256File, tableCounts, verifyBackup };
