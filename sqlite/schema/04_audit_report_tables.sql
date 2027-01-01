-- SQLite Schema Migration - Audit Report Tables
-- Generated: 2026-01-20

-- ============================================================================
-- AUDIT REPORT TABLES
-- ============================================================================

-- Audit Report Setup
CREATE TABLE IF NOT EXISTS audit_report_setup (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL UNIQUE,
    company_type TEXT,
    company_cin TEXT,
    registered_office TEXT,
    nature_of_business TEXT,
    is_standalone INTEGER DEFAULT 1,
    accounting_framework TEXT DEFAULT 'AS',
    is_listed_company INTEGER DEFAULT 0,
    is_public_company INTEGER DEFAULT 0,
    is_public_unlisted_company INTEGER DEFAULT 0,
    is_private_company INTEGER DEFAULT 0,
    is_private_exceeding_threshold INTEGER DEFAULT 0,
    is_private_non_exceeding_threshold INTEGER DEFAULT 0,
    is_small_company INTEGER DEFAULT 0,
    is_opc INTEGER DEFAULT 0,
    private_turnover_above_50cr INTEGER DEFAULT 0,
    private_borrowing_above_25cr INTEGER DEFAULT 0,
    ifc_applicable INTEGER DEFAULT 1,
    caro_applicable_status TEXT DEFAULT 'pending',
    caro_exclusion_reason TEXT,
    caro_annexure_letter TEXT DEFAULT 'A',
    ifc_annexure_letter TEXT DEFAULT 'B',
    company_profit_or_loss TEXT,
    cash_flow_required INTEGER DEFAULT 1,
    has_branch_auditors INTEGER DEFAULT 0,
    branch_locations TEXT,
    has_predecessor_auditor INTEGER DEFAULT 0,
    predecessor_auditor_name TEXT,
    predecessor_report_date TEXT,
    has_subsidiaries INTEGER DEFAULT 0,
    paid_up_capital REAL DEFAULT 0,
    reserves_surplus REAL DEFAULT 0,
    borrowings_amount REAL DEFAULT 0,
    signing_partner_id TEXT,
    report_date TEXT,
    report_city TEXT,
    udin TEXT,
    setup_completed INTEGER DEFAULT 0,
    report_status TEXT DEFAULT 'draft',
    locked INTEGER DEFAULT 0,
    locked_at TEXT,
    locked_by TEXT,
    unlock_reason TEXT,
    unlocked_at TEXT,
    unlocked_by TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE,
    FOREIGN KEY (signing_partner_id) REFERENCES partners(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_report_setup_engagement_id ON audit_report_setup(engagement_id);

-- Audit Report Main Content
CREATE TABLE IF NOT EXISTS audit_report_main_content (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL UNIQUE,
    opinion_type TEXT NOT NULL DEFAULT 'unqualified',
    basis_for_opinion TEXT,
    basis_for_opinion_is_example INTEGER DEFAULT 0,
    qualification_details TEXT,
    has_emphasis_of_matter INTEGER DEFAULT 0,
    emphasis_of_matter_items TEXT DEFAULT '[]', -- JSON array
    has_other_matter INTEGER DEFAULT 0,
    other_matter_items TEXT DEFAULT '[]', -- JSON array
    has_going_concern_uncertainty INTEGER DEFAULT 0,
    going_concern_details TEXT,
    going_concern_note_ref TEXT,
    include_kam INTEGER DEFAULT 0,
    is_finalized INTEGER DEFAULT 0,
    finalized_at TEXT,
    finalized_by TEXT,
    version_number INTEGER DEFAULT 1,
    board_report_status TEXT,
    board_report_misstatement_details TEXT,
    firm_name TEXT,
    firm_registration_no TEXT,
    partner_name TEXT,
    membership_no TEXT,
    
    -- Companies Act 2013 Section 143(3) clauses
    clause_143_3_a_status TEXT,
    clause_143_3_a_details TEXT,
    clause_143_3_b_audit_trail_status TEXT,
    clause_143_3_b_audit_trail_details TEXT,
    clause_143_3_b_server_outside_india INTEGER,
    clause_143_3_c_branch_returns TEXT,
    clause_143_3_e_going_concern_impact TEXT,
    clause_143_3_f_directors_disqualified INTEGER,
    clause_143_3_f_disqualified_details TEXT,
    clause_143_3_g_qualification_impact TEXT,
    clause_143_3_h_remuneration_status TEXT,
    clause_143_3_h_details TEXT,
    clause_143_3_i_ifc_qualification TEXT,
    
    -- Rule 11 clauses
    rule_11_a_pending_litigations TEXT,
    rule_11_a_note_ref TEXT,
    rule_11_b_long_term_contracts TEXT,
    rule_11_b_note_ref TEXT,
    rule_11_c_iepf_status TEXT,
    rule_11_c_delay_amount REAL,
    rule_11_c_delay_details TEXT,
    rule_11_e_dividend_status TEXT,
    rule_11_e_dividend_note_ref TEXT,
    rule_11_e_dividend_details TEXT,
    rule_11_e_interim_dividend_paid INTEGER,
    rule_11_e_interim_dividend_declared_not_paid INTEGER,
    rule_11_e_final_dividend_previous_year INTEGER,
    rule_11_e_final_dividend_proposed INTEGER,
    rule_11_f_audit_trail_status TEXT,
    rule_11_f_audit_trail_details TEXT,
    rule_11_g_funds_advanced_status TEXT,
    rule_11_g_funds_advanced_details TEXT,
    
    created_by TEXT NOT NULL,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_audit_report_main_content_engagement_id ON audit_report_main_content(engagement_id);

-- Audit Report Documents
CREATE TABLE IF NOT EXISTS audit_report_documents (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL,
    section_name TEXT NOT NULL,
    section_title TEXT,
    content_json TEXT DEFAULT '{}', -- JSON object
    content_html TEXT,
    version_number INTEGER DEFAULT 1,
    changed_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE,
    FOREIGN KEY (changed_by) REFERENCES profiles(user_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_report_documents_engagement_id ON audit_report_documents(engagement_id);
CREATE INDEX IF NOT EXISTS idx_audit_report_documents_section_name ON audit_report_documents(section_name);

-- Key Audit Matters
CREATE TABLE IF NOT EXISTS key_audit_matters (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    audit_response TEXT NOT NULL,
    sort_order INTEGER DEFAULT 0,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_key_audit_matters_engagement_id ON key_audit_matters(engagement_id);

-- CARO Clause Library
CREATE TABLE IF NOT EXISTS caro_clause_library (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    clause_id TEXT NOT NULL UNIQUE,
    clause_title TEXT NOT NULL,
    positive_wording TEXT,
    negative_wording TEXT,
    na_wording TEXT,
    questions TEXT, -- JSON array
    applicability_conditions TEXT, -- JSON object
    evidence_checklist TEXT, -- JSON array
    reviewer_prompts TEXT, -- JSON array
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_caro_clause_library_clause_id ON caro_clause_library(clause_id);

-- CARO Clause Responses
CREATE TABLE IF NOT EXISTS caro_clause_responses (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL,
    clause_id TEXT NOT NULL,
    is_applicable INTEGER,
    conclusion_text TEXT,
    answers TEXT, -- JSON object
    table_data TEXT, -- JSON object
    status TEXT DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'completed')),
    prepared_by TEXT,
    prepared_at TEXT,
    reviewed_by TEXT,
    reviewed_at TEXT,
    approved_by TEXT,
    approved_at TEXT,
    version_number INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE,
    UNIQUE(engagement_id, clause_id)
);

CREATE INDEX IF NOT EXISTS idx_caro_clause_responses_engagement_id ON caro_clause_responses(engagement_id);
CREATE INDEX IF NOT EXISTS idx_caro_clause_responses_clause_id ON caro_clause_responses(clause_id);

-- CARO Reporting Tool (public/caro/caro-tool.html): one row per engagement with the tool's answers, blanks, tables and
-- notes as JSON. Separate from caro_clause_responses, which holds the questionnaire the audit report is built from.
CREATE TABLE IF NOT EXISTS caro_tool_workspaces (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL DEFAULT '{}', -- JSON object
    state_version INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    updated_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE
);

-- CARO Standard Answers
CREATE TABLE IF NOT EXISTS caro_standard_answers (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    clause_id TEXT NOT NULL UNIQUE,
    positive_wording TEXT,
    negative_wording TEXT,
    na_wording TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_caro_standard_answers_clause_id ON caro_standard_answers(clause_id);

-- T-132: a CA's own CARO answers, kept for one user or for one auditee (client). VERA supplies no wording.
CREATE TABLE IF NOT EXISTS caro_default_answers (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    scope TEXT NOT NULL CHECK (scope IN ('user', 'client')),
    owner_id TEXT NOT NULL, -- profiles.user_id for 'user', clients.id for 'client'
    row_id TEXT NOT NULL,   -- e.g. 3(i)(a)(A)
    usual_answer TEXT CHECK (usual_answer IS NULL OR usual_answer IN ('yes', 'no', 'na')),
    yes_text TEXT,
    no_text TEXT,
    na_text TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE(scope, owner_id, row_id)
);

-- ============================================================================
-- TRIGGERS
-- ============================================================================

CREATE TRIGGER IF NOT EXISTS update_audit_report_setup_timestamp
AFTER UPDATE ON audit_report_setup
BEGIN
    UPDATE audit_report_setup SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_audit_report_main_content_timestamp
AFTER UPDATE ON audit_report_main_content
BEGIN
    UPDATE audit_report_main_content SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_audit_report_documents_timestamp
AFTER UPDATE ON audit_report_documents
BEGIN
    UPDATE audit_report_documents SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_key_audit_matters_timestamp
AFTER UPDATE ON key_audit_matters
BEGIN
    UPDATE key_audit_matters SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_caro_clause_library_timestamp
AFTER UPDATE ON caro_clause_library
BEGIN
    UPDATE caro_clause_library SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_caro_clause_responses_timestamp
AFTER UPDATE ON caro_clause_responses
BEGIN
    UPDATE caro_clause_responses SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

-- T-141: a deleted CARO answer (or the engagement it belongs to) takes its working-paper links with it; the Vault files stay.
CREATE TRIGGER IF NOT EXISTS caro_clause_responses_remove_evidence_links
AFTER DELETE ON caro_clause_responses
BEGIN
    DELETE FROM evidence_file_links WHERE place_kind = 'caro-clause' AND place_id = OLD.id;
END;

-- T-141 batch B: a deleted key audit matter (or the engagement it belongs to) takes its links with it; the Vault files stay.
CREATE TRIGGER IF NOT EXISTS key_audit_matters_remove_evidence_links
AFTER DELETE ON key_audit_matters
BEGIN
    DELETE FROM evidence_file_links WHERE place_kind = 'key-audit-matter' AND place_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS update_caro_tool_workspaces_timestamp
AFTER UPDATE ON caro_tool_workspaces
BEGIN
    UPDATE caro_tool_workspaces SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_caro_standard_answers_timestamp
AFTER UPDATE ON caro_standard_answers
BEGIN
    UPDATE caro_standard_answers SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
