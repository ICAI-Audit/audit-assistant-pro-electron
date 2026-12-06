-- ============================================================================
-- Financial Statement Review (FSG) module tables
-- ============================================================================
-- SQLite conversion of the FSG_Bharat 0.1.137 PostgreSQL schema
-- (src/main/db/schema.js). Each table is declared once in its final 0.1.137
-- form: the PostgreSQL "ALTER TABLE ... ADD COLUMN IF NOT EXISTS" history is
-- folded into the CREATE statement. Conversions:
--   SERIAL PRIMARY KEY      -> INTEGER PRIMARY KEY AUTOINCREMENT
--   BOOLEAN                 -> INTEGER 0/1 (CHECK IN (0,1)); returned as
--                              true/false by electron/fsg/db/client.js
--   TIMESTAMPTZ DEFAULT now() -> TEXT ISO-8601 UTC default
--   NUMERIC                 -> NUMERIC affinity (see tb_rows CHECK below)
--   JSONB                   -> TEXT holding JSON (CHECK json_valid)
--   ADD CONSTRAINT CHECK    -> declared inline
--
-- Integration with ICAI VERA (owner decision 2026-11-02, T-019):
--   entities.client_id -> clients(id): an FSG entity is a VERA client.
--   entity_periods is one financial year of that client. VERA can hold more
--   than one engagement for the same client and year (e.g. statutory and tax
--   audit); they share the one set of statements, as FSG keeps exactly one
--   period per entity and year. entity_periods.engagement_id records the
--   engagement that first opened the year and is informational: access is
--   decided from the user's engagements for that client and year
--   (electron/fsg/authorization.js). Deleting an engagement keeps the shared
--   statements (SET NULL). Deleting a client that still has statement data is
--   refused (RESTRICT) instead of silently destroying it.
-- Table names are FSG's own; none collide with other VERA tables.
-- ============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
    key        TEXT PRIMARY KEY,
    applied_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ── Entity (Auditee) = VERA client ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS entities (
    id                                INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id                         TEXT UNIQUE REFERENCES clients(id) ON DELETE RESTRICT,
    name                              TEXT NOT NULL,
    constitution                      INTEGER NOT NULL CHECK (constitution IN (1, 2, 3)),
    constitution_display              TEXT NOT NULL,
    business_type                     TEXT,
    has_branches                      INTEGER NOT NULL DEFAULT 0 CHECK (has_branches IN (0, 1)),
    address                           TEXT,
    cin                               TEXT,
    pan                               TEXT,
    consolidated_manual_py            INTEGER NOT NULL DEFAULT 0 CHECK (consolidated_manual_py IN (0, 1)),
    consolidated_pl_closed_to_capital INTEGER NOT NULL DEFAULT 0 CHECK (consolidated_pl_closed_to_capital IN (0, 1)),
    consolidated_eps_basic_cy         NUMERIC,
    consolidated_eps_basic_py         NUMERIC,
    consolidated_eps_diluted_cy       NUMERIC,
    consolidated_eps_diluted_py       NUMERIC,
    created_at                        TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at                        TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ── Mapping rules (global default set seeded from Mapping_v2.xlsx; custom
--    per-entity sets) ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS mapping_rule_sets (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    is_default INTEGER DEFAULT 0 CHECK (is_default IN (0, 1)),
    entity_id  INTEGER REFERENCES entities(id) ON DELETE SET NULL,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS level_format (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_set_id  INTEGER NOT NULL REFERENCES mapping_rule_sets(id) ON DELETE CASCADE,
    constitution INTEGER NOT NULL,
    alie         TEXT,
    level1       TEXT,
    level2       TEXT,
    level3       TEXT,
    level4       TEXT,
    level5       TEXT,
    level6       TEXT,
    level7       TEXT,
    sort_order   INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS map1 (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_set_id        INTEGER NOT NULL REFERENCES mapping_rule_sets(id) ON DELETE CASCADE,
    constitution       INTEGER NOT NULL,
    tally_pre_primary  TEXT,
    mapping1_resultant TEXT
);

CREATE TABLE IF NOT EXISTS map2 (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_set_id        INTEGER NOT NULL REFERENCES mapping_rule_sets(id) ON DELETE CASCADE,
    constitution       INTEGER NOT NULL,
    keywords           TEXT,
    mapping2_resultant TEXT,
    mapping1_resultant TEXT,
    priority           INTEGER DEFAULT 1,
    notes              TEXT
);

CREATE TABLE IF NOT EXISTS map3 (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_set_id        INTEGER NOT NULL REFERENCES mapping_rule_sets(id) ON DELETE CASCADE,
    constitution       INTEGER NOT NULL,
    keywords           TEXT,
    mapping1_resultant TEXT,
    mapping2_resultant TEXT,
    mapping3_resultant TEXT,
    priority           INTEGER DEFAULT 1,
    notes              TEXT
);

-- ── Financial periods; Auditee-FY = VERA engagement ────────────────────────
CREATE TABLE IF NOT EXISTS financial_periods (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    year_label TEXT NOT NULL,
    date_from  TEXT NOT NULL,
    date_till  TEXT NOT NULL,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (date_from, date_till)
);

CREATE TABLE IF NOT EXISTS entity_periods (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id           INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    financial_period_id INTEGER NOT NULL REFERENCES financial_periods(id),
    engagement_id       TEXT REFERENCES engagements(id) ON DELETE SET NULL,
    locked              INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
    locked_at           TEXT,
    created_at          TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    prev_tb_id          INTEGER REFERENCES trial_balances(id) ON DELETE SET NULL,
    py_mode             TEXT NOT NULL DEFAULT 'required',
    is_final            INTEGER NOT NULL DEFAULT 0 CHECK (is_final IN (0, 1)),
    final_sign_place    TEXT,
    final_sign_date     TEXT,
    finalised_at        TEXT,
    UNIQUE (entity_id, financial_period_id)
);

-- ── Trial balances ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS trial_balances (
    id                        INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id                 INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    period                    TEXT,
    filename                  TEXT,
    uploaded_at               TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    row_count                 INTEGER DEFAULT 0,
    branch_name               TEXT NOT NULL DEFAULT '',
    entity_period_id          INTEGER REFERENCES entity_periods(id) ON DELETE CASCADE,
    manual_py                 INTEGER NOT NULL DEFAULT 0 CHECK (manual_py IN (0, 1)),
    tally_closing_stock_total REAL,
    tally_opening_stock_total REAL,
    tally_company             TEXT,
    pl_closed_to_capital      INTEGER NOT NULL DEFAULT 0,
    eps_basic_cy              NUMERIC,
    eps_basic_py              NUMERIC,
    eps_diluted_cy            NUMERIC,
    eps_diluted_py            NUMERIC,
    -- T-071: version within the financial year and branch (1 to 3, shown _v1 to _v3)
    tb_version                INTEGER,
    -- T-072: 0 = mapping does not reuse earlier decisions for this Trial Balance
    carry_rules               INTEGER NOT NULL DEFAULT 1 CHECK (carry_rules IN (0, 1))
);

-- closing_balance carries the revised balance:
--   closing_balance = imported_closing_balance + adj_credit - adj_debit
-- PostgreSQL enforced this exactly on NUMERIC. SQLite stores REAL, so the
-- identity is checked to half a paisa.
CREATE TABLE IF NOT EXISTS tb_rows (
    id                       INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id                    INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    period                   TEXT,
    branch                   TEXT,
    ledger_code              TEXT,
    name                     TEXT,
    opening_balance          NUMERIC DEFAULT 0,
    debit                    NUMERIC DEFAULT 0,
    credit                   NUMERIC DEFAULT 0,
    closing_balance          NUMERIC DEFAULT 0,
    is_revenue               INTEGER CHECK (is_revenue IN (0, 1)),
    is_deemed_positive       INTEGER CHECK (is_deemed_positive IN (0, 1)),
    trail_balance            NUMERIC DEFAULT 0,
    parent                   TEXT,
    group_parent             TEXT,
    group_parent_1           TEXT,
    group_parent_2           TEXT,
    group_parent_3           TEXT,
    group_parent_4           TEXT,
    group_parent_5           TEXT,
    group_parent_6           TEXT,
    group_parent_7           TEXT,
    group_parent_8           TEXT,
    trial_balance_type       TEXT,
    upload_nature            TEXT DEFAULT 'Excel Upload',
    adj_debit                NUMERIC,
    adj_credit               NUMERIC,
    imported_closing_balance NUMERIC,
    stock_head               TEXT,
    CONSTRAINT tb_rows_adjusted_closing_chk CHECK (
        ABS(COALESCE(closing_balance, 0)
            - (COALESCE(imported_closing_balance, closing_balance, 0)
               + COALESCE(adj_credit, 0) - COALESCE(adj_debit, 0))) < 0.005
    )
);

CREATE TABLE IF NOT EXISTS mapped_tb (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id                  INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    tb_row_id              INTEGER NOT NULL REFERENCES tb_rows(id) ON DELETE CASCADE,
    rule_set_id            INTEGER REFERENCES mapping_rule_sets(id),
    mapping1_resultant     TEXT,
    mapping2_resultant     TEXT,
    mapping3_resultant     TEXT,
    level_format_id        INTEGER REFERENCES level_format(id),
    level4_value           TEXT,
    level5_value           TEXT,
    level6_value           TEXT,
    level7_value           TEXT,
    alie                   TEXT,
    status                 TEXT DEFAULT 'auto_high',
    confidence             TEXT DEFAULT 'high',
    conflict_candidates    TEXT,
    conflict_stage         INTEGER,
    discrepancy_suggestion TEXT,
    override_note          TEXT,
    mapped_at              TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    hand_fixed             INTEGER NOT NULL DEFAULT 0 CHECK (hand_fixed IN (0, 1)),
    UNIQUE (tb_id, tb_row_id)
);

CREATE INDEX IF NOT EXISTS idx_tb_rows_tb_id      ON tb_rows(tb_id);
CREATE INDEX IF NOT EXISTS idx_mapped_tb_tb_id    ON mapped_tb(tb_id);
CREATE INDEX IF NOT EXISTS idx_level_format_const ON level_format(rule_set_id, constitution);
CREATE INDEX IF NOT EXISTS idx_lf_level2_clean    ON level_format(rule_set_id, LOWER(TRIM(REPLACE(level2, '(specify nature)', ''))));
CREATE INDEX IF NOT EXISTS idx_lf_level3_clean    ON level_format(rule_set_id, LOWER(TRIM(REPLACE(level3, '(specify nature)', ''))));
CREATE INDEX IF NOT EXISTS idx_map2_const         ON map2(rule_set_id, constitution);
CREATE INDEX IF NOT EXISTS idx_map3_const         ON map3(rule_set_id, constitution);
CREATE INDEX IF NOT EXISTS idx_entity_periods_entity ON entity_periods(entity_id);
CREATE INDEX IF NOT EXISTS idx_entity_periods_engagement ON entity_periods(engagement_id);
CREATE INDEX IF NOT EXISTS idx_trial_balances_entity ON trial_balances(entity_id);
CREATE INDEX IF NOT EXISTS idx_trial_balances_period ON trial_balances(entity_period_id);
-- DB-24: leading indexes for foreign-key / cascade child columns.
CREATE INDEX IF NOT EXISTS idx_mapped_tb_tb_row_id       ON mapped_tb(tb_row_id);
CREATE INDEX IF NOT EXISTS idx_mapped_tb_rule_set_id     ON mapped_tb(rule_set_id);
CREATE INDEX IF NOT EXISTS idx_mapped_tb_level_format_id ON mapped_tb(level_format_id);
CREATE INDEX IF NOT EXISTS idx_entity_periods_prev_tb    ON entity_periods(prev_tb_id);
CREATE INDEX IF NOT EXISTS idx_entity_periods_fin_period ON entity_periods(financial_period_id);
CREATE INDEX IF NOT EXISTS idx_mapping_rule_sets_entity  ON mapping_rule_sets(entity_id);

-- T-087 Branch Master: the branches of an Auditee with branches. Databases
-- created before this declaration got the table from electron/fsg/db/schema.js
-- without a foreign key (DB-05); the triggers below give them the same
-- guarantees: no branch for an Auditee that does not exist, and an Auditee's
-- branches go with it. created_at is ISO-8601 UTC like the rest of FSG (DB-22).
CREATE TABLE IF NOT EXISTS fsg_branches (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id  INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, name COLLATE NOCASE)
);
CREATE TRIGGER IF NOT EXISTS trg_fsg_branches_entity_insert
BEFORE INSERT ON fsg_branches
WHEN NOT EXISTS (SELECT 1 FROM entities WHERE id = NEW.entity_id)
BEGIN
    SELECT RAISE(ABORT, 'fsg_branches.entity_id does not reference an existing entity');
END;
CREATE TRIGGER IF NOT EXISTS trg_fsg_branches_entity_update
BEFORE UPDATE OF entity_id ON fsg_branches
WHEN NOT EXISTS (SELECT 1 FROM entities WHERE id = NEW.entity_id)
BEGIN
    SELECT RAISE(ABORT, 'fsg_branches.entity_id does not reference an existing entity');
END;
-- D5 (3 December 2026): "has branches" follows the branch list. The first branch sets it; deleting the last one clears it.
CREATE TRIGGER IF NOT EXISTS trg_fsg_branches_set_has_branches
AFTER INSERT ON fsg_branches
BEGIN
    UPDATE entities SET has_branches = 1 WHERE id = NEW.entity_id AND has_branches = 0;
END;
CREATE TRIGGER IF NOT EXISTS trg_fsg_branches_clear_has_branches
AFTER DELETE ON fsg_branches
WHEN NOT EXISTS (SELECT 1 FROM fsg_branches WHERE entity_id = OLD.entity_id)
 AND EXISTS (SELECT 1 FROM entities WHERE id = OLD.entity_id)
BEGIN
    UPDATE entities SET has_branches = 0 WHERE id = OLD.entity_id AND has_branches = 1;
END;
CREATE TRIGGER IF NOT EXISTS trg_entities_delete_fsg_branches
AFTER DELETE ON entities
BEGIN
    DELETE FROM fsg_branches WHERE entity_id = OLD.id;
END;

-- ── Category and Nature of Business are one thing ──────────────────────────
-- The client's Category (clients.industry: "Manufacturer", "Trader, Others: Hotel"...) is the one place it is entered. The Auditee's
-- business_type follows it: one standard category is that business type, two or more are "Mixed". A Category with none of
-- Manufacturer / Trader / Service Provider leaves business_type as it was. The triggers keep the two in step whichever code saves
-- the client, and give a new Auditee the business type of its client.
CREATE TRIGGER IF NOT EXISTS trg_entities_business_type_from_client
AFTER UPDATE OF industry ON clients
WHEN ((instr(lower(COALESCE(NEW.industry, '')), 'manufacturer') > 0) + (instr(lower(COALESCE(NEW.industry, '')), 'trader') > 0) + (instr(lower(COALESCE(NEW.industry, '')), 'service provider') > 0)) >= 1
BEGIN
    UPDATE entities SET business_type = IIF((((instr(lower(COALESCE(NEW.industry, '')), 'manufacturer') > 0) + (instr(lower(COALESCE(NEW.industry, '')), 'trader') > 0) + (instr(lower(COALESCE(NEW.industry, '')), 'service provider') > 0)) + (instr(lower(COALESCE(NEW.industry, '')), 'others:') > 0)) >= 2, 'Mixed', IIF(instr(lower(COALESCE(NEW.industry, '')), 'manufacturer') > 0, 'Manufacturer', IIF(instr(lower(COALESCE(NEW.industry, '')), 'trader') > 0, 'Trader', 'Service Provider')))
    WHERE client_id = NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS trg_entities_business_type_on_insert
AFTER INSERT ON entities
WHEN NEW.client_id IS NOT NULL
 AND (SELECT (instr(lower(COALESCE(c.industry, '')), 'manufacturer') > 0) + (instr(lower(COALESCE(c.industry, '')), 'trader') > 0) + (instr(lower(COALESCE(c.industry, '')), 'service provider') > 0) FROM clients c WHERE c.id = NEW.client_id) >= 1
BEGIN
    UPDATE entities SET business_type = (SELECT IIF((((instr(lower(COALESCE(c.industry, '')), 'manufacturer') > 0) + (instr(lower(COALESCE(c.industry, '')), 'trader') > 0) + (instr(lower(COALESCE(c.industry, '')), 'service provider') > 0)) + (instr(lower(COALESCE(c.industry, '')), 'others:') > 0)) >= 2, 'Mixed', IIF(instr(lower(COALESCE(c.industry, '')), 'manufacturer') > 0, 'Manufacturer', IIF(instr(lower(COALESCE(c.industry, '')), 'trader') > 0, 'Trader', 'Service Provider'))) FROM clients c WHERE c.id = NEW.client_id)
    WHERE id = NEW.id;
END;

-- ── Auditors and signatories ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS auditors (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id           INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    firm_name           TEXT,
    frn                 TEXT,
    name                TEXT NOT NULL,
    designation         TEXT,
    membership_number   TEXT NOT NULL,
    is_active           INTEGER DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at          TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    membership_category TEXT,
    pan                 TEXT
);
CREATE INDEX IF NOT EXISTS idx_auditors_entity ON auditors(entity_id);

CREATE TABLE IF NOT EXISTS signatories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id   INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    din         TEXT,
    designation TEXT,
    is_active   INTEGER DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at  TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    id_type     TEXT
);
CREATE INDEX IF NOT EXISTS idx_signatories_entity ON signatories(entity_id);

CREATE TABLE IF NOT EXISTS auditor_firms (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    firm_name  TEXT NOT NULL,
    frn        TEXT,
    is_active  INTEGER DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    pan        TEXT,
    address    TEXT,
    email      TEXT
);

CREATE TABLE IF NOT EXISTS global_signatories (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    firm_id             INTEGER REFERENCES auditor_firms(id) ON DELETE CASCADE,
    name                TEXT NOT NULL,
    din                 TEXT,
    designation         TEXT,
    membership_number   TEXT,
    is_active           INTEGER DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at          TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    address             TEXT,
    email               TEXT,
    membership_category TEXT
);
CREATE INDEX IF NOT EXISTS idx_global_signatories_firm ON global_signatories(firm_id);

-- ── Notes ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS note_details (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id      INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    note_num   INTEGER NOT NULL,
    note_title TEXT NOT NULL,
    data       TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (tb_id, note_num)
);

CREATE TABLE IF NOT EXISTS itr_details (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id      INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    data       TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (tb_id)
);

CREATE TABLE IF NOT EXISTS note_disclosures (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id      INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    note_num   INTEGER NOT NULL,
    note_title TEXT NOT NULL,
    text       TEXT NOT NULL DEFAULT '',
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (tb_id, note_num)
);

CREATE TABLE IF NOT EXISTS entity_note_disclosures (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id  INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    note_num   INTEGER NOT NULL,
    note_title TEXT NOT NULL,
    text       TEXT NOT NULL DEFAULT '',
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, note_num)
);

