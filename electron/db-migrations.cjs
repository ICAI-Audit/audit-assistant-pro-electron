'use strict';

/**
 * Versioned database migrations and start-up integrity guards (fix register 2 Dec 2026).
 *
 * - Versioned steps (DB-02) run once per database, keyed on PRAGMA user_version,
 *   each in its own transaction, after a VACUUM INTO backup of the whole database.
 * - "Ensure" steps run on every start. They are idempotent and data-aware: a guard
 *   (unique index, CHECK-style trigger, reference trigger) that existing data would
 *   violate is NOT installed; the conflict is recorded in schema_integrity_issues and
 *   the guard is installed automatically on a later start once the data is clean.
 *
 * SQLite cannot add CHECK / FOREIGN KEY constraints to an existing table without a
 * rebuild, so constraints for existing tables are enforced with BEFORE triggers.
 * That gives new and upgraded databases identical behaviour.
 */

const fs = require('fs');
const path = require('path');

const ISO_NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Orphan register, category A: tables with no reader or writer in the application. */
const DEAD_TABLES = [
  'evidence_links', 'procedure_assignees', 'procedure_checklist_items', 'procedure_evidence_requirements',
  'audit_procedures', 'audit_report_comments', 'audit_report_document_versions', 'audit_report_evidence',
  'audit_report_exports', 'audit_report_ifc_content', 'engagement_trial_balance_lines',
  'engagement_trial_balance_header', 'gc_annexure_borrowings', 'gc_annexure_cash_flows',
  'gc_annexure_net_worth', 'gc_annexure_profitability', 'gc_annexure_ratios',
  'going_concern_checklist_items', 'going_concern_workpapers', 'aile_mapping_rules', 'aile_rule_sets',
  'rule_engine_group_rules', 'rule_engine_keyword_rules', 'rule_engine_override_rules',
  'rule_engine_validation_rules', 'procedure_template_checklist_items',
  'procedure_template_evidence_requirements', 'standard_procedures', 'standard_programs',
  'fs_templates', 'feedback_attachments', 'feedback_reports', 'tally_bridge_requests',
  'tally_bridge_sessions', 'tax_audit_exports', 'tax_audit_qualifications', 'tax_audit_review_notes',
  'fs_snapshots',
];

/** Orphan register, category B: columns no code reads or writes. */
const DEAD_COLUMNS = {
  activity_logs: ['ip_address'],
  audit_report_documents: ['is_locked'],
  audit_report_main_content: [
    'clause_143_3_a', 'clause_143_3_b', 'clause_143_3_c', 'clause_143_3_ca', 'clause_143_3_d',
    'clause_143_3_e', 'clause_143_3_f', 'clause_143_3_g', 'clause_143_3_h', 'clause_143_3_i',
    'clause_143_3_j', 'rule_11_a', 'rule_11_b', 'rule_11_c', 'rule_11_d', 'rule_11_e', 'rule_11_f',
    'rule_11_g', 'rule_11_d_audit_procedures_status', 'rule_11_d_loan_fund_representations',
    'rule_11_d_modification_details', 'rule_11_d_receiving_fund_representations',
    'rule_11_e_final_dividend_amount', 'rule_11_e_interim_dividend_amount',
  ],
  audit_trail: ['performed_at'],
  engagement_assignments: ['assigned_at'],
  engagement_letter_templates: [
    'admin_notes', 'available_variables', 'file_size_bytes', 'template_description', 'is_active',
    'mime_type', 'updated_by', 'version_number',
  ],
  audit_programs_new: ['prepared_by', 'prepared_at', 'reviewed_by', 'reviewed_at', 'approved_by', 'approved_at'],
  tax_audit_statutory_versions: ['effective_to'],
  trial_balance_lines: ['applied_rule_id', 'schedule_iii_code', 'validation_flags'],
  permanent_file_versions: ['mime_type'],
};

/** DB-21: amount columns written through the generic query layer, rounded to 2 decimals. */
const MONEY_COLUMNS = {
  engagements: ['materiality_amount', 'performance_materiality', 'trivial_threshold'],
  audit_report_setup: ['paid_up_capital', 'reserves_surplus', 'borrowings_amount'],
  audit_report_main_content: ['rule_11_c_delay_amount'],
  trial_balance_lines: ['opening_balance', 'debit', 'credit', 'closing_balance'],
  tax_audit_engagements: ['turnover', 'gross_receipts'],
};

/** DB-15: columns that record which user acted. Values must be a real user id. */
const USER_REFERENCE_COLUMNS = {
  evidence_files: ['uploaded_by', 'prepared_by', 'reviewed_by', 'approved_by', 'locked_by', 'unlocked_by'],
  caro_clause_responses: ['prepared_by', 'reviewed_by', 'approved_by', 'created_by'],
  review_notes: ['resolved_by', 'created_by'],
  audit_report_setup: ['locked_by', 'unlocked_by', 'created_by'],
  audit_report_main_content: ['finalized_by', 'created_by'],
  audit_report_documents: ['changed_by'],
  tax_audit_engagements: ['prepared_by', 'reviewed_by', 'approved_by', 'locked_by', 'created_by'],
  tax_audit_clause_responses: ['prepared_by', 'reviewed_by', 'approved_by', 'locked_by'],
  tax_audit_acceptance_checks: ['reviewed_by', 'approved_by'],
  tax_audit_clause_evidence: ['linked_by'],
  engagement_assignments: ['assigned_by'],
  compliance_applicability: ['created_by', 'updated_by'],
  materiality_risk_assessment: ['created_by', 'updated_by'],
  risks: ['created_by'],
  key_audit_matters: ['created_by'],
  audit_programs_new: ['created_by'],
  audit_program_boxes: ['created_by'],
  audit_program_attachments: ['uploaded_by'],
  caat_workspaces: ['created_by', 'updated_by'],
  caro_tool_workspaces: ['created_by', 'updated_by'],
  caat_source_files: ['created_by'],
  engagements: ['deleted_by'],
  engagement_records: ['user_id', 'created_by', 'updated_by'],
};
/** Placeholder values legacy code writes instead of a user id. */
const USER_REFERENCE_ALLOWED = ['', 'system'];

/** Immutability triggers that would also stop the DB-22 format-only rewrite of a stored timestamp. */
const TIMESTAMP_REWRITE_BLOCKERS = ['paf_version_content_fixed'];

