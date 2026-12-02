-- SQLite Schema Migration - Trial Balance Tables
-- Generated: 2026-01-20

-- ============================================================================
-- TRIAL BALANCE TABLES
-- ============================================================================

-- Trial Balance Lines (v1 - Schedule III focused)
CREATE TABLE IF NOT EXISTS trial_balance_lines (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL,
    account_code TEXT NOT NULL,
    account_name TEXT NOT NULL,
    opening_balance REAL NOT NULL DEFAULT 0,
    debit REAL NOT NULL DEFAULT 0,
    credit REAL NOT NULL DEFAULT 0,
    closing_balance REAL NOT NULL DEFAULT 0,
    fs_area TEXT,
    aile TEXT,
    face_group TEXT,
    note_group TEXT,
    sub_note TEXT,
    level4_group TEXT,
    level5_detail TEXT,
    ledger_primary_group TEXT,
    ledger_parent TEXT,
    period_type TEXT DEFAULT 'current',
    version INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_trial_balance_lines_engagement_id ON trial_balance_lines(engagement_id);
CREATE INDEX IF NOT EXISTS idx_trial_balance_lines_account_code ON trial_balance_lines(account_code);
CREATE INDEX IF NOT EXISTS idx_trial_balance_lines_aile ON trial_balance_lines(aile);

-- ============================================================================
-- TRIGGERS
-- ============================================================================

CREATE TRIGGER IF NOT EXISTS update_trial_balance_lines_timestamp
AFTER UPDATE ON trial_balance_lines
BEGIN
    UPDATE trial_balance_lines SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