CREATE TABLE IF NOT EXISTS entity_note_details (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id  INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    note_num   INTEGER NOT NULL,
    note_title TEXT NOT NULL,
    data       TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, note_num)
);
CREATE INDEX IF NOT EXISTS idx_entity_note_details ON entity_note_details(entity_id);

CREATE TABLE IF NOT EXISTS remarks (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id      INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    scope      TEXT NOT NULL,
    scope_key  TEXT NOT NULL,
    remark     TEXT,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (tb_id, scope, scope_key)
);
CREATE INDEX IF NOT EXISTS idx_remarks_tb ON remarks(tb_id);

-- ── Depreciation ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS dep_schedules (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id      INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    data       TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (tb_id)
);

CREATE TABLE IF NOT EXISTS dep_it_schedules (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id      INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    data       TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (tb_id)
);

CREATE TABLE IF NOT EXISTS it_blocks_custom (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id      INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    major_category TEXT NOT NULL,
    block_name     TEXT NOT NULL,
    rate           REAL NOT NULL,
    created_at     TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, block_name)
);

CREATE TABLE IF NOT EXISTS dep_comp_schedules (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id      INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    data       TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (tb_id)
);

-- ── Manual previous-year figures, adjustments, face lines ──────────────────
CREATE TABLE IF NOT EXISTS manual_py_entries (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id            INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    note_num         INTEGER NOT NULL,
    particular_label TEXT NOT NULL DEFAULT '',
    py_amount        NUMERIC NOT NULL DEFAULT 0,
    is_custom        INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    note_title       TEXT NOT NULL DEFAULT '',
    UNIQUE (tb_id, note_num, particular_label)
);
CREATE INDEX IF NOT EXISTS idx_manual_py_entries_tb ON manual_py_entries(tb_id);