/** DB-16: other single-target references enforced with triggers. */
const VALUE_REFERENCES = [
  { table: 'tax_audit_engagements', column: 'statutory_version', parent: 'tax_audit_statutory_versions', parentColumn: 'version_key' },
  { table: 'tax_audit_clause_responses', column: 'statutory_version', parent: 'tax_audit_statutory_versions', parentColumn: 'version_key' },
];

/**
 * DB-19: closed value sets. Only columns whose values come from a closed list in code.
 * Filled in from the enum research; any column whose existing data contains other
 * values is reported and left unguarded.
 */
const ENUM_GUARDS = [
  { table: 'permanent_file_people', column: 'kind', values: ['director', 'kmp', 'partner', 'shareholder', 'beneficial_owner', 'related_party', 'group_company', 'committee', 'authorized_signatory'] },
  { table: 'permanent_file_versions', column: 'verification_status', values: ['unverified', 'verified', 'rejected'] },
  { table: 'engagement_assignments', column: 'role', values: ['owner', 'partner', 'manager', 'senior', 'staff', 'reviewer'] },
  { table: 'clients', column: 'status', values: ['active', 'inactive'] },
  { table: 'clients', column: 'constitution', values: ['company', 'private_limited_company', 'unlisted_public_company', 'llp', 'partnership', 'proprietorship', 'trust', 'society', 'aop', 'huf', 'cooperative'] },
  { table: 'engagements', column: 'engagement_type', values: ['statutory', 'internal', 'tax', 'special'] },
  { table: 'evidence_files', column: 'approval_stage', values: ['draft', 'prepared', 'reviewed', 'approved'] },
  { table: 'risks', column: 'combined_risk', values: ['high', 'medium', 'low'] },
  { table: 'review_notes', column: 'priority', values: ['high', 'medium', 'low'] },
  { table: 'review_notes', column: 'approval_stage', values: ['draft', 'prepared', 'reviewed', 'approved'] },
  { table: 'audit_programs_new', column: 'status', values: ['draft', 'in_progress', 'completed', 'reviewed', 'approved'] },
  { table: 'audit_program_sections', column: 'status', values: ['not-commenced', 'in-progress', 'review', 'complete'] },
  { table: 'audit_program_boxes', column: 'status', values: ['not-commenced', 'in-progress', 'review', 'complete'] },
  { table: 'audit_report_setup', column: 'report_status', values: ['draft', 'in_progress', 'review', 'finalized', 'locked'] },
  { table: 'audit_report_setup', column: 'caro_applicable_status', values: ['pending', 'applicable', 'not_applicable', 'cfs_only_xxi'] },
  { table: 'audit_report_setup', column: 'accounting_framework', values: ['AS', 'Ind AS', 'Schedule III'] },
  { table: 'audit_report_main_content', column: 'opinion_type', values: ['unqualified', 'qualified', 'adverse', 'disclaimer'] },
  { table: 'caat_source_files', column: 'file_kind', values: ['csv', 'xlsx'] },
];
// Not guarded (free text / user-entered / CSV import): notifications.type, tax_audit_engagements.status,
// risks.risk_type, risks.inherent_risk, risks.control_risk.
const BOOLEAN_COLUMNS = {
  engagements: [],
  review_notes: ['locked'],
  evidence_files: ['locked'],
  profiles: ['is_active', 'is_hidden'],
};

/** DB-18: business uniqueness. Partial/expression unique indexes. */
const UNIQUE_RULES = [
  { name: 'ux_clients_pan', table: 'clients', expr: 'upper(trim(pan))', where: "pan IS NOT NULL AND trim(pan) <> ''", softDelete: true, label: 'Duplicate client PAN' },
  { name: 'ux_clients_cin', table: 'clients', expr: 'upper(trim(cin))', where: "cin IS NOT NULL AND trim(cin) <> ''", softDelete: true, label: 'Duplicate client CIN' },
  { name: 'ux_engagements_client_year_type', table: 'engagements', expr: 'client_id, financial_year, engagement_type', where: 'client_id IS NOT NULL AND deleted_at IS NULL', label: 'Duplicate engagement for the same client, financial year and type' },
  { name: 'ux_financial_years_year_code', table: 'financial_years', expr: 'year_code', where: 'year_code IS NOT NULL', label: 'Duplicate financial year code' },
  { name: 'ux_partners_membership_number', table: 'partners', expr: 'upper(trim(membership_number))', where: "membership_number IS NOT NULL AND trim(membership_number) <> ''", label: 'Duplicate partner membership number' },
  { name: 'ux_partners_pan', table: 'partners', expr: 'upper(trim(pan))', where: "pan IS NOT NULL AND trim(pan) <> ''", label: 'Duplicate partner PAN' },
  { name: 'ux_trial_balance_lines_account', table: 'trial_balance_lines', expr: 'engagement_id, account_code, period_type, version', where: 'account_code IS NOT NULL', label: 'Duplicate trial balance line (same account, period and version)' },
  { name: 'ux_trial_balances_version', table: 'trial_balances', expr: "entity_period_id, coalesce(branch_name, ''), tb_version", where: 'entity_period_id IS NOT NULL AND tb_version IS NOT NULL', label: 'Duplicate trial balance version' },
  { name: 'ux_auditor_firms_frn', table: 'auditor_firms', expr: 'upper(trim(frn))', where: "frn IS NOT NULL AND trim(frn) <> ''", label: 'Duplicate firm registration number' },
  { name: 'ux_global_signatories_membership', table: 'global_signatories', expr: 'upper(trim(membership_number))', where: "membership_number IS NOT NULL AND trim(membership_number) <> ''", label: 'Duplicate signatory membership number' },
];

/** DB-24: indexes on foreign-key / filter columns of core tables (FSG indexes live in 10_fsg_tables.sql). */
const INDEXES = [
  ['idx_review_notes_assigned_to', 'review_notes', 'assigned_to'],
  ['idx_tax_audit_engagements_statutory_version', 'tax_audit_engagements', 'statutory_version'],
  ['idx_engagements_client_id', 'engagements', 'client_id'],
  ['idx_engagements_deleted_at', 'engagements', 'deleted_at'],
  ['idx_evidence_files_uploaded_by', 'evidence_files', 'uploaded_by'],
  ['idx_audit_log_table_row', 'audit_log', 'table_name, row_id'],
  ['idx_audit_log_occurred_at', 'audit_log', 'occurred_at'],
];

