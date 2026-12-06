-- SQLite Schema Migration - Engagement records and IFC tables
-- DB-29: engagement business data formerly held in renderer localStorage.
-- IFC (internal financial controls) clause library, control responses and report content used by
-- src/hooks/useIFCClauseLibrary.ts, useIFCControlResponses.ts and useIFCReportContent.ts.
-- JSON columns hold JSON text; the IPC layer stringifies arrays/objects on write and the hooks parse on read.
-- Booleans are stored as INTEGER 0/1.

PRAGMA foreign_keys = ON;

-- ============================================================================
-- ENGAGEMENT RECORDS (generic per-engagement JSON documents)
-- record_type values used by the renderer:
--   acceptance_checklist        record_key ''
--   independence_declaration    record_key = declaring user's user_id (one declaration per person)
--   confidentiality_declaration record_key = declaring user's user_id (one declaration per person)
--   procedure_assignments       record_key ''
--   template_synced             record_key = audit program id
--   engagement_letter_draft     record_key ''
-- created_by / updated_by are set by the main process.
-- ============================================================================
CREATE TABLE IF NOT EXISTS engagement_records (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL REFERENCES engagements(id) ON DELETE CASCADE,
    record_type TEXT NOT NULL,
    record_key TEXT NOT NULL DEFAULT '',
    user_id TEXT,
    content_json TEXT NOT NULL DEFAULT '{}',
    created_by TEXT,
    updated_by TEXT,
    created_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE(engagement_id, record_type, record_key)
);

CREATE INDEX IF NOT EXISTS idx_engagement_records_engagement_id ON engagement_records(engagement_id);
CREATE INDEX IF NOT EXISTS idx_engagement_records_type ON engagement_records(engagement_id, record_type);

-- ============================================================================
-- IFC CLAUSE LIBRARY (global; manager and above may write)
-- ============================================================================
CREATE TABLE IF NOT EXISTS ifc_clause_library (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    clause_id TEXT NOT NULL UNIQUE,
    clause_title TEXT NOT NULL,
    clause_description TEXT,
    parent_clause_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    category TEXT,
    control_objective TEXT,
    key_controls TEXT NOT NULL DEFAULT '[]',          -- JSON array
    testing_procedures TEXT NOT NULL DEFAULT '[]',    -- JSON array
    positive_wording TEXT,
    negative_wording TEXT,
    qualified_wording TEXT,
    limitation_wording TEXT,
    evidence_checklist TEXT NOT NULL DEFAULT '[]',    -- JSON array
    red_flags TEXT NOT NULL DEFAULT '[]',             -- JSON array
    reviewer_prompts TEXT NOT NULL DEFAULT '[]',      -- JSON array
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_ifc_clause_library_active_sort ON ifc_clause_library(is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_ifc_clause_library_parent ON ifc_clause_library(parent_clause_id);

-- ============================================================================
-- IFC CONTROL RESPONSES (engagement-scoped; one response per clause per engagement)
-- ============================================================================
CREATE TABLE IF NOT EXISTS ifc_control_responses (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL REFERENCES engagements(id) ON DELETE CASCADE,
    clause_id TEXT NOT NULL,
    is_applicable INTEGER NOT NULL DEFAULT 1 CHECK (is_applicable IN (0, 1)),
    na_reason TEXT,
    design_effectiveness TEXT,
    operating_effectiveness TEXT,
    control_deficiencies TEXT NOT NULL DEFAULT '[]',  -- JSON array
    compensating_controls TEXT,
    testing_results TEXT,
    conclusion_text TEXT,
    exceptions_text TEXT,
    working_paper_refs TEXT NOT NULL DEFAULT '[]',    -- JSON array
    management_response_captured INTEGER NOT NULL DEFAULT 0 CHECK (management_response_captured IN (0, 1)),
    management_response TEXT,
    status TEXT NOT NULL DEFAULT 'not_started',
    prepared_by TEXT,
    prepared_at TEXT,
    reviewed_by TEXT,
    reviewed_at TEXT,
    approved_by TEXT,
    approved_at TEXT,
    version_number INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE(engagement_id, clause_id)
);

CREATE INDEX IF NOT EXISTS idx_ifc_control_responses_engagement_id ON ifc_control_responses(engagement_id);

-- ============================================================================
-- IFC REPORT CONTENT (engagement-scoped; one report per engagement)
-- ============================================================================
CREATE TABLE IF NOT EXISTS ifc_report_content (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL UNIQUE REFERENCES engagements(id) ON DELETE CASCADE,
    opinion_type TEXT NOT NULL DEFAULT 'unmodified',
    opinion_paragraph TEXT,
    basis_for_opinion TEXT,
    management_responsibility_section TEXT,
    auditor_responsibility_section TEXT,
    ifc_meaning_section TEXT,
    inherent_limitations_section TEXT,
    has_material_weaknesses INTEGER NOT NULL DEFAULT 0 CHECK (has_material_weaknesses IN (0, 1)),
    material_weaknesses TEXT NOT NULL DEFAULT '[]',        -- JSON array
    has_significant_deficiencies INTEGER NOT NULL DEFAULT 0 CHECK (has_significant_deficiencies IN (0, 1)),
    significant_deficiencies TEXT NOT NULL DEFAULT '[]',   -- JSON array
    additional_sections TEXT NOT NULL DEFAULT '[]',        -- JSON array
    report_status TEXT NOT NULL DEFAULT 'draft',
    version_number INTEGER NOT NULL DEFAULT 1,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_ifc_report_content_engagement_id ON ifc_report_content(engagement_id);

-- ============================================================================
-- T-141 batch A: a deleted review note, risk, materiality record, compliance record or misstatement takes its
-- Evidence Vault links (evidence_file_links, written by electron/evidence-links.cjs) with it; the Vault files stay.
-- Kept here, after every table they name (02_audit_workflow_tables.sql and engagement_records above).
-- ============================================================================
CREATE TRIGGER IF NOT EXISTS review_notes_remove_evidence_links
AFTER DELETE ON review_notes
BEGIN
    DELETE FROM evidence_file_links WHERE place_kind = 'review-note' AND place_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS risks_remove_evidence_links
AFTER DELETE ON risks
BEGIN
    DELETE FROM evidence_file_links WHERE place_kind = 'audit-risk' AND place_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS materiality_risk_assessment_remove_evidence_links
AFTER DELETE ON materiality_risk_assessment
BEGIN
    DELETE FROM evidence_file_links WHERE place_kind = 'materiality' AND place_id = OLD.id;
END;

-- A compliance check's place is "<compliance_applicability.id>:<check>".
CREATE TRIGGER IF NOT EXISTS compliance_applicability_remove_evidence_links
AFTER DELETE ON compliance_applicability
BEGIN
    DELETE FROM evidence_file_links WHERE place_kind = 'compliance-item' AND substr(place_id, 1, length(OLD.id) + 1) = OLD.id || ':';
END;

CREATE TRIGGER IF NOT EXISTS misstatements_remove_evidence_links
AFTER DELETE ON engagement_records
WHEN OLD.record_type = 'misstatement'
BEGIN
    DELETE FROM evidence_file_links WHERE place_kind = 'misstatement' AND place_id = OLD.id;
END;