CREATE TABLE IF NOT EXISTS entity_manual_py_entries (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id        INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    note_num         INTEGER NOT NULL,
    particular_label TEXT NOT NULL DEFAULT '',
    py_amount        NUMERIC NOT NULL DEFAULT 0,
    is_custom        INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0, 1)),
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    note_title       TEXT NOT NULL DEFAULT '',
    UNIQUE (entity_id, note_num, particular_label)
);
CREATE INDEX IF NOT EXISTS idx_entity_manual_py_entries_entity ON entity_manual_py_entries(entity_id);

CREATE TABLE IF NOT EXISTS tb_adjustment_log (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id          INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    tb_row_id      INTEGER,
    ledger_name    TEXT,
    ledger_code    TEXT,
    old_adj_debit  NUMERIC,
    old_adj_credit NUMERIC,
    new_adj_debit  NUMERIC,
    new_adj_credit NUMERIC,
    closing_before NUMERIC,
    closing_after  NUMERIC,
    changed_at     TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    -- DB-05: VERA user id behind the change (NULL for rows written before it
    -- was recorded). Added to installed databases by electron/fsg/db/schema.js.
    changed_by     TEXT
);
CREATE INDEX IF NOT EXISTS idx_tb_adjustment_log_tb ON tb_adjustment_log(tb_id);
CREATE INDEX IF NOT EXISTS idx_tb_adjustment_log_tb_row ON tb_adjustment_log(tb_row_id);