/**
 * DB-27: tables whose every change is written to the append-only audit_log.
 * `exclude` keeps large or secret columns out of the log.
 */
const AUDITED_TABLES = {
  clients: { exclude: [] },
  engagements: { exclude: [] },
  engagement_assignments: { exclude: [] },
  user_roles: { exclude: [] },
  profiles: { exclude: ['password_hash'] },
  materiality_risk_assessment: { exclude: [] },
  risks: { exclude: [] },
  review_notes: { exclude: [] },
  evidence_files: { exclude: [] },
  evidence_file_links: { exclude: [] },
  trial_balance_lines: { exclude: [] },
  audit_report_setup: { exclude: [] },
  audit_report_main_content: { exclude: [] },
  audit_report_documents: { exclude: ['content'] },
  key_audit_matters: { exclude: [] },
  caro_clause_responses: { exclude: [] },
  tax_audit_engagements: { exclude: [] },
  tax_audit_clause_responses: { exclude: [] },
  tax_audit_acceptance_checks: { exclude: [] },
  entity_periods: { exclude: [] },
  engagement_records: { exclude: [] },
};
const AUDIT_IGNORED_COLUMNS = new Set(['updated_at']);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const q = (name) => `"${String(name).replace(/"/g, '""')}"`;
const lit = (value) => `'${String(value).replace(/'/g, "''")}'`;

function hasTable(db, table) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
}

function columnInfo(db, table) {
  return db.prepare(`PRAGMA table_info(${q(table)})`).all();
}

function hasColumn(db, table, column) {
  return columnInfo(db, table).some((c) => c.name === column);
}

function addColumn(db, table, column, definition) {
  if (!hasTable(db, table) || hasColumn(db, table, column)) return false;
  db.exec(`ALTER TABLE ${q(table)} ADD COLUMN ${q(column)} ${definition}`);
  return true;
}

function ensureIssueTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_integrity_issues (
      code TEXT PRIMARY KEY,
      detail TEXT NOT NULL,
      detected_at TEXT NOT NULL DEFAULT (${ISO_NOW})
    );
  `);
}

function recordIssue(db, code, detail) {
  db.prepare(`
    INSERT INTO schema_integrity_issues (code, detail) VALUES (?, ?)
    ON CONFLICT(code) DO UPDATE SET detail = excluded.detail
  `).run(code, detail);
}

function clearIssue(db, code) {
  db.prepare('DELETE FROM schema_integrity_issues WHERE code = ?').run(code);
}

function triggerExists(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(name));
}

function backupDatabase(db, backupDir, label) {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `audit_assistant.before-${label}.${stamp}.db`);
  db.prepare('VACUUM INTO ?').run(backupPath);
  if (!fs.statSync(backupPath).isFile()) throw new Error(`Backup ${backupPath} was not created.`);
  return backupPath;
}

/** Rebuild a table with a transformed CREATE statement (SQLite 12-step ALTER). Caller turns foreign keys off. */
function rebuildTable(db, table, transformCreateSql) {
  const meta = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  if (!meta) return false;
  const newSql = transformCreateSql(meta.sql);
  if (newSql === meta.sql) return false;
  const dependents = db.prepare(
    "SELECT type, name, sql FROM sqlite_master WHERE tbl_name = ? AND type IN ('index', 'trigger') AND sql IS NOT NULL"
  ).all(table);
  const tmp = `${table}__rebuild`;
  const createTmp = newSql.replace(
    new RegExp(`^CREATE TABLE\\s+(?:IF NOT EXISTS\\s+)?["\`]?${table}["\`]?`, 'i'),
    `CREATE TABLE ${q(tmp)}`
  );
  if (createTmp === newSql) throw new Error(`Could not rename CREATE statement for ${table}.`);
  db.exec(`DROP TABLE IF EXISTS ${q(tmp)}`);
  db.exec(createTmp);
  const newCols = new Set(columnInfo(db, tmp).map((c) => c.name));
  const cols = columnInfo(db, table).map((c) => c.name).filter((c) => newCols.has(c)).map(q).join(', ');
  db.exec(`INSERT INTO ${q(tmp)} (${cols}) SELECT ${cols} FROM ${q(table)}`);
  db.exec(`DROP TABLE ${q(table)}`);
  db.exec(`ALTER TABLE ${q(tmp)} RENAME TO ${q(table)}`);
  for (const dep of dependents) db.exec(dep.sql);
  return true;
}

/** Evaluate a column's DEFAULT expression so "only default values" can be detected. */
function columnHoldsOnlyDefaults(db, table, column) {
  const info = columnInfo(db, table).find((c) => c.name === column);
  if (!info) return true;
  const dflt = info.dflt_value;
  if (dflt && /strftime|datetime|CURRENT_/i.test(dflt)) {
    // Auto-filled timestamps carry no user-entered data.
    return true;
  }
  if (dflt === null || dflt === undefined) {
    return !db.prepare(`SELECT 1 FROM ${q(table)} WHERE ${q(column)} IS NOT NULL AND trim(CAST(${q(column)} AS TEXT)) <> '' LIMIT 1`).get();
  }
  return !db.prepare(
    `SELECT 1 FROM ${q(table)} WHERE ${q(column)} IS NOT NULL AND ${q(column)} IS NOT (${dflt}) AND trim(CAST(${q(column)} AS TEXT)) <> '' LIMIT 1`
  ).get();
}

function dropIndexesOnColumn(db, table, column) {
  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL").all(table);
  for (const { name } of indexes) {
    const cols = db.prepare(`PRAGMA index_info(${q(name)})`).all().map((c) => c.name);
    const sql = db.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(name)?.sql || '';
    if (cols.includes(column) || new RegExp(`\\b${column}\\b`).test(sql.split(/\bON\b/i)[1] || '')) {
      db.exec(`DROP INDEX IF EXISTS ${q(name)}`);
    }
  }
}

function roundMoney(value) {
  if (value === null || value === undefined || value === '') return value;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return value;
  // Exponent shifting avoids binary artefacts such as 1.005 * 100 = 100.49999.
  return Number(`${Math.round(Number(`${n}e2`))}e-2`);
}

