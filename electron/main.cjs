const { app, BrowserWindow, ipcMain, Menu, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { getDevelopmentUserDataPath } = require('./dev-user-data.cjs');

const developmentUserDataPath = getDevelopmentUserDataPath(
  process.env,
  app.getPath('userData'),
);
if (developmentUserDataPath) {
  fs.mkdirSync(developmentUserDataPath, { recursive: true });
  app.setPath('userData', developmentUserDataPath);
  console.log('Using isolated VERA development userData:', developmentUserDataPath);
}

const { initializeAutoUpdater } = require('./auto-updater.cjs');
const {
  buildEngagementScope,
  canAccessTable,
  columnNameError,
  SEALED_EVIDENCE_MESSAGE,
  evidenceWrite,
  isSealedEvidence,
  engagementClientChangeError,
  engagementCreateError,
  evidencePathError,
  findCanonicalEvidenceFile,
  getAuthorizationContext,
  hasEngagementAccess,
  isProtectedUpdate,
  rowIsAuthorized,
  VALID_ROLES,
} = require('./sqlite-authorization.cjs');
const { CLOSED_MESSAGE, isClosedEngagement, lockedWrite } = require('./engagement-locks.cjs');
const { can, loadOverrides, setPermission, writePermission } = require('./permissions.cjs');
const { ADMIN_LOG_ENTITY, AccountRejection, deleteUser, recordAdminActivity, setUserActive } = require('./admin-accounts.cjs');
const crypto = require('crypto');
const { ensureFirmPlace } = require('./firm-place-migration.cjs');
const { migrateDatabase, roundMoneyFields, setSessionUser } = require('./db-migrations.cjs');
const { assertFinancialYearStart, assertTallyHost, parsePort } = require('./tally-guard.cjs');
let Database;
let bcrypt;

function safeLog(...args) {
  try {
    console.log(...args);
  } catch (error) {
    if (!error || error.code !== 'EPIPE') {
      // Ignore logging failures to keep the main process stable.
    }
  }
}

// ODBC is optional - only load if available
let odbc = null;
try {
  odbc = require('odbc');
} catch (error) {
  console.warn('ODBC module not available - Tally integration will be disabled');
}

// SQLite is optional - only load if available
let sqliteDb = null;
function getSqliteDb() {
  try {
    if (!Database) {
      try {
        Database = require('better-sqlite3');
        safeLog('✅ better-sqlite3 loaded successfully');
      } catch (error) {
        safeLog('❌ better-sqlite3 module not available:', error.message);
        safeLog('   Error details:', error.stack);
        safeLog('   This usually means the module needs to be rebuilt for Electron.');
        safeLog('   Try running: npx electron-rebuild -f -w better-sqlite3');
        return null;
      }
    }
    if (!bcrypt) {
      try {
        bcrypt = require('bcrypt');
        safeLog('✅ bcrypt loaded successfully');
      } catch (error) {
        safeLog('❌ bcrypt module not available:', error.message);
        safeLog('   Error details:', error.stack);
        safeLog('   This usually means the module needs to be rebuilt for Electron.');
        safeLog('   Try running: npx electron-rebuild -f -w bcrypt');
        return null;
      }
    }
    if (!sqliteDb) {
      try {
        const userDataPath = app.getPath('userData');
        const dbPath = path.join(userDataPath, 'audit_assistant.db');
        sqliteDb = new Database(dbPath);

        // Enable foreign keys and optimizations
        sqliteDb.pragma('foreign_keys = ON');
        sqliteDb.pragma('journal_mode = WAL');
        sqliteDb.pragma('synchronous = NORMAL');

        safeLog('✅ SQLite database opened at:', dbPath);
        safeLog('🔧 Initializing database schema from schema files...');

        // Always initialize full schema to ensure all tables exist
        // This is idempotent (uses CREATE TABLE IF NOT EXISTS)
        // DO NOT wrap in try-catch - we want this to fail loudly if there's a problem
        const failedSchemaStatements = initializeDatabaseSchema(sqliteDb);
        const firmPlaceBackup = ensureFirmPlace(sqliteDb, path.join(userDataPath, 'backups'));
        if (firmPlaceBackup) safeLog('Firm Place upgrade backup:', firmPlaceBackup);
        runAuditReportSetupSchemaMigration(sqliteDb);
        runClientTallyAccessMigration(sqliteDb);
        runAuditReportMainContentSchemaMigration(sqliteDb);
        runEngagementLetterTemplateTypeMigration(sqliteDb, path.join(userDataPath, 'backups'));
        runLegacyTrialBalanceTableCleanup(sqliteDb, userDataPath);
        // DB-02: versioned migrations + integrity guards (see electron/db-migrations.cjs).
        const migration = migrateDatabase(sqliteDb, { backupDir: path.join(userDataPath, 'backups'), log: safeLog });
        safeLog(`   Schema version ${migration.from} -> ${migration.to}; ${migration.issues.length} integrity issue(s) recorded.`);
        retryFailedSchemaStatements(sqliteDb, failedSchemaStatements);
        safeLog('✅ All database tables initialized successfully!');
        runTaxAuditAy2025Backfill(sqliteDb);

      } catch (dbError) {
        safeLog('❌ Failed to create SQLite database:', dbError.message);
        safeLog('   Error details:', dbError.stack);

        // Show error dialog to user
        const { dialog } = require('electron');
        if (app && app.isReady()) {
          dialog.showErrorBox(
            'Database Initialization Error',
            `Failed to initialize database:\n\n${dbError.message}\n\nDetails: ${dbError.stack ? dbError.stack.substring(0, 500) : 'See console logs'}\n\nPlease check the console for full details and reinstall if the problem persists.`
          );
        }

        throw dbError;
      }
    }

    return sqliteDb;
  } catch (error) {
    safeLog('❌ Failed to initialize SQLite database:', error.message);
    safeLog('   Full error:', error.stack);
    return null;
  }
}

/**
 * Initialize database schema by reading and executing all schema files
 * Uses ONLY the schema files from sqlite/schema/ directory
 */
function initializeDatabaseSchema(db) {
  safeLog('   📦 Initializing database schema from SQL files...');

  // Helper function to clean SQL statement - removes comments but keeps the SQL
  const cleanStatement = (stmt) => {
    return stmt
      .split('\n')
      .map(line => line.trim())
      .filter(line => !line.startsWith('--'))  // Remove comment-only lines
      .join('\n')
      .trim();
  };

  // Smart SQL statement splitter that respects BEGIN...END blocks
  const splitSqlStatements = (sql) => {
    const statements = [];
    let currentStatement = '';
    let beginCount = 0;
    
    // Split by semicolon but track BEGIN/END depth
    const lines = sql.split('\n');
    
    for (let line of lines) {
      const trimmed = line.trim();
      
      // Skip comment-only lines
      if (trimmed.startsWith('--')) {
        continue;
      }
      
      // Add line to current statement
      currentStatement += line + '\n';
      
      // Track BEGIN/END depth (case-insensitive, word boundaries)
      const upperLine = trimmed.toUpperCase();
      if (/\bBEGIN\b/.test(upperLine)) {
        beginCount++;
      }
      if (/\bEND\b/.test(upperLine)) {
        beginCount--;
      }
      
      // If line ends with semicolon and we're not inside a BEGIN...END block
      if (trimmed.endsWith(';') && beginCount === 0) {
        const cleaned = cleanStatement(currentStatement);
        if (cleaned.length > 0) {
          statements.push(cleaned);
        }
        currentStatement = '';
      }
    }
    
    // Add any remaining statement
    if (currentStatement.trim().length > 0) {
      const cleaned = cleanStatement(currentStatement);
      if (cleaned.length > 0) {
        statements.push(cleaned);
      }
    }
    
    return statements;
  };

  // Determine schema directory location - try multiple paths
  let schemaDir = null;
  const possiblePaths = [];

  if (app.isPackaged) {
    // In production, try resources path first
    possiblePaths.push(path.join(process.resourcesPath, 'sqlite', 'schema'));
    possiblePaths.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'sqlite', 'schema'));
    possiblePaths.push(path.join(__dirname, '..', 'sqlite', 'schema'));
    safeLog('   📦 Running as packaged app');
    safeLog('   resourcesPath:', process.resourcesPath);
  } else {
    // In development
    possiblePaths.push(path.join(__dirname, '..', 'sqlite', 'schema'));
    possiblePaths.push(path.join(process.cwd(), 'sqlite', 'schema'));
    safeLog('   🔧 Running in development mode');
  }

  // Find first existing schema directory
  for (const p of possiblePaths) {
    safeLog(`   Checking path: ${p}`);
    if (fs.existsSync(p)) {
      schemaDir = p;
      safeLog(`   ✓ Found schema directory at: ${p}`);
      break;
    }
  }

  if (!schemaDir) {
    const errorMsg = `Schema directory not found! Tried paths:\n${possiblePaths.join('\n')}`;
    safeLog(`   ❌ ${errorMsg}`);
    throw new Error(errorMsg);
  }

  const schemaFiles = [
    '01_core_tables.sql',
    '02_audit_workflow_tables.sql',
    '03_audit_program_tables.sql',
    '04_audit_report_tables.sql',
    '05_trial_balance_tables.sql',
    '08_template_system_tables.sql',
    '09_tax_audit_tables.sql',
    '10_fsg_tables.sql',
    '11_caat_tables.sql',
    '12_permanent_file_tables.sql',
    '13_engagement_records.sql',
  ];

  safeLog(`   Executing ${schemaFiles.length} schema files...`);

  let totalSuccess = 0;
  let totalSkip = 0;
  let totalErrors = 0;
  // DB-01: failed statements are retried after the migrations (an index may need a
  // column that a migration adds) and are fatal if they still fail.
  const failedStatements = [];

  schemaFiles.forEach((file, index) => {
    const filePath = path.join(schemaDir, file);

    if (!fs.existsSync(filePath)) {
      safeLog(`   ❌ Schema file not found: ${filePath}`);
      throw new Error(`Missing required schema file: ${file}`);
    }

    const sql = fs.readFileSync(filePath, 'utf8');

    if (!sql || sql.trim().length === 0) {
      safeLog(`   ⚠️  Schema file is empty: ${file}`);
      return;
    }

    // Use smart SQL splitter that handles BEGIN...END blocks properly
    const statements = splitSqlStatements(sql);

    let successCount = 0;
    let skipCount = 0;
    let errorCount = 0;

    for (const statement of statements) {
      try {
        // Execute statement (already includes semicolon from splitter)
        db.exec(statement);
        successCount++;
      } catch (error) {
        // "already exists" errors are OK - table/index/trigger already there
        if (error.message && error.message.includes('already exists')) {
          skipCount++;
        } else {
          // Real error - log it but continue with other statements
          errorCount++;
          failedStatements.push({ file, statement, message: error.message });
          safeLog(`      ⚠️  Error in ${file}: ${error.message}`);
          // Log statement preview for debugging
          const preview = statement.substring(0, 100).replace(/\n/g, ' ');
          safeLog(`         Statement: ${preview}...`);
        }
      }
    }

    totalSuccess += successCount;
    totalSkip += skipCount;
    totalErrors += errorCount;

    if (errorCount > 0) {
      safeLog(`   ${index + 1}. ⚠️  ${file} - ${successCount} ok, ${skipCount} existed, ${errorCount} errors`);
    } else {
      safeLog(`   ${index + 1}. ✓ ${file} - ${successCount} ok, ${skipCount} existed`);
    }
  });

  safeLog(`   📊 Total: ${totalSuccess} statements executed, ${totalSkip} already existed, ${totalErrors} errors`);

  // Verify tables created
  const tableCount = db.prepare(
    "SELECT COUNT(*) as count FROM sqlite_master WHERE type='table'"
  ).get();

  safeLog(`✅ Database schema initialized! (${tableCount.count} tables)`);

  // Verify specific important tables exist
  const importantTables = [
    'clients',
    'engagements',
    'profiles',
    'user_roles',
    'financial_years',
    'audit_programs_new',
    'risks',
    'evidence_files'
  ];
  const missingTables = [];
  for (const tableName of importantTables) {
    const exists = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name=?"
    ).get(tableName);
    if (!exists) {
      missingTables.push(tableName);
      safeLog(`   ❌ Missing table: ${tableName}`);
    }
  }

  if (missingTables.length > 0) {
    throw new Error(`Critical tables missing after initialization: ${missingTables.join(', ')}`);
  }

  safeLog(`✅ Verified all ${importantTables.length} critical tables exist`);
  return failedStatements;
}

/** DB-01: statements that failed before the migrations must succeed now, or start-up stops. */
function retryFailedSchemaStatements(db, failedStatements) {
  const stillFailing = [];
  for (const item of failedStatements) {
    try {
      db.exec(item.statement);
    } catch (error) {
      if (!(error.message && error.message.includes('already exists'))) {
        stillFailing.push(`${item.file}: ${error.message} [${item.statement.substring(0, 120).replace(/\s+/g, ' ')}]`);
      }
    }
  }
  if (stillFailing.length) {
    throw new Error(`Database schema could not be applied completely: ${stillFailing.join(' | ')}`);
  }
}

/**
 * T-019: remove the legacy trial-balance tables that had no reader or writer
 * (schedule_iii_config and the tb_new_* family, formerly declared in
 * 05_trial_balance_tables.sql). Owner decision 2026-11-02: drop them only when
 * every one of them is empty, after a consistent copy of the database has been
 * written to <userData>/backups. If any still holds rows nothing is dropped and
 * the tables are left for review. trial_balance_lines and
 * engagement_trial_balance_* are shared with other modules and are kept.
 */