CREATE TABLE IF NOT EXISTS manual_face_lines (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id      INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    section    TEXT NOT NULL,
    label      TEXT NOT NULL DEFAULT '',
    cy_amount  NUMERIC NOT NULL DEFAULT 0,
    py_amount  NUMERIC NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_manual_face_lines_tb ON manual_face_lines(tb_id, section);

-- ── Learned ledger rules (entity-scoped, survive TB deletion) ──────────────
CREATE TABLE IF NOT EXISTS learned_ledger_rules (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id          INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    ledger_name_key    TEXT NOT NULL,
    ledger_name        TEXT NOT NULL DEFAULT '',
    mapping1_resultant TEXT,
    mapping2_resultant TEXT,
    mapping3_resultant TEXT,
    level4_value       TEXT,
    level5_value       TEXT,
    level6_value       TEXT,
    level7_value       TEXT,
    alie               TEXT,
    updated_at         TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    source_branch_name TEXT,
    UNIQUE (entity_id, ledger_name_key)
);
CREATE INDEX IF NOT EXISTS idx_learned_ledger_rules_entity ON learned_ledger_rules(entity_id);

-- ── Per Auditee-FY documents ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS form_3cd (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id            INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    entity_period_id     INTEGER NOT NULL REFERENCES entity_periods(id) ON DELETE CASCADE,
    cy_turnover          REAL,
    cy_gross_profit      REAL,
    cy_net_profit        REAL,
    cy_stock_in_trade    REAL,
    cy_material_consumed REAL,
    cy_finished_goods    REAL,
    py_turnover          REAL,
    py_gross_profit      REAL,
    py_net_profit        REAL,
    py_stock_in_trade    REAL,
    py_material_consumed REAL,
    py_finished_goods    REAL,
    updated_at           TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, entity_period_id)
);
CREATE INDEX IF NOT EXISTS idx_form_3cd_entity_period ON form_3cd(entity_period_id);