/** DB-21: round amount fields of a row about to be written through the generic layer. */
function roundMoneyFields(table, row) {
  const cols = MONEY_COLUMNS[table];
  if (!cols || !row || typeof row !== 'object') return row;
  const out = { ...row };
  for (const c of cols) if (c in out) out[c] = roundMoney(out[c]);
  return out;
}

// ---------------------------------------------------------------------------
// Versioned migrations (run once, in order)
// ---------------------------------------------------------------------------

const MIGRATIONS = [
  {
    version: 1,
    name: 'missing-and-new-columns',
    up(db, log) {
      // DB-06b: columns the renderer already writes.
      addColumn(db, 'caro_clause_responses', 'version_number', 'INTEGER NOT NULL DEFAULT 1');
      addColumn(db, 'review_notes', 'unlock_reason', 'TEXT');
      // DB-12: archive (soft delete) for engagements.
      addColumn(db, 'engagements', 'deleted_at', 'TEXT');
      addColumn(db, 'engagements', 'deleted_by', 'TEXT');
      // S-17: hidden support profile.
      addColumn(db, 'profiles', 'is_hidden', 'INTEGER NOT NULL DEFAULT 0');
      log('   migration 1: added version_number, unlock_reason, deleted_at/by, is_hidden where missing');
    },
  },
  {
    version: 2,
    name: 'orphan-cleanup',
    foreignKeysOff: true,
    up(db, log) {
      // review_notes.procedure_id pointed at audit_procedures (unused). Remove the FK, keep the column.
      if (hasTable(db, 'review_notes')) {
        const fks = db.prepare('PRAGMA foreign_key_list(review_notes)').all();
        if (fks.some((fk) => fk.table === 'audit_procedures')) {
          rebuildTable(db, 'review_notes', (sql) => sql.replace(/,\s*FOREIGN KEY\s*\(\s*procedure_id\s*\)\s*REFERENCES\s+audit_procedures\s*\(\s*id\s*\)[^,)]*/i, ''));
          log('   migration 2: review_notes rebuilt without the audit_procedures foreign key');
        }
      }

      // Dead tables. A table stays ("pinned") when it holds rows, or when any table that
      // stays has a foreign key to it — otherwise inserts/deletes in that table would fail
      // with "no such table". Pinning propagates up the chain until nothing changes.
      const allTables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
      const dead = new Set(DEAD_TABLES.filter((t) => allTables.includes(t)));
      const parentsOf = new Map(allTables.map((t) => [t, db.prepare(`PRAGMA foreign_key_list(${q(t)})`).all().map((fk) => fk.table)]));
      const pinned = new Set(allTables.filter((t) => !dead.has(t)));
      const reason = new Map();
      for (const t of dead) {
        const count = db.prepare(`SELECT COUNT(*) AS n FROM ${q(t)}`).get().n;
        if (count > 0) {
          pinned.add(t);
          reason.set(t, `holds ${count} row(s)`);
        }
      }
      let changed = true;
      while (changed) {
        changed = false;
        for (const t of [...pinned]) {
          for (const parent of parentsOf.get(t) || []) {
            if (dead.has(parent) && !pinned.has(parent)) {
              pinned.add(parent);
              reason.set(parent, `is referenced by ${t}, which is kept`);
              changed = true;
            }
          }
        }
      }
      const drop = [...dead].filter((t) => !pinned.has(t));
      for (const t of drop) db.exec(`DROP TABLE ${q(t)}`);
      for (const [t, why] of reason) {
        recordIssue(db, `orphan_table_kept:${t}`, `Unused table ${t} ${why}; kept. Review it and remove it manually if not needed.`);
      }
      log(`   migration 2: ${drop.length} unused table(s) dropped; ${reason.size} kept`);

      // Dead columns: drop when they hold only defaults.
      for (const [table, columns] of Object.entries(DEAD_COLUMNS)) {
        if (!hasTable(db, table)) continue;
        for (const column of columns) {
          if (!hasColumn(db, table, column)) continue;
          if (!columnHoldsOnlyDefaults(db, table, column)) {
            recordIssue(db, `orphan_column_has_data:${table}.${column}`, `Unused column ${table}.${column} holds data; kept.`);
            continue;
          }
          try {
            dropIndexesOnColumn(db, table, column);
            db.exec(`ALTER TABLE ${q(table)} DROP COLUMN ${q(column)}`);
          } catch (error) {
            recordIssue(db, `orphan_column_not_dropped:${table}.${column}`, `Could not drop ${table}.${column}: ${error.message}`);
          }
        }
      }
      log('   migration 2: unused columns dropped where empty');
    },
  },
  {
    version: 3,
    name: 'iso-timestamps',
    up(db, log) {
      // DB-22: one timestamp format (ISO-8601 UTC) for stored values and triggers.
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
      let converted = 0;
      // A database that already ran the Permanent File upgrade protects stored versions from any
      // update. Lift only that trigger and put it back unchanged; the step is one transaction.
      const lifted = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name IN (${TIMESTAMP_REWRITE_BLOCKERS.map(lit).join(', ')})`).all();
      for (const trg of lifted) db.exec(`DROP TRIGGER ${q(trg.name)}`);
      for (const t of tables) {
        for (const c of columnInfo(db, t)) {
          if (!/_at$/.test(c.name)) continue;
          converted += db.prepare(`
            UPDATE ${q(t)} SET ${q(c.name)} = replace(${q(c.name)}, ' ', 'T') || '.000Z'
            WHERE typeof(${q(c.name)}) = 'text'
              AND ${q(c.name)} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9]:[0-9][0-9]'
          `).run().changes;
        }
      }
      for (const trg of lifted) db.exec(trg.sql);
      const triggers = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND sql LIKE '%datetime(''now'')%'").all();
      for (const trg of triggers) {
        db.exec(`DROP TRIGGER ${q(trg.name)}`);
        db.exec(trg.sql.replace(/datetime\('now'\)/g, ISO_NOW));
      }
      log(`   migration 3: ${converted} timestamp value(s) converted to ISO, ${triggers.length} trigger(s) rewritten`);
    },
  },
  {
    version: 4,
    name: 'round-money',
    up(db, log) {
      // DB-21: amounts are kept to 2 decimals.
      let changed = 0;
      for (const [t, cols] of Object.entries(MONEY_COLUMNS)) {
        if (!hasTable(db, t)) continue;
        for (const c of cols) {
          if (!hasColumn(db, t, c)) continue;
          // Round in JS (same rule as the write path): SQLite's round(1.005, 2) gives 1.0.
          const rows = db.prepare(`SELECT rowid AS rid, ${q(c)} AS v FROM ${q(t)} WHERE typeof(${q(c)}) = 'real'`).all();
          const update = db.prepare(`UPDATE ${q(t)} SET ${q(c)} = ? WHERE rowid = ?`);
          for (const { rid, v } of rows) {
            const r = roundMoney(v);
            if (r !== v) { update.run(r, rid); changed += 1; }
          }
        }
      }
      log(`   migration 4: ${changed} amount(s) rounded to 2 decimals`);
    },
  },
  {
    version: 5,
    name: 'engagement-open-closed',
    up(db, log) {
      // Assignments: Open / Closed status. Closed when closed_at is set; existing rows stay open.
      addColumn(db, 'engagements', 'closed_at', 'TEXT');
      addColumn(db, 'engagements', 'closed_by', 'TEXT');
      log('   migration 5: added engagements.closed_at / closed_by where missing');
    },
  },
  {
    version: 6,
    name: 'team-designations',
    up(db, log) {
      // Designation master (Partner, Manager, Audit Executive, Associate, Articled Assistant) and one designation per team member.
      addColumn(db, 'profiles', 'designation', 'TEXT');
      db.exec(`CREATE TABLE IF NOT EXISTS designation_master (
        id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        name TEXT NOT NULL UNIQUE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`);
      db.exec(`INSERT OR IGNORE INTO designation_master (name, sort_order) VALUES
        ('Partner', 1), ('Manager', 2), ('Audit Executive', 3), ('Associate', 4), ('Articled Assistant', 5)`);
      log('   migration 6: added profiles.designation and the designation master');
    },
  },
  {
    version: 7,
    name: 'client-address-type',
    up(db, log) {
      // Which office the client's address is: Registered Office or Head Office. Blank for existing clients.
      addColumn(db, 'clients', 'address_type', 'TEXT');
      // This step was first numbered 6 on a development branch, beside the team-designations step that kept the number. A database
      // that ran the earlier numbering skips step 6, so its column is added here too (a no-op everywhere else; the
      // designation_master table itself is created by the schema files at every start).
      addColumn(db, 'profiles', 'designation', 'TEXT');
      log('   migration 7: added clients.address_type (and profiles.designation) where missing');
    },
  },
];

const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

function runVersionedMigrations(db, { backupDir, log }) {
  const current = db.pragma('user_version', { simple: true });
  const pending = MIGRATIONS.filter((m) => m.version > current);
  if (!pending.length) return { from: current, to: current, backupPath: null };

  const hasData = hasTable(db, 'profiles') && db.prepare('SELECT COUNT(*) AS n FROM profiles').get().n > 0;
  const backupPath = hasData ? backupDatabase(db, backupDir, `schema-v${LATEST_VERSION}`) : null;
  if (backupPath) log(`   Pre-migration backup: ${backupPath}`);

  for (const migration of pending) {
    if (migration.foreignKeysOff) db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        migration.up(db, log);
        if (migration.foreignKeysOff) {
          const problems = db.prepare('PRAGMA foreign_key_check').all();
          if (problems.length) {
            throw new Error(`Migration ${migration.version} (${migration.name}) left ${problems.length} foreign key problem(s), first: ${JSON.stringify(problems[0])}`);
          }
        }
        db.pragma(`user_version = ${migration.version}`);
      })();
    } finally {
      if (migration.foreignKeysOff) db.pragma('foreign_keys = ON');
    }
  }
  return { from: current, to: LATEST_VERSION, backupPath };
}

// ---------------------------------------------------------------------------
// Ensure steps (every start, idempotent)
// ---------------------------------------------------------------------------

// T-146: columns for "type each client fact once". Added at every start when missing (not a numbered migration, so a
// numbered step added on another branch cannot clash with it). Each is optional and blank for existing rows.
function ensureClientDataColumns(db) {
  // The partner who signs for this engagement (partners.id). engagements.partner_id points at profiles, not partners, and
  // was never filled; this column is the one the letters, Form 3CA/3CB and the audit report read.
  addColumn(db, 'engagements', 'signing_partner_id', 'TEXT');
  ensureClientBranches(db);
}

// T-146: one branch list per client, typed on the client form. FSG's Branch Master (fsg_branches, one row per branch
// name of the FSG entity linked to the client) is kept in step both ways by the triggers below, so a branch typed in
// either place shows in both. FSG keeps renaming a branch that has Trial Balances (it moves them to the new name);
// the client form cannot rename or delete such a branch.
function ensureClientBranches(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS client_branches (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      address TEXT,
      -- 'us' = audited by this firm; 'branch_auditor' = audited by another auditor (named in branch_auditor)
      audited_by TEXT NOT NULL DEFAULT 'us' CHECK (audited_by IN ('us', 'branch_auditor')),
      branch_auditor TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT (${ISO_NOW}),
      updated_at TEXT NOT NULL DEFAULT (${ISO_NOW}),
      UNIQUE (client_id, name COLLATE NOCASE)
    );
    CREATE INDEX IF NOT EXISTS idx_client_branches_client_id ON client_branches(client_id);
  `);
  if (!hasTable(db, 'fsg_branches') || !hasTable(db, 'entities')) return;
  const tbUses = hasTable(db, 'trial_balances')
    ? `EXISTS (SELECT 1 FROM trial_balances t JOIN entities e ON e.id = t.entity_id
                WHERE e.client_id = OLD.client_id AND LOWER(TRIM(COALESCE(t.branch_name, ''))) = LOWER(TRIM(OLD.name)))`
    : '0';
  db.exec(`
    -- client form -> FSG
    CREATE TRIGGER IF NOT EXISTS trg_client_branches_to_fsg_insert
    AFTER INSERT ON client_branches
    BEGIN
      INSERT OR IGNORE INTO fsg_branches (entity_id, name)
        SELECT id, TRIM(NEW.name) FROM entities WHERE client_id = NEW.client_id;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_client_branches_guard_rename
    BEFORE UPDATE OF name ON client_branches
    WHEN LOWER(TRIM(NEW.name)) <> LOWER(TRIM(OLD.name)) AND ${tbUses}
    BEGIN
      SELECT RAISE(ABORT, 'This branch has Trial Balances in Financial Statement Review. Rename it there, on the Branch Master.');
    END;
    CREATE TRIGGER IF NOT EXISTS trg_client_branches_to_fsg_rename
    AFTER UPDATE OF name ON client_branches
    BEGIN
      UPDATE fsg_branches SET name = TRIM(NEW.name)
        WHERE name = TRIM(OLD.name) COLLATE NOCASE
          AND entity_id IN (SELECT id FROM entities WHERE client_id = NEW.client_id);
    END;
    CREATE TRIGGER IF NOT EXISTS trg_client_branches_guard_delete
    BEFORE DELETE ON client_branches
    WHEN ${tbUses} AND EXISTS (SELECT 1 FROM clients WHERE id = OLD.client_id)
    BEGIN
      SELECT RAISE(ABORT, 'This branch has Trial Balances in Financial Statement Review, so it cannot be deleted here.');
    END;
    CREATE TRIGGER IF NOT EXISTS trg_client_branches_to_fsg_delete
    AFTER DELETE ON client_branches
    BEGIN
      DELETE FROM fsg_branches
        WHERE name = TRIM(OLD.name) COLLATE NOCASE
          AND entity_id IN (SELECT id FROM entities WHERE client_id = OLD.client_id);
    END;

    -- FSG -> client form
    CREATE TRIGGER IF NOT EXISTS trg_fsg_branches_to_client_insert
    AFTER INSERT ON fsg_branches
    BEGIN
      INSERT OR IGNORE INTO client_branches (client_id, name)
        SELECT client_id, NEW.name FROM entities WHERE id = NEW.entity_id AND client_id IS NOT NULL;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_fsg_branches_to_client_rename
    AFTER UPDATE OF name ON fsg_branches
    BEGIN
      UPDATE client_branches SET name = NEW.name, updated_at = ${ISO_NOW}
        WHERE name = OLD.name COLLATE NOCASE
          AND client_id = (SELECT client_id FROM entities WHERE id = NEW.entity_id);
    END;
    CREATE TRIGGER IF NOT EXISTS trg_fsg_branches_to_client_delete
    AFTER DELETE ON fsg_branches
    BEGIN
      DELETE FROM client_branches
        WHERE name = OLD.name COLLATE NOCASE
          AND client_id = (SELECT client_id FROM entities WHERE id = OLD.entity_id);
    END;

    -- An FSG entity opened for the first time takes the client's branches.
    CREATE TRIGGER IF NOT EXISTS trg_entities_take_client_branches
    AFTER INSERT ON entities
    WHEN NEW.client_id IS NOT NULL
    BEGIN
      INSERT OR IGNORE INTO fsg_branches (entity_id, name)
        SELECT NEW.id, TRIM(name) FROM client_branches WHERE client_id = NEW.client_id;
    END;
  `);
  // Bring the two lists level once (both inserts are no-ops when the rows are there).
  db.exec(`
    INSERT OR IGNORE INTO client_branches (client_id, name)
      SELECT e.client_id, b.name FROM fsg_branches b JOIN entities e ON e.id = b.entity_id
       WHERE e.client_id IS NOT NULL AND EXISTS (SELECT 1 FROM clients c WHERE c.id = e.client_id);
    INSERT OR IGNORE INTO fsg_branches (entity_id, name)
      SELECT e.id, TRIM(cb.name) FROM client_branches cb JOIN entities e ON e.client_id = cb.client_id;
  `);
}