function runLegacyTrialBalanceTableCleanup(db, userDataPath) {
  // Children before their parent (tb_new_* rows reference tb_new_entity_info).
  const legacyTables = [
    'tb_new_ledgers',
    'tb_new_stock_items',
    'tb_new_classification_mappings',
    'tb_new_sessions',
    'tb_new_entity_info',
    'schedule_iii_config',
  ];
  const present = legacyTables.filter((table) => db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
  ).get(table));
  if (present.length === 0) return;

  const nonEmpty = present.filter((table) => db.prepare(`SELECT 1 FROM "${table}" LIMIT 1`).get());
  if (nonEmpty.length > 0) {
    safeLog(`   ⚠️  Legacy trial balance tables kept because they contain data: ${nonEmpty.join(', ')}`);
    return;
  }

  const backupDir = path.join(userDataPath, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `audit_assistant-before-T019-legacy-tb-cleanup-${stamp}.db`);
  db.prepare('VACUUM INTO ?').run(backupPath);
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup before legacy table cleanup was not written: ${backupPath}`);
  }

  db.transaction(() => {
    for (const table of present) {
      db.exec(`DROP TABLE IF EXISTS "${table}"`);
    }
  })();
  safeLog(`   Legacy trial balance tables removed (${present.join(', ')}); backup: ${backupPath}`);
}

// Create Client > "Allow access to Tally": records the user's consent and the linked Tally company on the client.
// Additive only (two nullable columns); existing rows keep tally_access = 0.
function runClientTallyAccessMigration(db) {
  const tableExists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = 'clients'").get();
  if (!tableExists) return;
  const existing = new Set(db.prepare('PRAGMA table_info(clients)').all().map((c) => c.name));
  const added = [];
  for (const [col, def] of [['tally_access', 'INTEGER NOT NULL DEFAULT 0'], ['tally_company', 'TEXT']]) {
    if (existing.has(col)) continue;
    db.exec(`ALTER TABLE clients ADD COLUMN "${col}" ${def}`);
    added.push(col);
  }
  if (added.length) safeLog(`   Clients schema migration added: ${added.join(', ')}`);
}

function runAuditReportSetupSchemaMigration(db) {
  const tableExists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name = 'audit_report_setup'"
  ).get();

  if (!tableExists) {
    return;
  }

  const existingColumns = new Set(
    db.prepare('PRAGMA table_info(audit_report_setup)').all().map((column) => column.name)
  );

  const requiredColumns = [
    ['is_standalone', 'INTEGER DEFAULT 1'],
    ['is_public_unlisted_company', 'INTEGER DEFAULT 0'],
    ['is_private_exceeding_threshold', 'INTEGER DEFAULT 0'],
    ['is_private_non_exceeding_threshold', 'INTEGER DEFAULT 0'],
    ['private_turnover_above_50cr', 'INTEGER DEFAULT 0'],
    ['private_borrowing_above_25cr', 'INTEGER DEFAULT 0'],
    ['caro_exclusion_reason', 'TEXT'],
    ['caro_annexure_letter', "TEXT DEFAULT 'A'"],
    ['ifc_annexure_letter', "TEXT DEFAULT 'B'"],
    ['company_profit_or_loss', 'TEXT'],
    ['branch_locations', 'TEXT'],
    ['predecessor_auditor_name', 'TEXT'],
    ['predecessor_report_date', 'TEXT'],
    ['has_subsidiaries', 'INTEGER DEFAULT 0'],
    ['is_holding_company', 'INTEGER DEFAULT 0'],
    ['is_subsidiary', 'INTEGER DEFAULT 0'],
    ['has_associates', 'INTEGER DEFAULT 0'],
    ['paid_up_capital', 'REAL DEFAULT 0'],
    ['reserves_surplus', 'REAL DEFAULT 0'],
    ['borrowings_amount', 'REAL DEFAULT 0'],
    ['report_status', "TEXT DEFAULT 'draft'"],
    ['locked_at', 'TEXT'],
    ['locked_by', 'TEXT'],
    ['unlock_reason', 'TEXT'],
    ['unlocked_at', 'TEXT'],
    ['unlocked_by', 'TEXT'],
  ];

  const addedColumns = [];
  for (const [columnName, definition] of requiredColumns) {
    if (existingColumns.has(columnName)) {
      continue;
    }

    db.exec(`ALTER TABLE audit_report_setup ADD COLUMN "${columnName}" ${definition}`);
    addedColumns.push(columnName);
  }

  if (addedColumns.length > 0) {
    safeLog(`   Audit report setup schema migration added: ${addedColumns.join(', ')}`);
  }
}

function runAuditReportMainContentSchemaMigration(db) {
  const tableExists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name = 'audit_report_main_content'"
  ).get();

  if (!tableExists) {
    return;
  }

  const existingColumns = new Set(
    db.prepare('PRAGMA table_info(audit_report_main_content)').all().map((column) => column.name)
  );

  const requiredColumns = [
    ['basis_for_opinion_is_example', 'INTEGER DEFAULT 0'],
    ['going_concern_details', 'TEXT'],
    ['going_concern_note_ref', 'TEXT'],
    ['finalized_at', 'TEXT'],
    ['finalized_by', 'TEXT'],
    ['board_report_status', 'TEXT'],
    ['board_report_misstatement_details', 'TEXT'],
    ['clause_143_3_a_status', 'TEXT'],
    ['clause_143_3_a_details', 'TEXT'],
    ['clause_143_3_b_audit_trail_status', 'TEXT'],
    ['clause_143_3_b_audit_trail_details', 'TEXT'],
    ['clause_143_3_b_server_outside_india', 'INTEGER'],
    ['clause_143_3_c_branch_returns', 'TEXT'],
    ['clause_143_3_e_going_concern_impact', 'TEXT'],
    ['clause_143_3_f_directors_disqualified', 'INTEGER'],
    ['clause_143_3_f_disqualified_details', 'TEXT'],
    ['clause_143_3_g_qualification_impact', 'TEXT'],
    ['clause_143_3_h_remuneration_status', 'TEXT'],
    ['clause_143_3_h_details', 'TEXT'],
    ['clause_143_3_i_ifc_qualification', 'TEXT'],
    ['rule_11_a_pending_litigations', 'TEXT'],
    ['rule_11_a_note_ref', 'TEXT'],
    ['rule_11_b_long_term_contracts', 'TEXT'],
    ['rule_11_b_note_ref', 'TEXT'],
    ['rule_11_c_iepf_status', 'TEXT'],
    ['rule_11_c_delay_amount', 'REAL'],
    ['rule_11_c_delay_details', 'TEXT'],
    ['rule_11_e_dividend_status', 'TEXT'],
    ['rule_11_e_dividend_note_ref', 'TEXT'],
    ['rule_11_e_dividend_details', 'TEXT'],
    ['rule_11_e_interim_dividend_paid', 'INTEGER'],
    ['rule_11_e_interim_dividend_declared_not_paid', 'INTEGER'],
    ['rule_11_e_final_dividend_previous_year', 'INTEGER'],
    ['rule_11_e_final_dividend_proposed', 'INTEGER'],
    ['rule_11_f_audit_trail_status', 'TEXT'],
    ['rule_11_f_audit_trail_details', 'TEXT'],
    ['rule_11_g_funds_advanced_status', 'TEXT'],
    ['rule_11_g_funds_advanced_details', 'TEXT'],
  ];

  const addedColumns = [];
  for (const [columnName, definition] of requiredColumns) {
    if (existingColumns.has(columnName)) {
      continue;
    }

    db.exec(`ALTER TABLE audit_report_main_content ADD COLUMN "${columnName}" ${definition}`);
    addedColumns.push(columnName);
  }

  if (addedColumns.length > 0) {
    safeLog(`   Audit report main content schema migration added: ${addedColumns.join(', ')}`);
  }
}

function runEngagementLetterTemplateTypeMigration(db, backupDir) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'engagement_letter_templates'").get();

  if (!table?.sql) {
    return;
  }

  const requiredTemplateTypes = [
    'statutory_audit_company_without_ifc',
    'statutory_audit_company_with_ifc',
    'tax_audit_partnership_3ca',
    'tax_audit_partnership_3cb',
  ];

  if (requiredTemplateTypes.every((type) => table.sql.includes(`'${type}'`))) {
    return;
  }

  safeLog('   Migrating engagement letter template type constraint...');

  // DB-03: back up first and keep every row that cannot be carried over.
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `audit_assistant.pre-letter-template-migration.${stamp}.db`);
  db.prepare('VACUUM INTO ?').run(backupPath);

  const placeholders = requiredTemplateTypes.map(() => '?').join(', ');
  const droppedRows = db.prepare(
    `SELECT * FROM engagement_letter_templates WHERE template_type NOT IN (${placeholders})`
  ).all(...requiredTemplateTypes);
  if (droppedRows.length) {
    const exportPath = path.join(backupDir, `engagement_letter_templates.not-migrated.${stamp}.json`);
    fs.writeFileSync(exportPath, JSON.stringify(droppedRows, null, 2));
    safeLog(`   ${droppedRows.length} template(s) with retired types were exported to ${exportPath}`);
  }

  const keepColumns = ['id', 'template_type', 'template_name', 'file_content', 'file_name', 'uploaded_by', 'uploaded_at', 'updated_at'];
  const oldColumns = new Set(db.prepare('PRAGMA table_info(engagement_letter_templates)').all().map((c) => c.name));
  const copyColumns = keepColumns.filter((c) => oldColumns.has(c));

  // SQLite 12-step ALTER: foreign keys off outside the transaction, check after.
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec(`
        DROP TABLE IF EXISTS engagement_letter_templates_new;
        CREATE TABLE engagement_letter_templates_new (
          id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
          template_type TEXT NOT NULL CHECK (template_type IN ('statutory_audit_company_without_ifc', 'statutory_audit_company_with_ifc', 'tax_audit_partnership_3ca', 'tax_audit_partnership_3cb')),
          template_name TEXT NOT NULL,
          file_content TEXT NOT NULL,
          file_name TEXT NOT NULL,
          uploaded_by TEXT NOT NULL,
          uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          FOREIGN KEY (uploaded_by) REFERENCES profiles(user_id) ON DELETE CASCADE
        );
      `);
      const cols = copyColumns.map((c) => `"${c}"`).join(', ');
      db.prepare(
        `INSERT INTO engagement_letter_templates_new (${cols}) SELECT ${cols} FROM engagement_letter_templates WHERE template_type IN (${placeholders})`
      ).run(...requiredTemplateTypes);
      db.exec(`
        DROP TRIGGER IF EXISTS update_engagement_letter_templates_timestamp;
        DROP TABLE engagement_letter_templates;
        ALTER TABLE engagement_letter_templates_new RENAME TO engagement_letter_templates;
        CREATE INDEX IF NOT EXISTS idx_engagement_letter_templates_type ON engagement_letter_templates(template_type);
        CREATE INDEX IF NOT EXISTS idx_engagement_letter_templates_uploaded_by ON engagement_letter_templates(uploaded_by);
        CREATE TRIGGER IF NOT EXISTS update_engagement_letter_templates_timestamp
        AFTER UPDATE ON engagement_letter_templates
        BEGIN
            UPDATE engagement_letter_templates SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
        END;
      `);
      const problems = db.prepare('PRAGMA foreign_key_check(engagement_letter_templates)').all();
      if (problems.length) throw new Error(`Letter template migration left ${problems.length} foreign key problem(s).`);
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
  safeLog(`   Engagement letter template type constraint migration complete (backup: ${backupPath}).`);
}

function runTaxAuditAy2025Backfill(db) {
  const oldVersion = 'ITA_1961_RULE_6G_3CA_3CB_3CD';
  const newVersion = 'ITA_TAX_AUDIT_AY_2025_26_RULE_6G_NOTIF_23_2025';
  const targetAssessmentYear = 'AY 2025-26';
  const targetFinancialYear = 'FY 2024-25';

  const hasTable = (tableName) => Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?").get(tableName)
  );

  if (
    !hasTable('tax_audit_statutory_versions') ||
    !hasTable('tax_audit_engagements') ||
    !hasTable('tax_audit_clause_responses')
  ) {
    safeLog('   Tax Audit AY 2025-26 backfill skipped: Tax Audit tables are not available.');
    return;
  }

  const insertVersion = db.prepare(`
    INSERT OR IGNORE INTO tax_audit_statutory_versions (
      version_key,
      display_name,
      act_name,
      rule_reference,
      form_set,
      effective_from,
      is_active
    ) VALUES (?, ?, ?, ?, ?, ?, 1)
  `);

  const eligibleEngagements = db.prepare(`
    SELECT id, engagement_id, assessment_year, financial_year
    FROM tax_audit_engagements
    WHERE statutory_version = ?
      AND (assessment_year IS NULL OR TRIM(assessment_year) = '' OR TRIM(assessment_year) = ?)
      AND (financial_year IS NULL OR TRIM(financial_year) = '' OR TRIM(financial_year) = ?)
  `);

  const findDuplicate = db.prepare(`
    SELECT id
    FROM tax_audit_engagements
    WHERE engagement_id = ?
      AND statutory_version = ?
      AND id != ?
    LIMIT 1
  `);

  const updateEngagement = db.prepare(`
    UPDATE tax_audit_engagements
    SET statutory_version = ?
    WHERE id = ?
      AND statutory_version = ?
  `);

  const updateClauseResponses = db.prepare(`
    UPDATE tax_audit_clause_responses
    SET statutory_version = ?
    WHERE tax_audit_id = ?
      AND statutory_version = ?
  `);

  try {
    insertVersion.run(
      newVersion,
      'Income-tax Act, 1961 - Rule 6G - Forms 3CA/3CB/3CD - AY 2025-26',
      'Income-tax Act, 1961',
      'Rule 6G, Income-tax Rules, 1962; Notification No. 23/2025',
      '3CA/3CB/3CD',
      '2025-04-01'
    );

    const rows = eligibleEngagements.all(oldVersion, targetAssessmentYear, targetFinancialYear);
    let migrated = 0;
    let clauseResponsesUpdated = 0;
    const conflicts = [];

    const migrateRows = db.transaction(() => {
      for (const row of rows) {
        const duplicate = findDuplicate.get(row.engagement_id, newVersion, row.id);
        if (duplicate) {
          conflicts.push({
            oldTaxAuditId: row.id,
            existingTaxAuditId: duplicate.id,
            engagementId: row.engagement_id,
          });
          continue;
        }

        const engagementResult = updateEngagement.run(newVersion, row.id, oldVersion);
        if (engagementResult.changes === 0) {
          continue;
        }

        migrated += engagementResult.changes;
        const clauseResult = updateClauseResponses.run(newVersion, row.id, oldVersion);
        clauseResponsesUpdated += clauseResult.changes;
      }
    });

    migrateRows();

    if (conflicts.length > 0) {
      safeLog(`   Tax Audit AY 2025-26 backfill conflicts: ${conflicts.length} engagement(s) left unchanged.`);
      conflicts.forEach((conflict) => {
        safeLog(
          `      engagement_id=${conflict.engagementId}, old_tax_audit_id=${conflict.oldTaxAuditId}, existing_ay_2025_26_tax_audit_id=${conflict.existingTaxAuditId}`
        );
      });
    }

    safeLog(
      `   Tax Audit AY 2025-26 backfill complete: ${migrated} engagement(s) migrated, ${clauseResponsesUpdated} clause response(s) updated.`
    );
  } catch (error) {
    safeLog('   Tax Audit AY 2025-26 backfill failed:', error.message);
    throw error;
  }
}

let currentAuthenticatedUserId = null;

const isDev = process.env.NODE_ENV !== 'production' && (process.env.NODE_ENV === 'development' || (app && !app.isPackaged));
// Keep development windows out of the installed app's cached taskbar group.
const appUserModelId = process.platform === 'win32' && isDev
  ? 'com.icai-vera.app.development'
  : 'com.icai-vera.app';

// ODBC connection handling
let odbcConnection = null;

function setAppMenu() {
  const template = [
    {
      label: '&File',
      submenu: [
        { role: 'close', label: 'Close Window' },
        { type: 'separator' },
        { role: 'quit', label: 'Exit', accelerator: 'Alt+F+X' },
      ],
    },
    { label: '&Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: '&View', submenu: [{ role: 'reload' }, { role: 'forceReload' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]), { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: '&Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }] },
    {
      label: '&Help',
      submenu: [
        {
          // T-126: every module tour in one place. The renderer opens its /help screen (no data is sent).
          label: 'Help Centre',
          click: (_item, focusedWindow) => {
            const win = focusedWindow || BrowserWindow.getAllWindows()[0];
            if (win && !win.isDestroyed()) win.webContents.send('help:open-help-centre');
          },
        },
        { type: 'separator' },
        {
          label: 'About ICAI VERA',
          click: () => {
            const { dialog } = require('electron');
            const aboutIconPath = process.platform === 'win32' 
              ? path.join(__dirname, '../build/icon.ico')
              : path.join(__dirname, '../build/icon.png');
            dialog.showMessageBox({
              type: 'info',
              title: 'About ICAI VERA',
              message: 'ICAI VERA',
              detail: `Version: ${app.getVersion()}\nProfessional Audit Tool`,
              buttons: ['OK'],
              icon: fs.existsSync(aboutIconPath) ? aboutIconPath : undefined,
            });
          }
        }
      ]
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function isTrustedRendererEvent(event) {
  return Boolean(
    event?.sender
    && !event.sender.isDestroyed()
  );
}

function getAuthenticatedUserId(event) {
  if (!isTrustedRendererEvent(event)) return null;
  if (currentAuthenticatedUserId && sqliteDb
    && !sqliteDb.prepare('SELECT 1 FROM profiles WHERE user_id = ? AND is_active = 1').get(currentAuthenticatedUserId)) {
    clearAuthenticatedUser();
  }
  return currentAuthenticatedUserId;
}

function bindAuthenticatedUser(event, userId) {
  if (!isTrustedRendererEvent(event)) {
    throw new Error('Authentication must originate from the main application frame.');
  }
  currentAuthenticatedUserId = userId;
  require('./permanent-file/session.cjs').markSignedIn(userId);
  // DB-27: audit triggers read the acting user from app_session.
  setSessionUser(sqliteDb, userId);
}

function clearAuthenticatedUser() {
  currentAuthenticatedUserId = null;
  setSessionUser(sqliteDb, null);
}

function getAuthorizedSession(db, event) {
  const userId = getAuthenticatedUserId(event);
  if (!userId) throw new Error('Authentication required.');
  return getAuthorizationContext(db, userId);
}

function resolveEvidenceFile(db, bucket, relativePath, context) {
  if (bucket !== 'evidence' || typeof relativePath !== 'string' || !relativePath) {
    throw new Error('Only registered evidence files can be accessed.');
  }
  const record = findCanonicalEvidenceFile(db, relativePath);
  if (!record || !rowIsAuthorized(db, context, 'evidence_files', record)) {
    throw new Error('Evidence file is outside the authenticated user’s engagement access.');
  }
  return record;
}

/** A request the query layer refuses; thrown inside transactions so they roll back. */
class QueryRejection extends Error {}

function registerIpcHandlers() {
  const { ipcMain } = require('electron');

  const { createPermanentFileHandler, createClientSaveHandler } = require('./permanent-file/ipc.cjs');
  // S-12: Tally ODBC channels require a signed-in user.
  const handleWithSession = (channel, handler) => ipcMain.handle(channel, async (event, ...args) => {
    if (!getAuthenticatedUserId(event)) return { success: false, error: 'Sign in first.' };
    return handler(event, ...args);
  });

  ipcMain.handle('permanent-file:request', createPermanentFileHandler({
    getDb: getSqliteDb,
    getContext: getAuthorizedSession,
    backupDir: path.join(app.getPath('userData'), 'backups'),
    storageDir: path.join(app.getPath('userData'), 'files', 'permanent-file'),
    appVersion: app.getVersion(),
    openDb: (file) => {
      const Database = require('better-sqlite3');
      return new Database(file, { readonly: true });
    },
    // Whole-installation backup (Admin only). Folders are chosen here, in the
    // main process; the page never sees or supplies a path.
    backupHooks: {
      dataRoot: path.join(app.getPath('userData'), 'files'),
      protectedDirs: [app.getPath('userData')],
      chooseDirectory: async (purpose) => {
        const titles = {
          'backup-destination': 'Choose the folder to save the backup in',
          'backup-source': 'Choose the backup folder (the one that holds manifest.json)',
          'restore-target': 'Choose an empty folder to restore into',
        };
        const result = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() ?? undefined, {
          title: titles[purpose] ?? 'Choose a folder',
          properties: ['openDirectory', 'createDirectory'],
        });
        return result.canceled || result.filePaths.length !== 1 ? null : result.filePaths[0];
      },
    },
  }));

  // A1: Add / Edit Client saves through one main-process function (manager or above, the client master validations).
  ipcMain.handle('clients:save', createClientSaveHandler({ getDb: getSqliteDb, getContext: getAuthorizedSession }));
  // T-139: Global Search, read-only; names of files and assignments the signed-in user may open.
  ipcMain.handle('search:global', require('./global-search.cjs').createGlobalSearchHandler({ getDb: getSqliteDb, getContext: getAuthorizedSession }));
  // T-141: Evidence Vault files linked in every module; the rules live in electron/evidence-links.cjs.
  require('./evidence-links.cjs').register(ipcMain, { getDb: getSqliteDb, getContext: getAuthorizedSession, resolveStoragePath: (bucket, relativePath) => resolveStoragePath(bucket, relativePath), openPath: (fullPath) => shell.openPath(fullPath),
    tempDir: path.join(app.getPath('userData'), 'open-copies'), app, getWindows: () => BrowserWindow.getAllWindows() });

  // --- SQLite AUTH & QUERY HANDLERS ---
  ipcMain.handle('sqlite-auth', async (event, payload) => {
    if (!isTrustedRendererEvent(event)) {
      return { data: null, error: { message: 'Authentication requests must originate from the main application frame.' } };
    }
    const db = getSqliteDb();
    if (!db) {
      return { data: null, error: { message: 'SQLite not available. Please ensure better-sqlite3 and bcrypt are installed.' } };
    }

    const { action, email, password, fullName } = payload || {};

    try {
      const MIN_PASSWORD_LENGTH = 6;
      const SUPPORT_EMAIL = 'support@icai-vera.local';
      const SUPPORT_MIN_PASSWORD_LENGTH = 10;
      const visibleUserCount = () => db.prepare('SELECT COUNT(*) AS count FROM profiles WHERE is_hidden = 0').get().count;
      const supportProfile = () => db.prepare('SELECT * FROM profiles WHERE is_hidden = 1 AND email = ?').get(SUPPORT_EMAIL);
      const sessionUser = (row) => ({ id: row.id, user_id: row.user_id, email: row.email, full_name: row.full_name });

      // S-05: public sign-up exists only to create the first (admin) account of an install.
      if (action === 'signup_allowed') {
        return { data: { allowed: visibleUserCount() === 0 }, error: null };
      }

      if (action === 'signup') {
        if (visibleUserCount() > 0) {
          return { data: null, error: { message: 'Sign-up is closed. Ask an Admin, Partner or Manager to create your account.' } };
        }
        if (!email || !password) {
          return { data: null, error: { message: 'Email and password are required.' } };
        }
        if (String(password).length < MIN_PASSWORD_LENGTH) {
          return { data: null, error: { message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` } };
        }

        const existing = db.prepare('SELECT id FROM profiles WHERE email = ?').get(email);
        if (existing) {
          return { data: null, error: { message: 'This email is already registered.' } };
        }

        const id = crypto.randomBytes(16).toString('hex');
        const user_id = id;
        const name = fullName || email.split('@')[0];
        const passwordHash = bcrypt.hashSync(password, 10);
        const role = 'admin';

        db.transaction(() => {
          db.prepare(`
            INSERT INTO profiles (id, user_id, full_name, email, password_hash, is_active)
            VALUES (?, ?, ?, ?, ?, 1)
          `).run(id, user_id, name, email, passwordHash);
          db.prepare(`
            INSERT INTO user_roles (id, user_id, role)
            VALUES (?, ?, ?)
          `).run(crypto.randomBytes(16).toString('hex'), user_id, role);
        })();

        bindAuthenticatedUser(event, user_id);

        return {
          data: {
            id,
            user_id,
            email,
            full_name: name,
            role,
          },
          error: null,
        };
      }

      // Admins, Partners and Managers create other users' accounts with exactly one role
      // (S-05). The session stays with the creator. A creator cannot grant a role above
      // their own: Managers create manager/senior/staff, Partners also partner, Admins all.
      if (action === 'admin_create_user') {
        const context = getAuthorizedSession(db, event);
        if (!can(context, 'team_accounts')) {
          return { data: null, error: { message: 'You do not have permission to create user accounts.' } };
        }
        const newRole = payload.role;
        if (!['admin', 'partner', 'manager', 'senior', 'staff'].includes(newRole)) {
          return { data: null, error: { message: 'A valid role is required.' } };
        }
        const grantable = context.isAdmin
          ? ['admin', 'partner', 'manager', 'senior', 'staff']
          : context.isPartner ? ['partner', 'manager', 'senior', 'staff']
            : context.isManagerOrAbove ? ['manager', 'senior', 'staff']
              : context.roles.has('senior') ? ['senior', 'staff'] : ['staff'];
        if (!grantable.includes(newRole)) {
          return { data: null, error: { message: `You cannot create a user with the ${newRole} role.` } };
        }
        if (!email || !password) {
          return { data: null, error: { message: 'Email and password are required.' } };
        }
        if (String(password).length < MIN_PASSWORD_LENGTH) {
          return { data: null, error: { message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` } };
        }
        const existing = db.prepare('SELECT id FROM profiles WHERE email = ?').get(email);
        if (existing) {
          return { data: null, error: { message: 'This email is already registered.' } };
        }

        const designation = typeof payload.designation === 'string' && payload.designation.trim() ? payload.designation.trim() : null;
        if (designation && !db.prepare('SELECT 1 FROM designation_master WHERE name = ? AND is_active = 1').get(designation)) {
          return { data: null, error: { message: 'Choose a designation from the list.' } };
        }

        const id = crypto.randomBytes(16).toString('hex');
        const name = fullName || email.split('@')[0];
        const phone = typeof payload.phone === 'string' && payload.phone.trim() ? payload.phone.trim() : null;
        const passwordHash = bcrypt.hashSync(password, 10);
        db.transaction(() => {
          db.prepare(`
            INSERT INTO profiles (id, user_id, full_name, email, phone, designation, password_hash, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1)
          `).run(id, id, name, email, phone, designation, passwordHash);
          db.prepare(`
            INSERT INTO user_roles (id, user_id, role)
            VALUES (?, ?, ?)
          `).run(crypto.randomBytes(16).toString('hex'), id, newRole);
          recordAdminActivity(db, context.userId, {
            action: 'user_created',
            targetId: id,
            details: `Created user ${name} (${email}) with the ${newRole} role`,
            metadata: { target_email: email, new_role: newRole },
          });
        })();

        return {
          data: { id, user_id: id, email, full_name: name, role: newRole },
          error: null,
        };
      }

      // What the signed-in user has been allowed or refused, for the screens.
      if (action === 'my_permissions') {
        const context = getAuthorizedSession(db, event);
        return { data: context.isAdmin ? {} : context.overrides, error: null };
      }

      // Settings > Team and access: an Admin reads and sets one person's permissions.
      if (action === 'admin_get_permissions' || action === 'admin_set_permission') {
        const context = getAuthorizedSession(db, event);
        if (!context.isAdmin) return { data: null, error: { message: 'Only an Admin can change permissions.' } };
        if (action === 'admin_get_permissions') return { data: loadOverrides(db, payload.userId), error: null };
        const checked = setPermission(db, context, payload);
        if (checked.error) return { data: null, error: { message: checked.error } };
        const { permission, value } = payload;
        db.transaction(() => {
          writePermission(db, context, payload);
          const choice = value === null ? 'role default' : value ? 'allowed' : 'not allowed';
          recordAdminActivity(db, context.userId, {
            action: 'permission_changed',
            targetId: checked.target.user_id,
            details: `Set permission "${permission}" for ${checked.target.full_name || checked.target.email} to ${choice}`,
            metadata: { target_email: checked.target.email, permission, value },
          });
        })();
        return { data: loadOverrides(db, payload.userId), error: null };
      }

      // An Admin gives another account exactly one role.
      if (action === 'admin_set_role') {
        const context = getAuthorizedSession(db, event);
        if (!context.isAdmin) {
          return { data: null, error: { message: 'Only an Admin can change roles.' } };
        }
        const targetId = payload.userId;
        // 'viewer' is offered by the admin screens; it still gives no access to data.
        if (!['admin', 'partner', 'manager', 'senior', 'staff', 'viewer'].includes(payload.role)) {
          return { data: null, error: { message: 'A valid role is required.' } };
        }
        if (targetId === context.userId) {
          return { data: null, error: { message: 'You cannot change your own role.' } };
        }
        if (!db.prepare('SELECT 1 FROM profiles WHERE user_id = ? AND is_hidden = 0').get(targetId)) {
          return { data: null, error: { message: 'User account not found.' } };
        }
        db.transaction(() => {
          const oldRole = db.prepare('SELECT role FROM user_roles WHERE user_id = ?').get(targetId)?.role;
          db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(targetId);
          db.prepare('INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)')
            .run(crypto.randomBytes(16).toString('hex'), targetId, payload.role);
          if (oldRole !== payload.role) {
            const target = db.prepare('SELECT full_name, email FROM profiles WHERE user_id = ?').get(targetId);
            recordAdminActivity(db, context.userId, {
              action: 'role_changed',
              targetId,
              details: `Changed role for ${target.full_name || target.email} from ${oldRole || 'none'} to ${payload.role}`,
              metadata: { old_role: oldRole || null, new_role: payload.role, target_email: target.email },
            });
          }
        })();
        return { data: { user_id: targetId, role: payload.role }, error: null };
      }

      if (action === 'login') {
        if (!email || !password) {
          return { data: null, error: { message: 'Email and password are required.' } };
        }

        // The hidden support account signs in only through 'support_login'.
        const typed = String(email).trim();
        const alike = db.prepare('SELECT * FROM profiles WHERE lower(email) = lower(?) AND is_hidden = 0').all(typed);
        const row = alike.find((candidate) => candidate.email === typed) || (alike.length === 1 ? alike[0] : null);
        if (!row || !row.password_hash) {
          return { data: null, error: { message: 'Invalid login credentials' } };
        }

        const ok = bcrypt.compareSync(password, row.password_hash);
        if (!ok) {
          return { data: null, error: { message: 'Invalid login credentials' } };
        }
        if (!row.is_active) {
          return { data: null, error: { message: 'Your account has been deactivated. Ask an Admin to reactivate it.' } };
        }

        const hasRole = db.prepare(
          "SELECT 1 FROM user_roles WHERE user_id = ? AND role IN ('admin', 'partner', 'manager', 'senior', 'staff')"
        ).get(row.user_id);
        if (!hasRole) {
          return { data: null, error: { message: 'Your account is waiting for an Admin to assign a role.' } };
        }

        bindAuthenticatedUser(event, row.user_id);

        return { data: sessionUser(row), error: null };
      }

      // S-08: the signed-in user changes their own password (not forced).
      if (action === 'change_password') {
        const userId = getAuthenticatedUserId(event);
        if (!userId) return { data: null, error: { message: 'Authentication required.' } };
        const { currentPassword, newPassword } = payload || {};
        if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
          return { data: null, error: { message: `The new password must be at least ${MIN_PASSWORD_LENGTH} characters.` } };
        }
        const row = db.prepare('SELECT password_hash FROM profiles WHERE user_id = ? AND is_active = 1').get(userId);
        if (!row?.password_hash || typeof currentPassword !== 'string' || !bcrypt.compareSync(currentPassword, row.password_hash)) {
          return { data: null, error: { message: 'The current password is not correct.' } };
        }
        if (newPassword === currentPassword) {
          return { data: null, error: { message: 'The new password must differ from the current one.' } };
        }
        db.prepare('UPDATE profiles SET password_hash = ? WHERE user_id = ?').run(bcrypt.hashSync(newPassword, 10), userId);
        return { data: { ok: true }, error: null };
      }

      // Settings > Team and access: Admin-only, atomic account actions (electron/admin-accounts.cjs).
      if (action === 'admin_set_user_active' || action === 'admin_delete_user') {
        const context = getAuthorizedSession(db, event);
        if (action === 'admin_delete_user') deleteUser(db, context, payload.userId);
        else setUserActive(db, context, payload.userId, payload.active);
        return { data: { ok: true }, error: null };
      }

      // S-17: hidden super-admin ("support") login for troubleshooting. Its password is
      // set once per install (at installation) and stored only as a bcrypt hash.
      if (action === 'support_status') {
        return { data: { configured: Boolean(supportProfile()?.password_hash) }, error: null };
      }

      if (action === 'support_setup') {
        if (supportProfile()?.password_hash) {
          return { data: null, error: { message: 'The support login is already configured on this computer.' } };
        }
        if (typeof password !== 'string' || password.length < SUPPORT_MIN_PASSWORD_LENGTH) {
          return { data: null, error: { message: `The support password must be at least ${SUPPORT_MIN_PASSWORD_LENGTH} characters.` } };
        }
        const id = crypto.randomBytes(16).toString('hex');
        const passwordHash = bcrypt.hashSync(password, 12);
        db.transaction(() => {
          db.prepare(`
            INSERT INTO profiles (id, user_id, full_name, email, password_hash, is_active, is_hidden)
            VALUES (?, ?, 'Support', ?, ?, 1, 1)
          `).run(id, id, SUPPORT_EMAIL, passwordHash);
          db.prepare('INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)')
            .run(crypto.randomBytes(16).toString('hex'), id, 'admin');
        })();
        bindAuthenticatedUser(event, id);
        safeLog('Support login configured for this installation.');
        return { data: sessionUser(supportProfile()), error: null };
      }

      if (action === 'support_login') {
        const row = supportProfile();
        if (!row?.password_hash || typeof password !== 'string' || !bcrypt.compareSync(password, row.password_hash)) {
          return { data: null, error: { message: 'Invalid support credentials' } };
        }
        bindAuthenticatedUser(event, row.user_id);
        safeLog('Support login used.');
        return { data: sessionUser(row), error: null };
      }

      if (action === 'logout') {
        clearAuthenticatedUser();
        return { data: null, error: null };
      }

      return { data: null, error: { message: 'Unknown auth action' } };
    } catch (error) {
      if (error instanceof AccountRejection) return { data: null, error: { message: error.message } };
      console.error('SQLite auth error:', error);
      return { data: null, error: { message: error.message || 'SQLite auth failed' } };
    }
  });

  ipcMain.handle('sqlite-get-current-user', async (event) => {
    const userId = getAuthenticatedUserId(event);
    const db = getSqliteDb();
    if (!db || !userId) {
      return null;
    }
    try {
      const row = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(userId);
      if (!row) return null;
      return {
        id: row.id,
        user_id: row.user_id,
        email: row.email,
        full_name: row.full_name,
      };
    } catch (error) {
      console.error('SQLite getCurrentUser error:', error);
      return null;
    }
  });

  ipcMain.handle('sqlite-query', async (event, payload) => {
    const userId = getAuthenticatedUserId(event);
    if (!userId) {
      return { data: null, error: { message: 'Authentication required.' } };
    }

    const db = getSqliteDb();
    if (!db) {
      safeLog('❌ sqlite-query called but database is not available');
      return { data: null, error: { message: 'SQLite not available. Please ensure better-sqlite3 and bcrypt are installed and rebuilt for Electron. Run: npx electron-rebuild -f -w better-sqlite3,bcrypt' } };
    }

    // Extract table name outside try-catch so it's available in error handler
    const { table, action, columns, filters, data, orderBy, limit, onConflict } = payload || {};

    try {
      if (!table || !action) {
        return { data: null, error: { message: 'Table and action are required.' } };
      }
      if (!isTrustedRendererEvent(event)) {
        return { data: null, error: { message: 'Database requests must originate from the main application frame.' } };
      }

      const context = getAuthorizationContext(db, userId);

      const safeIdentifier = (identifier) => {
        if (typeof identifier !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
          throw new Error(`Invalid SQL identifier: ${identifier}`);
        }
        // Wrap in double quotes to handle SQL reserved keywords like "order"
        return `"${identifier}"`;
      };

      const toSqliteValue = (value) => {
        if (typeof value === 'boolean') {
          return value ? 1 : 0;
        }
        if (value === undefined) {
          return null;
        }
        if (Array.isArray(value) || (value && typeof value === 'object' && !Buffer.isBuffer(value))) {
          return JSON.stringify(value);
        }
        return value;
      };

      const safeTable = safeIdentifier(table);
      const colList = columns && typeof columns === 'string' ? columns : '*';
      if (colList !== '*' && !/^[A-Za-z_][A-Za-z0-9_]*(\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*$/.test(colList)) {
        return { data: null, error: { message: 'Invalid selected columns.' } };
      }
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) {
        return { data: null, error: { message: `Unknown table: ${table}` } };
      }
      if (!canAccessTable(context, table, action)) {
        return { data: null, error: { message: `Access denied for ${action} on ${table}.` } };
      }
      const readNames = [
        ...(colList === '*' ? [] : colList.split(',').map((column) => column.trim())),
        ...(Array.isArray(filters) ? filters.map((filter) => filter?.column).filter(Boolean) : []),
        ...(orderBy?.column ? [orderBy.column] : []),
      ];
      const writtenNames = [data].flat().flatMap((row) => (row && typeof row === 'object' ? Object.keys(row) : []));
      if ([...readNames, ...writtenNames].some((name) => String(name).toLowerCase() === 'password_hash')) {
        return { data: null, error: { message: 'Password hashes are not available through the query interface.' } };
      }
      const readNameError = columnNameError(db, table, readNames);
      if (readNameError) return { data: null, error: { message: readNameError } };

      const whereClauses = [];
      const params = [];

      if (Array.isArray(filters)) {
        for (const f of filters) {
          if (f && f.column) {
            const column = safeIdentifier(f.column);
            const operator = f.operator || 'eq';
            if (operator === 'in') {
              const values = Array.isArray(f.value) ? f.value : [];
              if (values.length === 0) {
                whereClauses.push('1 = 0');
              } else {
                whereClauses.push(`${column} IN (${values.map(() => '?').join(', ')})`);
                params.push(...values.map(toSqliteValue));
              }
            } else if (operator === 'neq') {
              whereClauses.push(`${column} != ?`);
              params.push(toSqliteValue(f.value));
            } else if (operator === 'gte') {
              whereClauses.push(`${column} >= ?`);
              params.push(toSqliteValue(f.value));
            } else if (operator === 'lte') {
              whereClauses.push(`${column} <= ?`);
              params.push(toSqliteValue(f.value));
            } else if (operator === 'gt') {
              whereClauses.push(`${column} > ?`);
              params.push(toSqliteValue(f.value));
            } else if (operator === 'lt') {
              whereClauses.push(`${column} < ?`);
              params.push(toSqliteValue(f.value));
            } else if (operator === 'is') {
              if (f.value === null) {
                whereClauses.push(`${column} IS NULL`);
              } else {
                whereClauses.push(`${column} IS ?`);
                params.push(toSqliteValue(f.value));
              }
            } else {
              whereClauses.push(`${column} = ?`);
              params.push(toSqliteValue(f.value));
            }
          }
        }
      }

      const whereSql = whereClauses.length ? ` WHERE ${whereClauses.join(' AND ')}` : '';
      if ((action === 'update' || action === 'delete')
        && (!Array.isArray(filters) || filters.length === 0 || !whereClauses.length)) {
        return { data: null, error: { message: 'Filtered update and delete requests are required.' } };
      }
      // T-141: the Evidence Vault link rules this channel must keep (electron/evidence-links.cjs).
      const linkRefusal = require('./evidence-links.cjs').queryChannelRefusal(db, context, { table, action, data, whereSql, params, onConflict });
      if (linkRefusal) return { data: null, error: { message: linkRefusal } };

      const engagementScope = buildEngagementScope(db, context, table);
      // S-17: the hidden support profile is invisible to everyone but itself.
      const scopeParts = [];
      const scopeParams = [];
      if (engagementScope) {
        scopeParts.push(engagementScope.sql);
        scopeParams.push(...engagementScope.params);
      }
      if (!context.isSupport && table === 'profiles') scopeParts.push('"profiles"."is_hidden" = 0');
      if (!context.isSupport && table === 'user_roles') {
        scopeParts.push('"user_roles"."user_id" NOT IN (SELECT user_id FROM profiles WHERE is_hidden = 1)');
      }
      const authorizedWhereSql = scopeParts.length
        ? `${whereSql}${whereSql ? ' AND ' : ' WHERE '}${scopeParts.join(' AND ')}`
        : whereSql;
      const authorizedParams = [...params, ...scopeParams];

      // Build ORDER BY clause
      let orderSql = '';
      if (orderBy && orderBy.column) {
        const orderColumn = safeIdentifier(orderBy.column);
        const direction = orderBy.ascending ? 'ASC' : 'DESC';
        orderSql = ` ORDER BY ${orderColumn} ${direction}`;
      }

      // Build LIMIT clause
      let limitSql = '';
      if (limit && typeof limit === 'number' && limit > 0) {
        limitSql = ` LIMIT ${limit}`;
      }

      if (action === 'select') {
        const sql = `SELECT ${colList} FROM ${safeTable}${authorizedWhereSql}${orderSql}${limitSql}`;
        const stmt = db.prepare(sql);
        const rows = stmt.all(...authorizedParams);
        if (table === 'profiles' && colList === '*') {
          rows.forEach((row) => delete row.password_hash);
        }
        return { data: rows, error: null };
      }

      if (action === 'insert' || action === 'upsert' || action === 'update') {
        const names = [data].flat().flatMap((row) => (row && typeof row === 'object' ? Object.keys(row) : []));
        if (action === 'upsert' && typeof onConflict === 'string') {
          names.push(...onConflict.split(',').map((column) => column.trim()));
        }
        const nameError = columnNameError(db, table, names);
        if (nameError) return { data: null, error: { message: nameError } };
      }

      // Shared preparation for every write (DB-21 rounding, DB-22 ISO timestamps,
      // DB-27 acting user from the session, never from the renderer).
      const tableInfo = db.prepare(`PRAGMA table_info(${safeTable})`).all();
      const tableColumns = new Set(tableInfo.map((c) => c.name));
      const createdByRequired = tableInfo.some((c) => c.name === 'created_by' && c.notnull);
      const prepareRowForWrite = (row, mode) => {
        const out = roundMoneyFields(table, { ...row });
        const nowIso = new Date().toISOString();
        if (mode === 'insert') {
          if (tableColumns.has('created_at') && out.created_at == null) out.created_at = nowIso;
          if (tableColumns.has('updated_at') && out.updated_at == null) out.updated_at = nowIso;
          if (table === 'audit_trail') out.performed_by = userId;
          if (table === 'activity_logs') {
            out.user_id = userId;
            const actor = db.prepare('SELECT full_name, email FROM profiles WHERE user_id = ?').get(userId);
            out.user_name = actor?.full_name || actor?.email || 'Unknown';
          }
        }
        if (table === 'engagement_records') {
          if (mode === 'insert') out.created_by = userId;
          out.updated_by = userId;
          // "Marked by ... on ..." is read from these two, so neither comes from the screen.
          out.updated_at = new Date().toISOString();
        }
        if (table === 'engagements' && 'deleted_at' in out) {
          out.deleted_by = out.deleted_at ? userId : null;
        }
        if (table === 'engagements' && 'closed_at' in out) {
          out.closed_by = out.closed_at ? userId : null;
        }
        // The ICAI unique serial number is the firm registration number: both columns always hold the same value.
        if (table === 'firm_settings' && 'firm_registration_no' in out) {
          out.firm_registration_no = out.firm_registration_no || null;
          out.icai_unique_sl_no = out.firm_registration_no;
        }
        return out;
      };
      // Closed assignments and finalised audit reports are read only (electron/engagement-locks.cjs).
      const unlocked = (row, change) => {
        const ruled = lockedWrite(db, context, table, row, change);
        if (ruled.error) throw new QueryRejection(ruled.error);
        return ruled.data;
      };
      // A role change is an admin action: recorded here, in the same transaction as the change.
      const recordRoleChange = (targetId, oldRole, newRole) => {
        if (oldRole === newRole) return;
        const target = db.prepare('SELECT full_name, email FROM profiles WHERE user_id = ?').get(targetId);
        recordAdminActivity(db, userId, {
          action: 'role_changed',
          targetId,
          details: `Changed role for ${target?.full_name || target?.email || targetId} from ${oldRole || 'none'} to ${newRole || 'none'}`,
          metadata: { old_role: oldRole || null, new_role: newRole, target_email: target?.email },
        });
      };
      // A notification may be addressed to any active colleague; reading it stays private.
      const insertIsAuthorized = (row) => {
        // Account entries in the activity log are written by the main process only.
        if (table === 'activity_logs' && row.entity === ADMIN_LOG_ENTITY) return false;
        if (table === 'user_roles' && !VALID_ROLES.has(row.role)) return false;
        if (table === 'notifications') {
          return Boolean(db.prepare('SELECT 1 FROM profiles WHERE user_id = ? AND is_active = 1').get(row.user_id));
        }
        return rowIsAuthorized(db, context, table, row);
      };

      if (action === 'insert') {
        if (!data || (Array.isArray(data) && data.length === 0)) {
          return { data: null, error: { message: 'No data to insert.' } };
        }
        const rows = Array.isArray(data) ? data : [data];
        // DB-10: all rows (and the engagement owner assignment) commit together or not at all.
        const inserted = db.transaction(() => {
          const out = [];
          for (const row of rows) {
            if (!row || typeof row !== 'object' || Array.isArray(row)) {
              throw new QueryRejection('Each inserted row must be an object.');
            }
            if (table === 'engagements') {
              if (row.created_by && row.created_by !== userId) {
                throw new QueryRejection('An engagement must be created by the authenticated user.');
              }
              const createError = engagementCreateError(db, context, row);
              if (createError) throw new QueryRejection(createError);
            } else if (!insertIsAuthorized(row)) {
              throw new QueryRejection('Cannot insert a row outside the authenticated user’s access.');
            }

            let cleanRow = prepareRowForWrite(row, 'insert');
            if ('created_by' in cleanRow) cleanRow.created_by = userId;
            if (table === 'evidence_files') {
              const ruled = evidenceWrite(context, cleanRow, null);
              if (ruled.error) throw new QueryRejection(ruled.error);
              cleanRow = ruled.data;
              if (cleanRow.uploaded_by !== userId) {
                throw new QueryRejection('Evidence must be uploaded by the authenticated user.');
              }
              const pathError = evidencePathError(db, cleanRow, cleanRow.id ?? null);
              if (pathError) throw new QueryRejection(pathError);
            }
            if (table !== 'engagements') cleanRow = unlocked(null, cleanRow);
            const keys = Object.keys(cleanRow);
            const placeholders = keys.map(() => '?').join(', ');
            const safeKeys = keys.map(safeIdentifier);
            const sql = `INSERT INTO ${safeTable} (${safeKeys.join(', ')}) VALUES (${placeholders})`;
            const result = db.prepare(sql).run(...keys.map((k) => toSqliteValue(cleanRow[k])));

            if (table === 'user_roles') recordRoleChange(cleanRow.user_id, null, cleanRow.role);

            // Fetch the inserted row to get the auto-generated ID
            const insertedRow = db.prepare(`SELECT * FROM ${safeTable} WHERE rowid = ?`).get(result.lastInsertRowid);
            out.push(insertedRow || cleanRow);

            if (table === 'engagements') {
              db.prepare(`
                INSERT OR IGNORE INTO engagement_assignments (engagement_id, user_id, role, assigned_by)
                VALUES (?, ?, 'owner', ?)
              `).run(cleanRow.id || insertedRow?.id, userId, userId);
            }
          }
          return out;
        })();
        return { data: inserted, error: null };
      }

      if (action === 'upsert') {
        if (!data || (Array.isArray(data) && data.length === 0)) {
          return { data: null, error: { message: 'No data to upsert.' } };
        }
        const rows = Array.isArray(data) ? data : [data];
        const conflictColumnNames = typeof onConflict === 'string' && onConflict.trim()
          ? onConflict.split(',').map((column) => column.trim()).filter(Boolean)
          : [];
        const conflictColumns = conflictColumnNames.map(safeIdentifier);
        if (conflictColumns.length === 0) {
          return { data: null, error: { message: 'Upsert requires explicit conflict columns.' } };
        }

        const upserted = db.transaction(() => {
          const out = [];
          for (const row of rows) {
            if (!row || typeof row !== 'object' || Array.isArray(row)) {
              throw new QueryRejection('Each upserted row must be an object.');
            }
            const lookupWhere = conflictColumnNames.map((column) => `${safeIdentifier(column)} = ?`).join(' AND ');
            const lookupParams = conflictColumnNames.map((column) => toSqliteValue(row[column]));
            const existingRow = db.prepare(`SELECT * FROM ${safeTable} WHERE ${lookupWhere}`).get(...lookupParams) || null;

            let cleanRow = prepareRowForWrite(row, existingRow ? 'update' : 'insert');
            if (table === 'evidence_files') {
              if (existingRow) throw new QueryRejection('Evidence records are changed by update, not upsert.');
              const ruled = evidenceWrite(context, cleanRow, null);
              if (ruled.error) throw new QueryRejection(ruled.error);
              cleanRow = ruled.data;
            }
            if ('created_by' in cleanRow) cleanRow.created_by = userId;
            if (existingRow) {
              delete cleanRow.created_by;
              delete cleanRow.created_at;
              if (table === 'engagements') {
                const moveError = engagementClientChangeError(db, context, cleanRow, [existingRow]);
                if (moveError) throw new QueryRejection(moveError);
              }
              const prospectiveRow = { ...existingRow, ...cleanRow };
              if (!canAccessTable(context, table, 'update')
                || !rowIsAuthorized(db, context, table, existingRow)
                || isProtectedUpdate(table, context, cleanRow, existingRow)
                || !rowIsAuthorized(db, context, table, prospectiveRow)) {
                throw new QueryRejection('Upsert conflicts with a protected or inaccessible row.');
              }
            } else {
              if (!canAccessTable(context, table, 'insert')
                || (table !== 'engagements' && !insertIsAuthorized(cleanRow))) {
                throw new QueryRejection('Cannot upsert a row outside the authenticated user’s access.');
              }
              if (table === 'engagements') {
                const createError = engagementCreateError(db, context, cleanRow);
                if (createError) throw new QueryRejection(createError);
              }
              if (table === 'evidence_files') {
                const pathError = cleanRow.uploaded_by !== userId
                  ? 'Evidence must be uploaded by the authenticated user.'
                  : evidencePathError(db, cleanRow, cleanRow.id ?? null);
                if (pathError) throw new QueryRejection(pathError);
              }
            }

            if (existingRow || table !== 'engagements') cleanRow = unlocked(existingRow, cleanRow);
            // T-141 C-1: SQLite checks NOT NULL on the proposed row before ON CONFLICT, so a required created_by is kept as stored.
            if (existingRow && existingRow.created_by != null && createdByRequired) cleanRow.created_by = existingRow.created_by;
            const keys = Object.keys(cleanRow);
            const safeKeys = keys.map(safeIdentifier);
            const placeholders = keys.map(() => '?').join(', ');
            const updateKeys = safeKeys.filter((key) => !conflictColumns.includes(key));
            const conflictSql = updateKeys.length > 0
              ? ` ON CONFLICT(${conflictColumns.join(', ')}) DO UPDATE SET ${updateKeys.map((key) => `${key} = excluded.${key}`).join(', ')}`
              : ` ON CONFLICT(${conflictColumns.join(', ')}) DO NOTHING`;
            const sql = `INSERT INTO ${safeTable} (${safeKeys.join(', ')}) VALUES (${placeholders})${conflictSql}`;
            db.prepare(sql).run(...keys.map((k) => toSqliteValue(cleanRow[k])));
            if (table === 'user_roles') recordRoleChange(cleanRow.user_id, existingRow?.role, cleanRow.role);

            const upsertedRow = db.prepare(`SELECT * FROM ${safeTable} WHERE ${lookupWhere}`).get(...lookupParams);
            out.push(upsertedRow || cleanRow);
          }
          return out;
        })();

        return { data: upserted, error: null };
      }

      if (action === 'update') {
        if (!data) {
          return { data: null, error: { message: 'No data to update.' } };
        }
        let updateData = prepareRowForWrite(data, 'update');
        const updatedRows = db.transaction(() => {
          const targetRows = db.prepare(`SELECT * FROM ${safeTable}${whereSql}`).all(...params);
          if (table === 'engagements') {
            const moveError = engagementClientChangeError(db, context, updateData, targetRows);
            if (moveError) throw new QueryRejection(moveError);
          }
          if (targetRows.some((row) => !rowIsAuthorized(db, context, table, row)
            || isProtectedUpdate(table, context, updateData, row)
            || !rowIsAuthorized(db, context, table, { ...row, ...updateData }))) {
            throw new QueryRejection('Update includes a protected or inaccessible row or field.');
          }
          if (table === 'evidence_files') {
            if (targetRows.length > 1) throw new QueryRejection('Change one evidence record at a time.');
            if (targetRows.length === 1) {
              const ruled = evidenceWrite(context, updateData, targetRows[0]);
              if (ruled.error) throw new QueryRejection(ruled.error);
              updateData = ruled.data;
            }
          }
          for (const row of targetRows) updateData = unlocked(row, updateData);
          // Read before the write: only the rows the scoped update reaches are recorded as changed.
          const changedRoles = table === 'user_roles' && 'role' in updateData
            ? db.prepare(`SELECT * FROM ${safeTable}${authorizedWhereSql}`).all(...authorizedParams)
            : [];
          const keys = Object.keys(updateData);
          if (keys.length === 0) {
            throw new QueryRejection('No fields to update.');
          }
          const setSql = keys.map((k) => `${safeIdentifier(k)} = ?`).join(', ');
          db.prepare(`UPDATE ${safeTable} SET ${setSql}${authorizedWhereSql}`)
            .run(...keys.map((k) => toSqliteValue(updateData[k])), ...authorizedParams);
          // T-143 fix round 1 (M-2): a renamed Vault file is renamed where Audit Execution keeps a copy of its name.
          if (table === 'evidence_files' && targetRows.length === 1) {
            require('./evidence-links.cjs').renameCopiedNames(db, targetRows[0], updateData);
            // T-143 closing wave (item 17): every change of its details is logged here, by whatever path it came.
            require('./evidence-links.cjs').logDetailsChange(db, context, targetRows[0], updateData);
          }
          changedRoles.forEach((row) => recordRoleChange(row.user_id, row.role, updateData.role));
          return db.prepare(`SELECT * FROM ${safeTable}${authorizedWhereSql}`).all(...authorizedParams);
        })();
        if (table === 'profiles') {
          updatedRows.forEach((row) => delete row.password_hash);
        }
        return { data: updatedRows, error: null };
      }

      if (action === 'delete') {
        const targetRows = db.prepare(`SELECT * FROM ${safeTable}${whereSql}`).all(...params);
        if (targetRows.some((row) => !rowIsAuthorized(db, context, table, row))) {
          return { data: null, error: { message: 'Cannot delete an inaccessible row.' } };
        }
        if (table === 'evidence_files' && targetRows.some(isSealedEvidence)) {
          return { data: null, error: { message: SEALED_EVIDENCE_MESSAGE } };
        }
        for (const row of targetRows) unlocked(row, null);
        const removedRoles = table === 'user_roles'
          ? db.prepare(`SELECT * FROM ${safeTable}${authorizedWhereSql}`).all(...authorizedParams)
          : [];
        // The caller is an active Admin and keeps their own role, so an Admin always remains.
        if (removedRoles.some((row) => row.user_id === userId)) {
          return { data: null, error: { message: 'You cannot remove your own role.' } };
        }
        db.transaction(() => {
          db.prepare(`DELETE FROM ${safeTable}${authorizedWhereSql}`).run(...authorizedParams);
          removedRoles.forEach((row) => recordRoleChange(row.user_id, row.role, null));
        })();
        return { data: null, error: null };
      }

      return { data: null, error: { message: 'Unknown query action' } };
    } catch (error) {
      if (error instanceof QueryRejection) {
        return { data: null, error: { message: error.message } };
      }
      console.error('SQLite query error:', error);

      // Better error reporting for missing tables
      if (error.message && error.message.includes('no such table')) {
        const tableName = table || 'unknown';
        safeLog(`❌ Table not found: ${tableName}`);
        safeLog('   This should have been created on startup. Check schema initialization logs.');
        return { data: null, error: { message: `Table ${tableName} does not exist. The database schema may not have initialized correctly. Please restart the application.` } };
      }

      return { data: null, error: { message: error.message || 'SQLite query failed' } };
    }
  });

  const resolveStoragePath = (bucket, relativePath) => {
    if (!bucket || !relativePath) {
      throw new Error('Bucket and path are required.');
    }
    const safeBucket = String(bucket).replace(/[^A-Za-z0-9_-]/g, '');
    if (!safeBucket) {
      throw new Error('Invalid storage bucket.');
    }
    const storageRoot = path.join(app.getPath('userData'), 'files', safeBucket);
    const resolved = path.resolve(storageRoot, String(relativePath));
    const rootResolved = path.resolve(storageRoot);
    if (!resolved.startsWith(rootResolved + path.sep) && resolved !== rootResolved) {
      throw new Error('Invalid file path.');
    }
    return { storageRoot, resolved };
  };

  // DB-12: permanent deletion of an archived engagement (Admin only). Removes the
  // engagement, every row that cascades from it, its permanent-file links (the client's
  // permanent-file documents themselves stay) and its evidence folder on disk.
  ipcMain.handle('engagement:permanent-delete', async (event, engagementId) => {
    try {
      const db = getSqliteDb();
      if (!db) throw new Error('SQLite not available.');
      const context = getAuthorizedSession(db, event);
      if (!context.isAdmin) throw new Error('Only an Admin can permanently delete an engagement.');
      if (typeof engagementId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(engagementId)) {
        throw new Error('A valid engagement ID is required.');
      }
      const engagement = db.prepare('SELECT id, deleted_at FROM engagements WHERE id = ?').get(engagementId);
      if (!engagement) throw new Error('Engagement not found.');
      if (!engagement.deleted_at) throw new Error('Archive the engagement before deleting it permanently.');

      db.transaction(() => {
        const hasPfLinks = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'permanent_file_engagements'").get();
        if (hasPfLinks) db.prepare('DELETE FROM permanent_file_engagements WHERE engagement_id = ?').run(engagementId);
        // T-141: links first, so the cascade never meets a file still in use (evidence_file_links RESTRICT).
        db.prepare('DELETE FROM evidence_file_links WHERE engagement_id = ?').run(engagementId);
        db.prepare('DELETE FROM engagements WHERE id = ?').run(engagementId);
      })();

      const { storageRoot, resolved } = resolveStoragePath('evidence', engagementId);
      if (resolved !== path.resolve(storageRoot) && fs.existsSync(resolved)) {
        fs.rmSync(resolved, { recursive: true, force: true });
      }
      safeLog(`Engagement ${engagementId} permanently deleted by ${context.userId}.`);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message || 'Permanent delete failed.' };
    }
  });

  ipcMain.handle('file-save', async (event, payload) => {
    try {
      const userId = getAuthenticatedUserId(event);
      if (!userId || !isTrustedRendererEvent(event)) {
        throw new Error('Authentication required.');
      }
      const context = getAuthorizationContext(getSqliteDb(), userId);
      const { bucket, path: relativePath, buffer } = payload || {};
      const evidence = resolveEvidenceFile(getSqliteDb(), bucket, relativePath, context);
      if (!context.hasGlobalEngagementAccess && evidence.uploaded_by !== userId) {
        throw new Error('Only the evidence uploader can replace this file.');
      }
      const { storageRoot, resolved } = resolveStoragePath(bucket, relativePath);
      if (isSealedEvidence(evidence)) throw new Error(SEALED_EVIDENCE_MESSAGE);
      if (isClosedEngagement(getSqliteDb(), evidence.engagement_id)) throw new Error(CLOSED_MESSAGE);
      if (evidence.approval_stage !== 'draft' && fs.existsSync(resolved)) {
        throw new Error('The file of prepared or reviewed evidence cannot be replaced. Upload it as new evidence.');
      }
      // T-141 final fix wave (I-1, M-5): bytes are written once, by the upload; never over a Vault file's bytes, a
      // sealed or linked file, or over 50 MB. A new version is a new file.
      const bytes = Buffer.from(buffer);
      const saveRefusal = require('./evidence-links.cjs').fileSaveRefusal(getSqliteDb(), bucket, relativePath,
        { exists: fs.existsSync(resolved), size: bytes.length });
      if (saveRefusal) throw new Error(saveRefusal);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.mkdirSync(storageRoot, { recursive: true });
      fs.writeFileSync(resolved, bytes, { flag: 'wx' });
      return { success: true, path: relativePath };
    } catch (error) {
      safeLog('File save error:', error.message);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('app:exportFile', async (event, payload) => {
    try {
      const { buffer, showSaveDialog = true } = payload || {};
      const { resolveExportFileOptions } = require('./export-file-options.cjs');
      const downloadsPath = app.getPath('downloads');
      const fileOptions = resolveExportFileOptions(payload, downloadsPath);
      let filePath = fileOptions.defaultPath;

      if (showSaveDialog) {
        const result = await dialog.showSaveDialog(fileOptions);

        if (result.canceled || !result.filePath) {
          return { success: false, canceled: true };
        }

        filePath = result.filePath;
      } else {
        const parsedPath = path.parse(filePath);
        let counter = 1;
        while (fs.existsSync(filePath)) {
          filePath = path.join(parsedPath.dir, `${parsedPath.name}_${counter}${parsedPath.ext}`);
          counter += 1;
        }
      }

      if (!buffer) {
        throw new Error('No file data received for export');
      }

      fs.writeFileSync(filePath, Buffer.from(buffer));
      return { success: true, path: filePath };
    } catch (error) {
      safeLog('File export error:', error.message);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('file-get-path', async (event, bucket, relativePath) => {
    try {
      const userId = getAuthenticatedUserId(event);
      if (!userId || !isTrustedRendererEvent(event)) {
        throw new Error('Authentication required.');
      }
      const db = getSqliteDb();
      const context = getAuthorizationContext(db, userId);
      resolveEvidenceFile(db, bucket, relativePath, context);
      const { resolved } = resolveStoragePath(bucket, relativePath);
      return { success: true, path: resolved };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('file-download', async (event, bucket, relativePath) => {
    try {
      const userId = getAuthenticatedUserId(event);
      if (!userId || !isTrustedRendererEvent(event)) {
        throw new Error('Authentication required.');
      }
      const db = getSqliteDb();
      const context = getAuthorizationContext(db, userId);
      resolveEvidenceFile(db, bucket, relativePath, context);
      const { resolved } = resolveStoragePath(bucket, relativePath);
      if (!fs.existsSync(resolved)) {
        return { success: false, error: 'File not found' };
      }
      const buffer = fs.readFileSync(resolved);
      return { success: true, buffer, mimeType: null };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('file-delete', async (event, bucket, relativePath) => {
    try {
      const userId = getAuthenticatedUserId(event);
      if (!userId || !isTrustedRendererEvent(event)) {
        throw new Error('Authentication required.');
      }
      // T-141 final fix wave (I-2): a Vault file's bytes never go alone. Its row, links, bytes and the activity log
      // go together through the Evidence Vault's delete (evidence-links:delete-file); an upload that failed is undone
      // by evidence-upload-rollback. No screen calls this channel for the evidence bucket.
      if (bucket === 'evidence') throw new Error(require('./evidence-links.cjs').MESSAGES.deleteInVault);
      const db = getSqliteDb();
      const context = getAuthorizationContext(db, userId);
      const evidence = resolveEvidenceFile(db, bucket, relativePath, context);
      if (isSealedEvidence(evidence)) throw new Error(SEALED_EVIDENCE_MESSAGE);
      if (isClosedEngagement(db, evidence.engagement_id)) throw new Error(CLOSED_MESSAGE);
      if (!context.isManagerOrAbove) {
        throw new Error('Deleting evidence files requires manager-level access.');
      }
      const { resolved } = resolveStoragePath(bucket, relativePath);
      // T-141: the bytes of a file still linked anywhere stay; its row cannot be deleted either (evidence-links.cjs).
      const linkRefusal = require('./evidence-links.cjs').fileDeleteRefusal(db, bucket, relativePath);
      if (linkRefusal) throw new Error(linkRefusal);
      if (fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Narrow rollback for a failed upload: uploader only, fresh, draft, unlocked and unreferenced.
  ipcMain.handle('evidence-upload-rollback', async (event, evidenceId) => {
    try {
      const userId = getAuthenticatedUserId(event);
      if (!userId || !isTrustedRendererEvent(event)) {
        throw new Error('Authentication required.');
      }
      if (typeof evidenceId !== 'string' || !evidenceId) {
        throw new Error('Evidence id is required.');
      }
      const db = getSqliteDb();
      const context = getAuthorizationContext(db, userId);
      const record = db.prepare(`
        SELECT * FROM evidence_files
        WHERE id = ? AND created_at >= datetime('now', '-10 minutes')
      `).get(evidenceId);
      if (!record
        || record.uploaded_by !== userId
        || record.locked
        || record.approval_stage !== 'draft'
        || !rowIsAuthorized(db, context, 'evidence_files', record)
        || !findCanonicalEvidenceFile(db, record.file_path)) {
        throw new Error('Only your own recent, unlocked draft upload can be rolled back.');
      }
      if (isClosedEngagement(db, record.engagement_id)) throw new Error(CLOSED_MESSAGE);
      // evidence_links was an unused table; it is dropped when empty (orphan clean-up).
      const hasEvidenceLinks = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'evidence_links'").get();
      const referenced = (hasEvidenceLinks && db.prepare('SELECT 1 FROM evidence_links WHERE evidence_id = ?').get(record.id))
        || db.prepare('SELECT 1 FROM tax_audit_clause_evidence WHERE evidence_file_id = ?').get(record.id)
        || db.prepare('SELECT 1 FROM audit_program_attachments WHERE file_path = ?').get(record.file_path)
        || db.prepare('SELECT 1 FROM evidence_file_links WHERE evidence_file_id = ?').get(record.id);
      if (referenced) {
        throw new Error('Evidence that is already linked cannot be rolled back.');
      }
      const { resolved } = resolveStoragePath('evidence', record.file_path);
      if (fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
      db.prepare('DELETE FROM evidence_files WHERE id = ?').run(record.id);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Check if ODBC connection is already active (without creating new connection)
  handleWithSession('odbc-check-connection', async () => {
    try {
      if (!odbcConnection) {
        return { success: false, isConnected: false };
      }

      // Test if connection is still valid
      try {
        await odbcConnection.query('SELECT TOP 1 $Name FROM Ledger');
        return { success: true, isConnected: true };
      } catch (err) {
        // Connection is dead, clear it
        odbcConnection = null;
        return { success: false, isConnected: false, error: 'Connection lost' };
      }
    } catch (error) {
      return { success: false, isConnected: false, error: error.message };
    }
  });

  handleWithSession('odbc-test-connection', async (event, portOverride) => {
    try {
      if (!odbc) {
        return { success: false, error: 'ODBC module not available. Install the Tally ODBC driver and restart the app.' };
      }
      // If already connected, verify it's still active
      if (odbcConnection) {
        try {
          const testResult = await odbcConnection.query('SELECT TOP 1 $Name FROM Ledger');
          if (testResult.length > 0) {
            return { success: true, driver: 'Existing Connection', sampleData: testResult[0] };
          }
        } catch (err) {
          // Connection is dead, clear it and create new one
          odbcConnection = null;
        }
      }

      // Common Tally ODBC drivers
      const drivers = ['Tally ODBC Driver64', 'Tally ODBC Driver', 'Tally ODBC 64-bit Driver'];
      let port;
      try {
        port = String(parsePort(portOverride, 9000));
      } catch (validationError) {
        return { success: false, error: validationError.message };
      }

      for (const driver of drivers) {
        try {
          const connStr = `DRIVER={${driver}};SERVER=localhost;PORT=${port}`;
          odbcConnection = await odbc.connect(connStr);

          // Test query
          const result = await odbcConnection.query('SELECT TOP 1 $Name FROM Ledger');

          if (result.length > 0) {
            return { success: true, driver, sampleData: result[0] };
          }
        } catch (err) {
          safeLog(`Failed with driver ${driver}:`, err.message);
          continue;
        }
      }

      return { success: false, error: 'No compatible ODBC driver found or Tally not running' };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  handleWithSession('odbc-disconnect', async () => {
    try {
      if (odbcConnection) {
        try {
          await odbcConnection.close();
        } catch (err) {
          safeLog('ODBC disconnect error:', err.message);
        }
      }
      odbcConnection = null;
      return { success: true };
    } catch (error) {
      odbcConnection = null;
      return { success: false, error: error.message };
    }
  });

  handleWithSession('odbc-fetch-trial-balance', async (event, fromDate, toDate) => {
    try {
      if (!odbcConnection) {
        return { success: false, error: 'Not connected to Tally ODBC' };
      }

      // Note: Tally ODBC doesn't directly support date filtering in SELECT queries
      // The balances returned are as of the current Tally date setting
      // To get period-specific balances, Tally's date should be set before querying
      // For now, we fetch all ledgers - the balances reflect Tally's current date context

      // Convert dates to Tally format (DD-MMM-YYYY) for potential future use
      const formatDateForTally = (dateStr) => {
        if (!dateStr) return null;
        const d = new Date(dateStr);
        const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const day = String(d.getDate()).padStart(2, '0');
        const month = months[d.getMonth()];
        const year = d.getFullYear();
        return `${day}-${month}-${year}`;
      };

      const toDateFormatted = formatDateForTally(toDate);
      safeLog(`Trial Balance: Fetching for period ${fromDate} to ${toDate} (Tally date: ${toDateFormatted})`);
      safeLog('Note: Ensure Tally is set to the correct date before fetching. ODBC returns balances as of Tally\'s current date.');

      // First, get company name
      let companyName = '';
      try {
        const companyQuery = `SELECT $Name FROM Company`;
        const companyResult = await odbcConnection.query(companyQuery);
        if (companyResult && companyResult.length > 0) {
          companyName = companyResult[0]['$Name'] || '';
          safeLog(`Trial Balance: Company Name - ${companyName}`);
        }
      } catch (err) {
        console.warn('Could not fetch company name:', err.message);
      }

      const query = `
        SELECT $Name, $_PrimaryGroup, $Parent, $IsRevenue, 
               $OpeningBalance, $ClosingBalance, $DebitTotals, $CreditTotals,
               $Code, $Branch
        FROM Ledger
        ORDER BY $_PrimaryGroup, $Name
      `;

      const result = await odbcConnection.query(query);

      // Also fetch stock items to include opening stock
      let stockItems = [];
      let totalOpeningStock = 0;
      let totalClosingStock = 0;
      try {
        const stockQuery = `
          SELECT $Name, $OpeningValue, $ClosingValue
          FROM StockItem
        `;
        const stockResult = await odbcConnection.query(stockQuery);
        if (stockResult && stockResult.length > 0) {
          stockItems = stockResult;
          // In Tally ODBC, stock values are typically negative (representing asset/debit)
          // We take absolute value of the SUM (not individual items) to get total stock value
          const sumOpeningStock = stockResult.reduce((sum, row) => {
            const val = parseFloat(row['$OpeningValue']) || 0;
            return sum + val;
          }, 0);
          const sumClosingStock = stockResult.reduce((sum, row) => {
            const val = parseFloat(row['$ClosingValue']) || 0;
            return sum + val;
          }, 0);
          // Take absolute value of the final sum
          totalOpeningStock = Math.abs(sumOpeningStock);
          totalClosingStock = Math.abs(sumClosingStock);
          safeLog(`Trial Balance: Found ${stockResult.length} stock items. Opening Stock: ${totalOpeningStock}, Closing Stock: ${totalClosingStock}`);
        }
      } catch (stockErr) {
        console.warn('Could not fetch stock items (may not be available):', stockErr.message);
      }

      // Process the data to match the Excel template format
      // Parse numeric values properly - Tally may return strings
      const parseNumeric = (val) => {
        if (val === null || val === undefined || val === '') return 0;
        const num = parseFloat(val);
        return isNaN(num) ? 0 : num;
      };

      // IMPORTANT: Filter out Stock-in-Hand ledgers because Tally ODBC returns CURRENT stock value
      // in $OpeningBalance/$ClosingBalance, NOT the actual opening value. We'll add the correct
      // Opening Stock entry separately using calculated values from StockItem query.
      const processedData = result
        .filter(row => {
          const primaryGroup = (row['$_PrimaryGroup'] || '').toLowerCase();
          const accountHead = (row['$Name'] || '').toLowerCase();
          // Exclude Stock-in-Hand ledgers - we'll add correct Opening Stock separately
          if (primaryGroup === 'stock-in-hand' ||
            accountHead.includes('stock-in-hand') ||
            accountHead === 'stock in hand') {
            safeLog(`Trial Balance: Excluding ledger "${row['$Name']}" (Stock-in-Hand) - will add corrected stock entry`);
            return false;
          }
          return true;
        })
        .map(row => {
          const accountHead = row['$Name'] || '';
          const primaryGroup = row['$_PrimaryGroup'] || '';
          const openingBalance = parseNumeric(row['$OpeningBalance']);
          let closingBalance = parseNumeric(row['$ClosingBalance']);

          // For Profit & Loss A/c, use opening balance as closing balance
          // because Tally's TB shows P&L without current year's profit/loss
          // This prevents "Net Profit" from appearing in closing balance
          if (accountHead.toLowerCase() === 'profit & loss a/c' ||
            accountHead.toLowerCase() === 'profit and loss a/c' ||
            accountHead.toLowerCase() === 'profit & loss account' ||
            accountHead.toLowerCase() === 'profit and loss account') {
            closingBalance = openingBalance;
          }

          return {
            accountHead,
            openingBalance,
            totalDebit: parseNumeric(row['$DebitTotals']),
            totalCredit: parseNumeric(row['$CreditTotals']),
            closingBalance,
            accountCode: row['$Code'] || '',
            branch: row['$Branch'] || 'HO',
            // Add hierarchy data
            primaryGroup,
            parent: row['$Parent'] || '',
            isRevenue: row['$IsRevenue'] === 'Yes' || row['$IsRevenue'] === true || row['$IsRevenue'] === 1,
          };
        });

      // Add Opening Stock as a separate entry using correctly calculated value from StockItem query
      // Note: Opening Stock is a STATIC account in Trial Balance - both opening and closing should
      // show the SAME value (the stock value at START of period). Closing Stock is shown in P&L.
      if (totalOpeningStock !== 0) {
        processedData.push({
          accountHead: 'Opening Stock',
          openingBalance: -totalOpeningStock, // Negative because it's an asset (debit balance in Tally convention)
          totalDebit: 0,
          totalCredit: 0,
          closingBalance: -totalOpeningStock, // Use OPENING value for closing too (static account)
          accountCode: 'STOCK-OPENING',
          branch: 'HO',
          primaryGroup: 'Stock-in-Hand',
          parent: 'Current Assets',
          isRevenue: false,
        });
        safeLog(`Trial Balance: Added Opening Stock entry with correct value: ${totalOpeningStock}`);
      }

      safeLog(`Trial Balance: Processed ${processedData.length} ledgers (including stock if applicable)`);

      return {
        success: true,
        data: processedData,
        companyName,
        stockInfo: {
          itemCount: stockItems.length,
          openingStock: totalOpeningStock,
          closingStock: totalClosingStock
        }
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  handleWithSession('odbc-fetch-month-wise', async (event, fyStartYear, targetMonth) => {
    try {
      if (!odbcConnection) {
        return { success: false, error: 'Not connected to Tally ODBC' };
      }

      try {
        assertFinancialYearStart(fyStartYear);
      } catch (validationError) {
        return { success: false, error: validationError.message };
      }
      safeLog('fyStartYear:', fyStartYear, 'targetMonth:', targetMonth);

      const monthOrder = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
      const targetIndex = monthOrder.indexOf(targetMonth);
      if (targetIndex === -1) {
        return { success: false, error: `Invalid target month: ${targetMonth}` };
      }

      const selectedMonths = monthOrder.slice(0, targetIndex + 1);
      const monthSqlParts = [];

      // Build SQL parts for each month
      for (const mName of selectedMonths) {
        const year = (mName === "Jan" || mName === "Feb" || mName === "Mar") ? fyStartYear + 1 : fyStartYear;

        let day;
        if (["Apr", "Jun", "Sep", "Nov"].includes(mName)) day = "30";
        else if (mName === "Feb") day = (year % 4 === 0) ? "29" : "28";
        else day = "31";

        const currDate = `${day}-${mName}-${year}`;
        monthSqlParts.push(`($$ToValue:"${currDate}":$ClosingBalance)`);
      }

      const query = `SELECT $Name, $_PrimaryGroup, $IsRevenue, $OpeningBalance, ${monthSqlParts.join(', ')} FROM Ledger`;

      const result = await odbcConnection.query(query);
      safeLog('Month wise query result length:', result.length);
      if (result.length > 0) {
        safeLog('First row keys:', Object.keys(result[0]));
        safeLog('First row:', result[0]);
      }

      if (!result || result.length === 0) {
        return { success: false, error: 'No data found' };
      }

      // Process data
      const lines = [];
      const plGroupKeywords = [
        'Sales Accounts', 'Purchase Accounts', 'Direct Expenses', 'Indirect Expenses',
        'Direct Incomes', 'Indirect Incomes', 'Expense', 'Income', 'Interest'
      ];

      for (const row of result) {
        const ledgerName = row['$Name'] || '';
        const primaryGroup = row['$_PrimaryGroup'] || '';
        const isRevenue = row['$IsRevenue'] === 'Yes' || row['$IsRevenue'] === true;
        const openingBalance = parseFloat(row['$OpeningBalance']) || 0;

        // Check if PL
        const isRevCheck = isRevenue;
        const groupCheck = plGroupKeywords.some(keyword =>
          primaryGroup.toLowerCase().includes(keyword.toLowerCase())
        );
        const isPL = isRevCheck || groupCheck;

        // Get monthly balances (closing balances)
        // ODBC may return columns with different names - try multiple possibilities
        const monthlyBalances = {};
        const rowKeys = Object.keys(row);

        // Log available keys for debugging (only for first row)
        if (lines.length === 0 && rowKeys.length > 0) {
          safeLog('Available row keys:', rowKeys);
          safeLog('Month SQL parts:', monthSqlParts);
        }

        selectedMonths.forEach((month, i) => {
          let balance = 0;

          // Strategy 1: Access by position (most reliable - ODBC returns columns in SELECT order)
          // Columns: $Name (0), $_PrimaryGroup (1), $IsRevenue (2), $OpeningBalance (3), then month columns (4+)
          const monthIndex = 4 + i;
          if (monthIndex < rowKeys.length) {
            const key = rowKeys[monthIndex];
            balance = parseFloat(row[key]) || 0;
          }

          // Strategy 2: Try exact SQL expression as key (fallback)
          if (balance === 0) {
            const sqlExpr = monthSqlParts[i];
            if (row[sqlExpr] !== undefined && row[sqlExpr] !== null) {
              balance = parseFloat(row[sqlExpr]) || 0;
            }
          }

          // Strategy 3: Try finding by month name in key (last resort)
          if (balance === 0) {
            const altKeys = rowKeys.filter(key =>
              key.toLowerCase().includes(month.toLowerCase()) &&
              !key.includes('Name') &&
              !key.includes('Group') &&
              !key.includes('Revenue') &&
              !key.includes('Opening')
            );
            if (altKeys.length > 0) {
              balance = parseFloat(row[altKeys[0]]) || 0;
            }
          }

          monthlyBalances[month] = balance;
        });

        // Check if has non-zero balances
        let hasNonZero = false;
        if (isPL) {
          // For PL, check movements
          const movements = {};
          selectedMonths.forEach((month, i) => {
            if (i === 0) {
              movements[month] = monthlyBalances[month] - openingBalance;
            } else {
              const prevMonth = selectedMonths[i - 1];
              movements[month] = monthlyBalances[month] - monthlyBalances[prevMonth];
            }
          });
          hasNonZero = Object.values(movements).some(val => val !== 0);
        } else {
          // For BS, check absolute balances
          hasNonZero = Object.values(monthlyBalances).some(val => val !== 0);
        }

        if (hasNonZero) {
          lines.push({
            accountName: ledgerName,
            primaryGroup: primaryGroup,
            isRevenue: isPL, // Use isPL (includes group check) instead of just isRevenue flag
            openingBalance: openingBalance,
            monthlyBalances: monthlyBalances,
          });
        }
      }

      safeLog('Processed lines count:', lines.length);
      const plLines = lines.filter(line => line.isRevenue); // isRevenue now contains isPL classification
      const bsLines = lines.filter(line => !line.isRevenue);
      safeLog('PL lines:', plLines.length, 'BS lines:', bsLines.length);

      return { success: true, data: { plLines, bsLines, months: selectedMonths, fyStartYear, targetMonth } };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Opening Balance Matching - Fetch Old Tally Ledger Data (Closing Balances)
  safeLog('Registering IPC handler: odbc-fetch-old-tally-ledgers');
  handleWithSession('odbc-fetch-old-tally-ledgers', async () => {
    try {
      if (!odbcConnection) {
        return { success: false, error: 'Not connected to Tally ODBC' };
      }

      const query = `
      SELECT 
        $Name, 
        $_PrimaryGroup, 
        $Parent, 
        $OpeningBalance, 
        $_ClosingBalance, 
        $IsRevenue
      FROM Ledger
    `;

      const result = await odbcConnection.query(query);

      // Process and clean data
      const processedData = result.map(row => {
        const closingBalance = parseFloat(row['$_ClosingBalance'] || 0) || 0;
        const isRevenue = row['$IsRevenue'] === 1 || row['$IsRevenue'] === 'Yes' || row['$IsRevenue'] === true;

        // Convert closing balance to Dr/Cr format
        // Tally convention: Positive = Debit, Negative = Credit
        // Reference: trial_balance.py line 37-59
        const drBalance = closingBalance > 0 ? closingBalance : 0;
        const crBalance = closingBalance < 0 ? Math.abs(closingBalance) : 0;

        return {
          $Name: row['$Name'] || '',
          $_PrimaryGroup: row['$_PrimaryGroup'] || '',
          $Parent: row['$Parent'] || '',
          $OpeningBalance: row['$OpeningBalance'] || 0,
          $_ClosingBalance: closingBalance,
          $IsRevenue: isRevenue ? 'Yes' : 'No',
          Dr_Balance: drBalance,
          Cr_Balance: crBalance,
        };
      }).filter(row =>
        row.$IsRevenue !== 'Yes' && row.$_ClosingBalance !== 0
      );

      return { success: true, data: processedData };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Opening Balance Matching - Fetch New Tally Ledger Data (Opening Balances)
  safeLog('Registering IPC handler: odbc-fetch-new-tally-ledgers');
  handleWithSession('odbc-fetch-new-tally-ledgers', async () => {
    try {
      if (!odbcConnection) {
        return { success: false, error: 'Not connected to Tally ODBC' };
      }

      const query = `
      SELECT 
        $Name, 
        $_PrimaryGroup, 
        $Parent, 
        $OpeningBalance, 
        $IsRevenue
      FROM Ledger
    `;

      const result = await odbcConnection.query(query);

      // Process and clean data
      const processedData = result.map(row => {
        const openingBalance = parseFloat(row['$OpeningBalance'] || 0) || 0;
        const isRevenue = row['$IsRevenue'] === 1 || row['$IsRevenue'] === 'Yes' || row['$IsRevenue'] === true;

        // Convert opening balance to Dr/Cr format
        // Tally convention: Positive = Debit, Negative = Credit
        // Reference: trial_balance.py line 37-59
        const drBalance = openingBalance > 0 ? openingBalance : 0;
        const crBalance = openingBalance < 0 ? Math.abs(openingBalance) : 0;

        return {
          $Name: row['$Name'] || '',
          $_PrimaryGroup: row['$_PrimaryGroup'] || '',
          $Parent: row['$Parent'] || '',
          $OpeningBalance: openingBalance,
          $IsRevenue: isRevenue ? 'Yes' : 'No',
          Dr_Balance: drBalance,
          Cr_Balance: crBalance,
        };
      }).filter(row =>
        row.$IsRevenue !== 'Yes' && row.$OpeningBalance !== 0
      );

      return { success: true, data: processedData };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Opening Balance Matching - Compare balances and generate XML
  safeLog('Registering IPC handler: odbc-compare-opening-balances');
  handleWithSession('odbc-compare-opening-balances', async (event, { oldData, newData }) => {
    try {
      // Create comparison report
      const comparison = {
        balanceMismatches: [],
        nameMismatches: [],
      };

      // Normalize ledger names for comparison
      const normalizeName = (name) => (name || '').trim().toLowerCase();

      // Create maps for quick lookup
      const oldMap = new Map();
      oldData.forEach(ledger => {
        const key = normalizeName(ledger.$Name);
        oldMap.set(key, ledger);
      });

      const newMap = new Map();
      newData.forEach(ledger => {
        const key = normalizeName(ledger.$Name);
        newMap.set(key, ledger);
      });

      // Find balance mismatches (matched ledgers with different balances)
      newData.forEach(newLedger => {
        const key = normalizeName(newLedger.$Name);
        const oldLedger = oldMap.get(key);

        if (oldLedger && newLedger.$Name !== 'Profit & Loss A/c') {
          const drDiff = Math.abs((newLedger.Dr_Balance || 0) - (oldLedger.Dr_Balance || 0));
          const crDiff = Math.abs((newLedger.Cr_Balance || 0) - (oldLedger.Cr_Balance || 0));

          if (drDiff > 0.01 || crDiff > 0.01) {
            comparison.balanceMismatches.push({
              $Name: newLedger.$Name,
              $_PrimaryGroup: newLedger.$_PrimaryGroup,
              $Parent: newLedger.$Parent,
              New_Dr_Balance: newLedger.Dr_Balance,
              New_Cr_Balance: newLedger.Cr_Balance,
              Old_Dr_Balance: oldLedger.Dr_Balance,
              Old_Cr_Balance: oldLedger.Cr_Balance,
              Dr_Difference: (newLedger.Dr_Balance || 0) - (oldLedger.Dr_Balance || 0),
              Cr_Difference: (newLedger.Cr_Balance || 0) - (oldLedger.Cr_Balance || 0),
            });
          }
        }
      });

      // Find name mismatches (unmatched ledgers)
      oldData.forEach(oldLedger => {
        const key = normalizeName(oldLedger.$Name);
        if (!newMap.has(key)) {
          comparison.nameMismatches.push({
            'Name as per OLD Tally': oldLedger.$Name,
            'Name as per NEW Tally': '',
            'Balance as per OLD Tally': oldLedger.Dr_Balance > 0
              ? `Dr ${oldLedger.Dr_Balance}`
              : oldLedger.Cr_Balance > 0
                ? `Cr ${oldLedger.Cr_Balance}`
                : '0',
            'Balance as per NEW Tally': '',
            'Remarks': 'Not in New Tally, or the balance may be NIL',
          });
        }
      });

      newData.forEach(newLedger => {
        const key = normalizeName(newLedger.$Name);
        if (!oldMap.has(key)) {
          comparison.nameMismatches.push({
            'Name as per OLD Tally': '',
            'Name as per NEW Tally': newLedger.$Name,
            'Balance as per OLD Tally': '',
            'Balance as per NEW Tally': newLedger.Dr_Balance > 0
              ? `Dr ${newLedger.Dr_Balance}`
              : newLedger.Cr_Balance > 0
                ? `Cr ${newLedger.Cr_Balance}`
                : '0',
            'Remarks': 'Not in Old Tally, or the balance may be NIL',
          });
        }
      });

      // Generate XML for import
      let xmlContent = `<?xml version="1.0"?>
<ENVELOPE>
  <HEADER>
    <VERSION>1</VERSION>
    <TALLYREQUEST>Import</TALLYREQUEST>
    <TYPE>Data</TYPE>
    <ID>All Masters</ID>
  </HEADER>
  <BODY>
    <DESC>
      <STATICVARIABLES>
        <SVCURRENTCOMPANY></SVCURRENTCOMPANY>
      </STATICVARIABLES>
    </DESC>
    <TALLYMESSAGE>`;

      comparison.balanceMismatches.forEach(ledger => {
        const ledgerName = (ledger.$Name || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
        const oldDr = ledger.Old_Dr_Balance || 0;
        const oldCr = ledger.Old_Cr_Balance || 0;

        let openingBalance = 0;
        if (oldDr > 0) {
          openingBalance = -oldDr; // Negative for debit
        } else if (oldCr > 0) {
          openingBalance = oldCr; // Positive for credit
        }

        if (openingBalance !== 0) {
          xmlContent += `
      <LEDGER NAME="${ledgerName}" ACTION="Alter">
        <NAME.LIST>
          <NAME>${ledgerName}</NAME>
        </NAME.LIST>
        <OPENINGBALANCE>${openingBalance.toFixed(2)}</OPENINGBALANCE>
      </LEDGER>`;
        }
      });

      xmlContent += `
    </TALLYMESSAGE>
  </BODY>
</ENVELOPE>`;

      return {
        success: true,
        comparison,
        xml: xmlContent,
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Fetch Month Wise Data via ODBC
  safeLog('Registering IPC handler: odbc-fetch-month-wise-data');
  handleWithSession('odbc-fetch-month-wise-data', async (event, { fyStartYear, targetMonth }) => {
    try {
      if (!odbcConnection) {
        return { success: false, error: 'Not connected to Tally ODBC' };
      }

      try {
        assertFinancialYearStart(fyStartYear);
      } catch (validationError) {
        return { success: false, error: validationError.message };
      }
      // Map month names to numbers
      const monthMap = {
        'Apr': 4, 'May': 5, 'Jun': 6, 'Jul': 7, 'Aug': 8, 'Sep': 9,
        'Oct': 10, 'Nov': 11, 'Dec': 12, 'Jan': 1, 'Feb': 2, 'Mar': 3
      };

      const targetMonthNum = monthMap[targetMonth] || 3;
      const months = [];
      const lines = [];

      // Generate month list from April to target month
      for (let m = 4; m <= targetMonthNum; m++) {
        const monthNames = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        months.push(monthNames[m]);
      }

      // Fetch ledger data with monthly balances
      // Note: This is a simplified implementation - Tally ODBC may need specific queries for monthly data
      const query = `
      SELECT 
        $Name, 
        $_PrimaryGroup, 
        $Parent,
        $IsRevenue,
        $OpeningBalance,
        $ClosingBalance
      FROM Ledger
      ORDER BY $_PrimaryGroup, $Name
    `;

      const result = await odbcConnection.query(query);

      // Process data - Note: Monthly balances would need more complex queries in real implementation
      result.forEach(row => {
        const isRevenue = row['$IsRevenue'] === 1 || row['$IsRevenue'] === 'Yes' || row['$IsRevenue'] === true;
        const openingBalance = parseFloat(row['$OpeningBalance'] || 0) || 0;
        const closingBalance = parseFloat(row['$ClosingBalance'] || 0) || 0;

        // For now, distribute closing balance evenly across months (simplified)
        // In production, you'd need to query actual monthly transaction data
        const monthlyBalances = {};
        months.forEach(month => {
          monthlyBalances[month] = closingBalance / months.length;
        });

        lines.push({
          accountName: row['$Name'] || '',
          primaryGroup: row['$_PrimaryGroup'] || '',
          isRevenue,
          openingBalance,
          monthlyBalances,
        });
      });

      return { success: true, lines, months };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Fetch GST Not Feeded Data via ODBC
  safeLog('Registering IPC handler: odbc-fetch-gst-not-feeded');
  handleWithSession('odbc-fetch-gst-not-feeded', async () => {
    try {
      if (!odbcConnection) {
        return { success: false, error: 'Not connected to Tally ODBC' };
      }

      // Query all ledgers - GST registration can be on any ledger, not just Sundry Debtors/Creditors
      // This matches the XML/Tally Bridge approach which queries all ledgers
      let query = `
      SELECT 
        $Name, 
        $_PrimaryGroup,
        $GSTRegistrationType,
        $GSTIN,
        $PartyGSTIN
      FROM Ledger
      ORDER BY $Name
    `;

      let result;
      try {
        result = await odbcConnection.query(query);
        safeLog(`GST Not Feeded: Queried ${result.length} total ledgers`);
      } catch (err) {
        console.error('Error querying GST data:', err.message);
        // Try without WHERE clause to see what fields are available
        try {
          query = `SELECT TOP 10 $Name, $_PrimaryGroup, $GSTRegistrationType, $GSTIN FROM Ledger`;
          const testResult = await odbcConnection.query(query);
          safeLog('Test query result sample:', testResult[0]);
          throw new Error(`Query failed: ${err.message}. Available fields: ${Object.keys(testResult[0] || {}).join(', ')}`);
        } catch (testErr) {
          throw new Error(`Failed to query GST data: ${err.message}`);
        }
      }

      // Filter in JavaScript to handle different GSTIN formats and registration types
      // Tally ODBC field names can vary. We normalize/validate before deciding "missing".

      // Check if a registration type should require GSTIN (only "Regular" registration)
      const isRegularRegistration = (regType) => {
        if (!regType) return false;
        const normalized = regType.toString().trim().toLowerCase();
        // Exclude unregistered, consumer, composition, unknown, etc.
        // Only exact match for "regular" to avoid false positives
        if (normalized === 'regular') return true;
        // Also handle "Regular - ..." variants but NOT "Unregistered" or other types
        if (normalized.startsWith('regular') && !normalized.includes('unregistered')) return true;
        return false;
      };

      // Check if GSTIN value is actually present (more lenient - any 15 char alphanumeric is accepted)
      const hasValidGstin = (value) => {
        if (value === undefined || value === null) return false;
        const s = value.toString().trim();
        if (!s) return false;
        const low = s.toLowerCase();
        // Reject obvious placeholders/empty values
        if (low === 'null' || low === 'na' || low === 'n/a' || low === 'nil' ||
          s === '0' || s === '-' || s === '--' || low === 'not available' ||
          low === 'not applicable') return false;

        // Accept any 15-character alphanumeric string as valid GSTIN
        // This is more lenient to avoid showing ledgers where GSTIN is actually entered
        const upper = s.toUpperCase().replace(/\s/g, '');
        if (upper.length === 15 && /^[A-Z0-9]{15}$/.test(upper)) {
          return true;
        }

        // Also accept if it looks like a partial/old format GSTIN (at least has some content)
        // If user has entered something meaningful (more than 5 chars, alphanumeric), consider it fed
        if (upper.length >= 10 && /^[A-Z0-9]+$/.test(upper)) {
          return true;
        }

        return false;
      };

      const pickBestGstin = (row) => {
        const candidates = [
          row['$GSTIN'],
          row['GSTIN'],
          row['$PartyGSTIN'],
          row['PartyGSTIN'],
        ];
        for (const c of candidates) {
          if (hasValidGstin(c)) return c.toString().trim().toUpperCase();
        }
        return '';
      };

      const lines = result
        .map(row => {
          const gstRegType = row['$GSTRegistrationType'] || row['GSTRegistrationType'] || '';
          const gstin = pickBestGstin(row);

          return {
            ledgerName: row['$Name'] || '',
            primaryGroup: row['$_PrimaryGroup'] || row['PrimaryGroup'] || '',
            partyGSTIN: gstin || '',
            registrationType: gstRegType,
            gstRegistrationType: gstRegType, // Alias for compatibility
          };
        })
        .filter(line => {
          // Filter: Only include if GST Registration Type is "Regular" AND GSTIN is missing
          // Explicitly exclude Unregistered, Consumer, Composition, Unknown, etc.
          if (!isRegularRegistration(line.registrationType)) return false;

          // Check if GSTIN is missing
          return !hasValidGstin(line.partyGSTIN);
        });

      safeLog(`GST Not Feeded: Found ${lines.length} ledgers with Regular GST but no GSTIN out of ${result.length} total ledgers checked`);

      // Log sample data for debugging if no results found
      if (lines.length === 0 && result.length > 0) {
        const regularLedgers = result.filter(r => {
          const regType = (r['$GSTRegistrationType'] || r['GSTRegistrationType'] || '').toString().trim();
          return isRegularRegistration(regType);
        });
        safeLog(`Found ${regularLedgers.length} Regular GST ledgers out of ${result.length} total, all have GSTIN entered`);
        if (regularLedgers.length > 0) {
          const sample = regularLedgers[0];
          safeLog('Sample Regular GST ledger:', {
            name: sample['$Name'],
            primaryGroup: sample['$_PrimaryGroup'],
            gstRegType: sample['$GSTRegistrationType'],
            gstin: sample['$PartyGSTIN'] || sample['$GSTIN'] || '(empty)',
          });
        }
      }

      return { success: true, lines };
    } catch (error) {
      console.error('Error fetching GST Not Feeded data:', error);
      return { success: false, error: error.message };
    }
  });

  handleWithSession('odbc-fetch-stock-items', async () => {
    try {
      if (!odbcConnection) {
        return { success: false, error: 'Not connected to Tally ODBC' };
      }

      // Query stock items from Tally
      const query = `
      SELECT 
        $Name,
        $Parent,
        $_PrimaryGroup,
        $OpeningValue,
        $ClosingValue
      FROM StockItem
      ORDER BY $Parent, $Name
    `;

      const result = await odbcConnection.query(query);
      safeLog(`Stock Items: Fetched ${result.length} stock items`);

      if (!result || result.length === 0) {
        return { success: true, items: [] };
      }

      // Process stock items
      const items = result.map(row => ({
        'Item Name': row['$Name'] || '',
        'Stock Group': row['$Parent'] || '',
        'Primary Group': row['$_PrimaryGroup'] || '',
        'Opening Value': parseFloat(row['$OpeningValue']) || 0,
        'Closing Value': parseFloat(row['$ClosingValue']) || 0,
        'Stock Category': '', // Will be classified by user
        'Composite Key': `STOCK|${row['$Name'] || ''}`
      }));

      safeLog(`Stock Items: Processed ${items.length} items`);
      return { success: true, items };
    } catch (error) {
      console.error('Error fetching stock items:', error);
      return { success: false, error: error.message };
    }
  });

  // Ledger Analysis (VERA Tools > Ledger Analysis): read-only export of ledger masters, groups and the
  // day book from Tally's HTTP XML server. Requires a signed-in user; nothing is written to Tally.
  const ledgerAnalysisTally = require('./ledger-analysis/tally-xml.cjs');
  ipcMain.handle('ledger-analysis:tally-companies', async (event, { host, port } = {}) => {
    try {
      if (!getAuthenticatedUserId(event)) return { success: false, error: 'Sign in first.' };
      assertTallyHost(host);
      const companies = await ledgerAnalysisTally.fetchCompanies(host, parsePort(port, undefined));
      return { success: true, companies };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });
  // Create Client: read the chosen Tally company's own master details (name, address, PAN, ...) to pre-fill the form.
  // Runs only after the user switches on "Allow access to Tally" in the dialog; export only.
  ipcMain.handle('clients:tally-company-profile', async (event, { host, port, company } = {}) => {
    try {
      if (!getAuthenticatedUserId(event)) return { success: false, error: 'Sign in first.' };
      assertTallyHost(host);
      const profile = await ledgerAnalysisTally.fetchCompanyProfile(host, parsePort(port, undefined), company);
      return { success: true, profile };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });
  ipcMain.handle('ledger-analysis:tally-fetch', async (event, payload = {}) => {
    try {
      if (!getAuthenticatedUserId(event)) return { success: false, error: 'Sign in first.' };
      assertTallyHost(payload.host);
      if (payload.port !== undefined) parsePort(payload.port, undefined);
      const data = await ledgerAnalysisTally.fetchAll(payload, (p) => {
        try { if (!event.sender.isDestroyed()) event.sender.send('ledger-analysis:progress', p); } catch (_) { /* window closed */ }
      });
      safeLog(`Ledger Analysis: fetched ${data.ledgers.length} ledgers, ${data.groups.length} groups, ${data.lines.length} day book lines`);
      return { success: true, data };
    } catch (error) {
      safeLog('Ledger Analysis Tally fetch error:', error.message);
      return { success: false, error: error.message };
    }
  });
}

function createWindow() {
  // Create the browser window.
  // Determine the correct icon path for the platform
  let iconPath;
  const buildDir = isDev 
    ? path.join(__dirname, '../build')  // Development: electron/ is 1 level from root
    : path.join(process.resourcesPath, '../build');  // Production: use app resources
  
  // Fallback to app path if needed
  const fallbackBuildDir = path.join(app.getAppPath(), 'build');
  
  if (process.platform === 'win32') {
    // Windows: use .ico format for best taskbar appearance
    iconPath = path.join(buildDir, 'icon.ico');
    // Check if file exists, fallback if not
    if (!fs.existsSync(iconPath)) {
      iconPath = path.join(fallbackBuildDir, 'icon.ico');
    }
  } else if (process.platform === 'darwin') {
    // macOS: use .png
    iconPath = path.join(buildDir, 'icon.png');
    // Check if file exists, fallback if not
    if (!fs.existsSync(iconPath)) {
      iconPath = path.join(fallbackBuildDir, 'icon.png');
    }
  } else {
    // Linux: use .png
    iconPath = path.join(buildDir, 'icon.png');
    // Check if file exists, fallback if not
    if (!fs.existsSync(iconPath)) {
      iconPath = path.join(fallbackBuildDir, 'icon.png');
    }
  }
  
  // Log for debugging
  safeLog('[Icon] Platform:', process.platform);
  safeLog('[Icon] isDev:', isDev);
  safeLog('[Icon] Icon path:', iconPath);
  const iconExists = fs.existsSync(iconPath);
  safeLog('[Icon] File exists:', iconExists);
  if (!iconExists) {
    console.warn('[Icon] Icon file missing; skipping window icon and Windows relaunch branding:', iconPath);
  }
  
  // Only set icon if file exists
  const iconConfig = iconExists ? { icon: iconPath } : {};

  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 768,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      // S-02: OS-level renderer sandbox (preload.cjs only requires 'electron').
      sandbox: true,
      // S-03: no DevTools in installed builds (they expose every IPC channel).
      devTools: !app.isPackaged,
    },
    ...iconConfig,
    title: 'ICAI VERA',
    show: false,
  });

  if (process.platform === 'win32' && isDev && iconExists) {
    mainWindow.setAppDetails({
      appId: appUserModelId,
      appIconPath: iconPath,
      appIconIndex: 0,
      relaunchCommand: `"${process.execPath}" "${app.getAppPath()}"`,
      relaunchDisplayName: 'ICAI VERA',
    });
  }

  // PAF step 2.3 (OD-16): the window never navigates away from the application.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = new URL(mainWindow.webContents.getURL() || url);
    const next = new URL(url);
    if (next.protocol !== current.protocol || next.host !== current.host) event.preventDefault();
  });

  // T-143 (lane A): Audit Execution's "Unsaved text" question holds both a close and a reload of the window. After
  // Save or Discard it asks whether the held unload was a close, so a reload reloads instead of closing the window.
  let closeAsked = false;
  mainWindow.on('close', () => {
    closeAsked = true;
  });
  // A held close never outlives its page: a new page starts with no close asked (T-143 I-1).
  mainWindow.webContents.on('did-finish-load', () => {
    closeAsked = false;
  });
  ipcMain.removeHandler('app:takeCloseIntent');
  ipcMain.handle('app:takeCloseIntent', (event) => {
    if (event.sender !== mainWindow.webContents) return false;
    const asked = closeAsked;
    closeAsked = false;
    return asked;
  });

  // Show window maximized when ready to prevent visual flash
  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  // PDF Tools "Save to computer" lets the user pick a folder. Chromium treats some folders as
  // restricted and, with no listener here, the pick never answers and no later save window can
  // open until the application restarts. Answer every request: the user's own Desktop, Documents
  // and Downloads folders are accepted; any other restricted folder (Windows, Program Files, the
  // profile root, AppData) is refused, and the screen then asks for another folder.
  const fileAccessSession = mainWindow.webContents.session;
  if (fileAccessSession.listenerCount('file-system-access-restricted') === 0) {
    fileAccessSession.on('file-system-access-restricted', (_event, details, callback) => {
      let allowed = false;
      try {
        const picked = path.resolve(String(details && details.path ? details.path : '')).toLowerCase();
        allowed = ['desktop', 'documents', 'downloads'].some((name) => {
          const base = path.resolve(app.getPath(name)).toLowerCase();
          return picked === base || picked.startsWith(base + path.sep);
        });
      } catch (error) {
        allowed = false;
      }
      callback(allowed ? 'allow' : 'deny');
    });
  }

  // T-143 closing wave (hand test D2): a download the page starts (the Evidence Vault's Download) opens a Save window
  // with a plain title and the file's own name, in Downloads, instead of one titled with its blob: address.
  if (fileAccessSession.listenerCount('will-download') === 0) {
    fileAccessSession.on('will-download', (_event, item) => {
      try {
        const name = item.getFilename();
        item.setSaveDialogOptions({ title: 'Save file', defaultPath: path.join(app.getPath('downloads'), name), buttonLabel: 'Save' });
      } catch (error) {
        safeLog('[Download] Save window options could not be set:', error?.message || error);
      }
    });
  }

  // Load the app
  if (isDev) {
    // In development, load from Vite dev server
    const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:8080';
    mainWindow.loadURL(devServerUrl);
  } else {
    // In production, load the built files
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
/**
 * Financial Statement Review (FSG) module: ESM code under electron/fsg,
 * registered as fsg:* IPC channels on VERA's SQLite connection. A start-up
 * failure is reported to the renderer through fsg:status and never stops the
 * rest of VERA from starting.
 */
let fsgStartupError = null;
async function initFinancialStatementReview() {
  ipcMain.handle('fsg:status', async () => ({ ok: !fsgStartupError, error: fsgStartupError }));
  const db = getSqliteDb();
  if (!db) {
    fsgStartupError = 'The local database is not available.';
    return;
  }
  try {
    const fsg = await import('./fsg/index.js');
    await fsg.initFsg({
      db,
      ipcMain,
      getAuthorizedSession,
      isTrustedRendererEvent,
      hasEngagementAccess,
      appVersion: app.getVersion(),
      log: safeLog,
    });
  } catch (error) {
    fsgStartupError = error && error.message ? error.message : String(error);
    safeLog('❌ Financial Statement Review failed to start:', error && error.stack ? error.stack : error);
  }
}

app.whenReady().then(async () => {
  try {
    app.setPath('cache', path.join(app.getPath('userData'), 'Cache'));
  } catch (error) {
    safeLog('Unable to set cache path:', error && error.message ? error.message : error);
  }

  // Set App User Model ID for Windows
  app.setAppUserModelId(appUserModelId);

  app.setAboutPanelOptions({
    applicationName: 'ICAI VERA',
    applicationVersion: app.getVersion(),
    version: app.getVersion(),
    copyright: 'Copyright © 2026 ICAI VERA',
    authors: ['ICAI VERA'],
    website: 'https://github.com/ICAI-Audit/audit-assistant-pro-electron',
    iconPath: process.platform === 'win32' 
      ? path.join(__dirname, '../build/icon.ico')
      : path.join(__dirname, '../build/icon.png'),
  });

  safeLog('Electron app ready - IPC handlers should be registered');
  setAppMenu();
  registerIpcHandlers();
  await initFinancialStatementReview();
  createWindow();

  // Initialize auto-updater with GitHub provider
  console.log('[AUTO-UPDATER] Initializing from main.cjs...');
  initializeAutoUpdater();

  app.on('activate', () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handlers for GSTZen API
// Use localhost for development/testing as per user logs. 
// For production, this should be 'https://app.gstzen.in'
const API_BASE_URL = 'https://staging.gstzen.in';

async function handleApiRequest(endpoint, method, data, token) {
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const tokenInfo = token ? ' token=[REDACTED]' : '';
    safeLog(`[API Request] ${method} ${endpoint}${tokenInfo}`);

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method,
      headers,
      body: data ? JSON.stringify(data) : undefined,
    });

    // Handle empty response (e.g. 204 No Content)
    // Handle empty response (e.g. 204 No Content)
    const text = await response.text();
    let json = {};
    try {
      if (text && text.trim()) {
        json = JSON.parse(text);
      }
    } catch (e) {
      console.error(`[API] Invalid JSON from ${endpoint}:`, text.substring(0, 500));
      // Fallback: If not JSON, but has text, maybe return it as message?
      // If HTML, prevent bloat.
      if (response.ok) {
        // If 200 OK but invalid JSON, it's a backend issue.
        return { ok: false, status: 500, data: { message: "Invalid response from server" } };
      }
    }

    safeLog(`[API Response] ${method} ${endpoint} -> ${response.status}`);
    return { ok: response.ok, status: response.status, data: json };
  } catch (error) {
    console.error(`API Error [${endpoint}]:`, error);
    return { ok: false, data: { message: error.message || 'Network request failed' } };
  }
}

ipcMain.handle('gstzen-login', async (event, credentials) => {
  return handleApiRequest('/accounts/api/login/token/', 'POST', credentials);
});


ipcMain.handle('gstzen-generate-otp', async (event, { data, token }) => {
  return handleApiRequest('/api/gstn-generate-otp/', 'POST', data, token);
});

ipcMain.handle('gstzen-establish-session', async (event, { data, token }) => {
  return handleApiRequest('/api/gstn-establish-session/', 'POST', data, token);
});

ipcMain.handle('gstzen-download-gstr1', async (event, { data, token }) => {
  return handleApiRequest('/api/gstr1/download/', 'POST', {
    api_name: data.api_name,
    gstin: data.gstin,
    ret_period: data.filing_period || data.ret_period, // Handle potential field name diffs
  }, token);
});

ipcMain.handle('gstzen-api-request', async (event, { endpoint, method, data, token }) => {
  safeLog(`[IPC] gstzen-api-request: ${method} ${endpoint}`);
  return handleApiRequest(endpoint, method, data, token);
});

const { createGstinLookupHandler } = require('./gstin-lookup.cjs');
ipcMain.handle('gstin:lookup-details', createGstinLookupHandler({ getAuthenticatedUserId }));