CREATE TABLE IF NOT EXISTS ppe_ledgers (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id        INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    entity_period_id INTEGER NOT NULL REFERENCES entity_periods(id) ON DELETE CASCADE,
    ledger_name      TEXT NOT NULL,
    ledger_group     TEXT,
    opening_balance  REAL DEFAULT 0,
    additions_debit  REAL DEFAULT 0,
    credits          REAL DEFAULT 0,
    closing_balance  REAL DEFAULT 0,
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, entity_period_id, ledger_name)
);
CREATE INDEX IF NOT EXISTS idx_ppe_ledgers_entity_period ON ppe_ledgers(entity_period_id);
CREATE INDEX IF NOT EXISTS idx_ppe_ledgers_group ON ppe_ledgers(ledger_group);

CREATE TABLE IF NOT EXISTS ratio_gp_selection (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id        INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    entity_period_id INTEGER NOT NULL REFERENCES entity_periods(id) ON DELETE CASCADE,
    data             TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, entity_period_id)
);
CREATE INDEX IF NOT EXISTS idx_ratio_gp_selection_entity_period ON ratio_gp_selection(entity_period_id);

CREATE TABLE IF NOT EXISTS general_notes (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id        INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    entity_period_id INTEGER NOT NULL REFERENCES entity_periods(id) ON DELETE CASCADE,
    segments         TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(segments)),
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, entity_period_id)
);
CREATE INDEX IF NOT EXISTS idx_general_notes_entity_period ON general_notes(entity_period_id);