function ensureSupportTables(db) {
  db.exec(`
    -- DB-27: the signed-in user, read by audit triggers. One row; written only by the main process.
    CREATE TABLE IF NOT EXISTS app_session (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      user_id TEXT,
      updated_at TEXT NOT NULL DEFAULT (${ISO_NOW})
    );
    INSERT OR IGNORE INTO app_session (id, user_id) VALUES (1, NULL);

    -- Per-user permissions an Admin sets over the role rules (electron/permissions.cjs).
    CREATE TABLE IF NOT EXISTS user_permissions (
      user_id TEXT NOT NULL,
      permission TEXT NOT NULL,
      allowed INTEGER NOT NULL CHECK (allowed IN (0, 1)),
      granted_by TEXT NOT NULL,
      granted_at TEXT NOT NULL DEFAULT (${ISO_NOW}),
      PRIMARY KEY (user_id, permission)
    );

    -- DB-27: append-only change log written by triggers.
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      occurred_at TEXT NOT NULL DEFAULT (${ISO_NOW}),
      actor_user_id TEXT,
      table_name TEXT NOT NULL,
      row_id TEXT,
      action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
      old_values TEXT,
      new_values TEXT
    );
    CREATE TRIGGER IF NOT EXISTS guard_audit_log_no_update BEFORE UPDATE ON audit_log
    BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed.'); END;
    CREATE TRIGGER IF NOT EXISTS guard_audit_log_no_delete BEFORE DELETE ON audit_log
    BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed.'); END;
  `);
  if (hasTable(db, 'audit_trail')) {
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS guard_audit_trail_no_update BEFORE UPDATE ON audit_trail
      BEGIN SELECT RAISE(ABORT, 'The audit trail cannot be changed.'); END;
      CREATE TRIGGER IF NOT EXISTS guard_audit_trail_no_delete BEFORE DELETE ON audit_trail
      BEGIN SELECT RAISE(ABORT, 'The audit trail cannot be changed.'); END;
    `);
  }
}

function ensureDeleteGuards(db) {
  // DB-11: users are deactivated, never deleted (deleting cascaded into evidence and the audit trail).
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS guard_profiles_no_delete BEFORE DELETE ON profiles
    BEGIN SELECT RAISE(ABORT, 'Users cannot be deleted; deactivate the account instead.'); END;
  `);
  // DB-14 / DB-13: a client with engagements cannot be deleted.
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS guard_clients_delete_with_engagements BEFORE DELETE ON clients
    WHEN EXISTS (SELECT 1 FROM engagements WHERE client_id = OLD.id)
    BEGIN SELECT RAISE(ABORT, 'This client has engagements; archive or reassign them before deleting the client.'); END;
  `);
  // DB-12: only an archived engagement can be deleted (permanent delete).
  if (hasColumn(db, 'engagements', 'deleted_at')) {
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS guard_engagements_delete_unarchived BEFORE DELETE ON engagements
      WHEN OLD.deleted_at IS NULL
      BEGIN SELECT RAISE(ABORT, 'Archive the engagement before deleting it permanently.'); END;
    `);
  }
  // DB-20: an engagement keeps its client; evidence belongs to an engagement.
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS guard_engagements_client_not_cleared BEFORE UPDATE OF client_id ON engagements
    WHEN NEW.client_id IS NULL AND OLD.client_id IS NOT NULL
    BEGIN SELECT RAISE(ABORT, 'An engagement must keep its client.'); END;
    CREATE TRIGGER IF NOT EXISTS guard_evidence_files_engagement_required BEFORE INSERT ON evidence_files
    WHEN NEW.engagement_id IS NULL
    BEGIN SELECT RAISE(ABORT, 'Evidence must belong to an engagement.'); END;
  `);
}

// T-141 final fix wave (whole-branch review I-3): an adjustment entry is shared by every assignment of its client and
// year, so deleting it (a draft, or its Trial Balance by cascade) would take a closed assignment's Evidence Vault links
// with it (trigger tb_aje_remove_evidence_links). Nothing of a closed assignment changes (engagement-locks.cjs), so such
// an entry is not deleted. Installed here, after migration 5 has added engagements.closed_at.
const CLOSED_ASSIGNMENT_AJE_GUARD = `
  CREATE TRIGGER IF NOT EXISTS guard_tb_aje_closed_assignment_links BEFORE DELETE ON tb_aje
  WHEN EXISTS (SELECT 1 FROM evidence_file_links l JOIN engagements e ON e.id = l.engagement_id
    WHERE l.place_kind = 'fs-adjustment' AND l.place_id LIKE '%:' || OLD.id AND e.closed_at IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'A closed assignment holds files for this adjustment entry, so it cannot be deleted. Reopen the assignment first.'); END;