CREATE TABLE IF NOT EXISTS deferred_tax_computations (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id        INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    entity_period_id INTEGER NOT NULL REFERENCES entity_periods(id) ON DELETE CASCADE,
    data             TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, entity_period_id)
);
CREATE INDEX IF NOT EXISTS idx_deferred_tax_computations_entity_period ON deferred_tax_computations(entity_period_id);

CREATE TABLE IF NOT EXISTS tax_computations (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id        INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    entity_period_id INTEGER NOT NULL REFERENCES entity_periods(id) ON DELETE CASCADE,
    data             TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, entity_period_id)
);
CREATE INDEX IF NOT EXISTS idx_tax_computations_entity_period ON tax_computations(entity_period_id);

-- Related Parties (General Notes > Related Parties): one JSON document per
-- (entity, financial year): the ledgers marked as related parties, the
-- voucher-type summary captured from Ledger Analysis, and the CA's worksheet
-- (party relationships, adjustments and their basis) sent to the RP note.
CREATE TABLE IF NOT EXISTS related_party_workings (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id        INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    entity_period_id INTEGER NOT NULL REFERENCES entity_periods(id) ON DELETE CASCADE,
    data             TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, entity_period_id)
);
CREATE INDEX IF NOT EXISTS idx_related_party_workings_entity_period ON related_party_workings(entity_period_id);