`;

function ensureClosedAssignmentGuards(db) {
  if (!hasTable(db, 'tb_aje') || !hasTable(db, 'evidence_file_links') || !hasColumn(db, 'engagements', 'closed_at')) return;
  db.exec(CLOSED_ASSIGNMENT_AJE_GUARD);
}

function installGuardIfClean(db, code, label, violationSql, triggerSqls) {
  const names = triggerSqls.map((s) => s.match(/CREATE TRIGGER IF NOT EXISTS (\w+)/)[1]);
  if (names.every((n) => triggerExists(db, n))) return;
  const bad = db.prepare(violationSql).get();
  if (bad && bad.n > 0) {
    recordIssue(db, code, `${label}: ${bad.n} existing row(s) do not comply; guard not installed yet.`);
    return;
  }
  for (const sql of triggerSqls) db.exec(sql);
  clearIssue(db, code);
}

function ensureReferenceGuards(db) {
  const allowed = USER_REFERENCE_ALLOWED.map(lit).join(', ');
  for (const [table, columns] of Object.entries(USER_REFERENCE_COLUMNS)) {
    if (!hasTable(db, table)) continue;
    for (const column of columns) {
      if (!hasColumn(db, table, column)) continue;
      const cond = (ref) => `${ref}.${q(column)} IS NOT NULL AND ${ref}.${q(column)} NOT IN (${allowed}) AND NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = ${ref}.${q(column)})`;
      const msg = lit(`${table}.${column} must refer to an existing user.`);
      installGuardIfClean(db, `user_reference:${table}.${column}`, `${table}.${column} (user reference)`,
        `SELECT COUNT(*) AS n FROM ${q(table)} t WHERE ${cond('t')}`,
        [
          `CREATE TRIGGER IF NOT EXISTS guard_ref_${table}_${column}_ins BEFORE INSERT ON ${q(table)} WHEN ${cond('NEW')} BEGIN SELECT RAISE(ABORT, ${msg}); END;`,
          `CREATE TRIGGER IF NOT EXISTS guard_ref_${table}_${column}_upd BEFORE UPDATE OF ${q(column)} ON ${q(table)} WHEN ${cond('NEW')} BEGIN SELECT RAISE(ABORT, ${msg}); END;`,
        ]);
    }
  }
  for (const ref of VALUE_REFERENCES) {
    if (!hasTable(db, ref.table) || !hasTable(db, ref.parent) || !hasColumn(db, ref.table, ref.column)) continue;
    const cond = (r) => `${r}.${q(ref.column)} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${q(ref.parent)} WHERE ${q(ref.parentColumn)} = ${r}.${q(ref.column)})`;
    const msg = lit(`${ref.table}.${ref.column} must exist in ${ref.parent}.`);
    installGuardIfClean(db, `reference:${ref.table}.${ref.column}`, `${ref.table}.${ref.column}`,
      `SELECT COUNT(*) AS n FROM ${q(ref.table)} t WHERE ${cond('t')}`,
      [
        `CREATE TRIGGER IF NOT EXISTS guard_ref_${ref.table}_${ref.column}_ins BEFORE INSERT ON ${q(ref.table)} WHEN ${cond('NEW')} BEGIN SELECT RAISE(ABORT, ${msg}); END;`,
        `CREATE TRIGGER IF NOT EXISTS guard_ref_${ref.table}_${ref.column}_upd BEFORE UPDATE OF ${q(ref.column)} ON ${q(ref.table)} WHEN ${cond('NEW')} BEGIN SELECT RAISE(ABORT, ${msg}); END;`,
      ]);
  }
}

function ensureEnumGuards(db) {
  const guards = [...ENUM_GUARDS];
  for (const [table, cols] of Object.entries(BOOLEAN_COLUMNS)) {
    for (const column of cols) guards.push({ table, column, values: [0, 1] });
  }
  for (const g of guards) {
    if (!hasTable(db, g.table) || !hasColumn(db, g.table, g.column)) continue;
    const list = g.values.map((v) => (typeof v === 'number' ? String(v) : lit(v))).join(', ');
    const cond = (r) => `${r}.${q(g.column)} IS NOT NULL AND ${r}.${q(g.column)} NOT IN (${list})`;
    const msg = lit(`Invalid value for ${g.table}.${g.column}.`);
    installGuardIfClean(db, `enum:${g.table}.${g.column}`, `${g.table}.${g.column} (allowed values)`,
      `SELECT COUNT(*) AS n FROM ${q(g.table)} t WHERE ${cond('t')}`,
      [
        `CREATE TRIGGER IF NOT EXISTS guard_enum_${g.table}_${g.column}_ins BEFORE INSERT ON ${q(g.table)} WHEN ${cond('NEW')} BEGIN SELECT RAISE(ABORT, ${msg}); END;`,
        `CREATE TRIGGER IF NOT EXISTS guard_enum_${g.table}_${g.column}_upd BEFORE UPDATE OF ${q(g.column)} ON ${q(g.table)} WHEN ${cond('NEW')} BEGIN SELECT RAISE(ABORT, ${msg}); END;`,
      ]);
  }
}

function ensureUniqueIndexes(db) {
  for (const rule of UNIQUE_RULES) {
    if (!hasTable(db, rule.table)) continue;
    const needed = rule.expr.replace(/\b(upper|trim|coalesce)\(/g, '(').replace(/'[^']*'/g, '')
      .split(/[^a-z_]+/).filter(Boolean);
    if (rule.where.includes('deleted_at')) needed.push('deleted_at');
    if (needed.some((c) => !hasColumn(db, rule.table, c))) continue;
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?").get(rule.name)) continue;
    let where = rule.where;
    if (rule.softDelete && hasColumn(db, rule.table, 'deleted_at')) where += ' AND deleted_at IS NULL';
    const dup = db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM ${q(rule.table)} WHERE ${where} GROUP BY ${rule.expr} HAVING COUNT(*) > 1)`).get();
    if (dup.n > 0) {
      recordIssue(db, `unique:${rule.name}`, `${rule.label}: ${dup.n} duplicate group(s) exist; resolve them and the rule is enforced on the next start.`);
      continue;
    }
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ${q(rule.name)} ON ${q(rule.table)} (${rule.expr}) WHERE ${where}`);
    clearIssue(db, `unique:${rule.name}`);
  }
}

function ensureIndexes(db) {
  for (const [name, table, cols] of INDEXES) {
    if (!hasTable(db, table)) continue;
    if (cols.split(',').map((c) => c.trim()).some((c) => !hasColumn(db, table, c))) continue;
    db.exec(`CREATE INDEX IF NOT EXISTS ${q(name)} ON ${q(table)} (${cols})`);
  }
}

function ensureAuditTriggers(db) {
  for (const [table, cfg] of Object.entries(AUDITED_TABLES)) {
    if (!hasTable(db, table)) continue;
    const cols = columnInfo(db, table).map((c) => c.name)
      .filter((c) => !cfg.exclude.includes(c) && !AUDIT_IGNORED_COLUMNS.has(c));
    if (!cols.length) continue;
    // SQLite functions take at most 127 arguments: build the object in chunks of 60 columns.
    const json = (ref) => {
      let expr = null;
      for (let i = 0; i < cols.length; i += 60) {
        const chunk = cols.slice(i, i + 60);
        expr = expr === null
          ? `json_object(${chunk.map((c) => `${lit(c)}, ${ref}.${q(c)}`).join(', ')})`
          : `json_set(${expr}, ${chunk.map((c) => `${lit(`$.${c}`)}, ${ref}.${q(c)}`).join(', ')})`;
      }
      return expr;
    };
    const pk = cols.includes('id') ? 'id' : null;
    const rowId = (ref) => (pk ? `CAST(${ref}.${q(pk)} AS TEXT)` : `CAST(${ref}.rowid AS TEXT)`);
    const actor = '(SELECT user_id FROM app_session WHERE id = 1)';
    // The column set changes when the schema changes: regenerate when it differs.
    const signature = `/* audit:${cols.join(',')} */`;
    const defs = [
      [`audit_${table}_ins`, `AFTER INSERT ON ${q(table)} BEGIN INSERT INTO audit_log (actor_user_id, table_name, row_id, action, new_values) VALUES (${actor}, ${lit(table)}, ${rowId('NEW')}, 'INSERT', ${json('NEW')}); END`],
      [`audit_${table}_upd`, `AFTER UPDATE ON ${q(table)} WHEN ${json('OLD')} IS NOT ${json('NEW')} BEGIN INSERT INTO audit_log (actor_user_id, table_name, row_id, action, old_values, new_values) VALUES (${actor}, ${lit(table)}, ${rowId('NEW')}, 'UPDATE', ${json('OLD')}, ${json('NEW')}); END`],
      [`audit_${table}_del`, `AFTER DELETE ON ${q(table)} BEGIN INSERT INTO audit_log (actor_user_id, table_name, row_id, action, old_values) VALUES (${actor}, ${lit(table)}, ${rowId('OLD')}, 'DELETE', ${json('OLD')}); END`],
    ];
    for (const [name, body] of defs) {
      const existing = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(name);
      const sql = `CREATE TRIGGER ${name} ${signature} ${body}`;
      if (existing?.sql === sql) continue;
      if (existing) db.exec(`DROP TRIGGER ${q(name)}`);
      db.exec(sql);
    }
  }
}

function setSessionUser(db, userId) {
  if (!db || !hasTable(db, 'app_session')) return;
  db.prepare(`UPDATE app_session SET user_id = ?, updated_at = ${ISO_NOW} WHERE id = 1`).run(userId || null);
}

/**
 * Run versioned migrations, then all ensure steps. Returns a summary for logging.
 * Must be called after the schema files and legacy additive migrations ran.
 */
function migrateDatabase(db, { backupDir, log = () => {} }) {
  ensureIssueTable(db);
  const result = runVersionedMigrations(db, { backupDir, log });
  db.transaction(() => {
    ensureClientDataColumns(db);
    ensureSupportTables(db);
    ensureDeleteGuards(db);
    ensureClosedAssignmentGuards(db);
    ensureIndexes(db);
    ensureUniqueIndexes(db);
    ensureReferenceGuards(db);
    ensureEnumGuards(db);
    ensureAuditTriggers(db);
    setSessionUser(db, null);
  })();
  const issues = db.prepare('SELECT code, detail FROM schema_integrity_issues ORDER BY code').all();
  for (const issue of issues) log(`   ⚠️  integrity: ${issue.detail}`);
  return { ...result, issues };
}

module.exports = {
  CLOSED_ASSIGNMENT_AJE_GUARD,
  DEAD_TABLES,
  DEAD_COLUMNS,
  ENUM_GUARDS,
  LATEST_VERSION,
  MONEY_COLUMNS,
  migrateDatabase,
  roundMoney,
  roundMoneyFields,
  setSessionUser,
};