CREATE TABLE IF NOT EXISTS cash_flow_entries (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_id        INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    entity_period_id INTEGER NOT NULL REFERENCES entity_periods(id) ON DELETE CASCADE,
    data             TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
    updated_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (entity_id, entity_period_id)
);
CREATE INDEX IF NOT EXISTS idx_cash_flow_entries_entity_period ON cash_flow_entries(entity_period_id);

-- ── T-088 phase 3: Year-End Adjustment Entries (AJE) ─────────────────────────
-- A posted entry feeds tb_rows.adj_debit / adj_credit (and tb_adjustment_log) exactly as mappedTB:setAdjustment does; see
-- electron/fsg/ipc/aje.js and docs/proposals/aje-storage-proposal.md. Additive: empty on an existing database.
CREATE TABLE IF NOT EXISTS tb_aje (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id            INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    seq              INTEGER NOT NULL,
    aje_no           TEXT    NOT NULL,
    aje_date         TEXT,
    narration        TEXT    NOT NULL DEFAULT '',
    reason           TEXT CHECK (reason IS NULL OR reason IN
                       ('Accrual','Prepayment','Provision','Depreciation','Reclass','Error correction','Reversal')),
    status           TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','reversed')),
    reverses_aje_id  INTEGER REFERENCES tb_aje(id),
    reversal_aje_id  INTEGER REFERENCES tb_aje(id),
    attachment_name  TEXT,
    attachment_path  TEXT,
    created_by       TEXT,
    created_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    passed_by        TEXT,
    passed_at        TEXT,
    reversed_by      TEXT,
    reversed_at      TEXT,
    UNIQUE (tb_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_tb_aje_tb ON tb_aje(tb_id);

CREATE TABLE IF NOT EXISTS tb_aje_lines (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    aje_id      INTEGER NOT NULL REFERENCES tb_aje(id) ON DELETE CASCADE,
    line_no     INTEGER NOT NULL,
    side        TEXT    NOT NULL CHECK (side IN ('dr','cr')),
    tb_row_id   INTEGER NOT NULL REFERENCES tb_rows(id) ON DELETE CASCADE,
    ledger_name TEXT,
    ledger_code TEXT,
    amount      NUMERIC NOT NULL CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS idx_tb_aje_lines_aje ON tb_aje_lines(aje_id);
CREATE INDEX IF NOT EXISTS idx_tb_aje_lines_row ON tb_aje_lines(tb_row_id);

-- T-141 batch B: a deleted adjustment entry (a draft, or its Trial Balance) takes its Evidence Vault links with it, in
-- every assignment (place id "<engagementId>:<tb_aje.id>"); the Vault files stay.
CREATE TRIGGER IF NOT EXISTS tb_aje_remove_evidence_links
AFTER DELETE ON tb_aje
BEGIN
    DELETE FROM evidence_file_links WHERE place_kind = 'fs-adjustment' AND place_id LIKE '%:' || OLD.id;
END;
