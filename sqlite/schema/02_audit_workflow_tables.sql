
-- Evidence Files
CREATE TABLE IF NOT EXISTS evidence_files (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT,
    name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_type TEXT NOT NULL,
    mime_type TEXT,
    file_size INTEGER NOT NULL,
    linked_procedure TEXT,
    workpaper_ref TEXT,
    approval_stage TEXT NOT NULL DEFAULT 'draft',
    uploaded_by TEXT NOT NULL,
    prepared_by TEXT,
    prepared_at TEXT,
    reviewed_by TEXT,
    reviewed_at TEXT,
    approved_by TEXT,
    approved_at TEXT,
    locked INTEGER NOT NULL DEFAULT 0,
    locked_by TEXT,
    locked_at TEXT,
    unlocked_by TEXT,
    unlocked_at TEXT,
    unlock_reason TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE,
    FOREIGN KEY (uploaded_by) REFERENCES profiles(user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_evidence_files_engagement_id ON evidence_files(engagement_id);
CREATE INDEX IF NOT EXISTS idx_evidence_files_uploaded_by ON evidence_files(uploaded_by);

-- Evidence Vault file links (T-141). One row per Vault file used at one place of a module. Written only by
-- electron/evidence-links.cjs (read-only through the general query channel). Audit Execution keeps
-- audit_program_attachments and Tax Audit keeps tax_audit_clause_evidence; every other module links here.
-- RESTRICT: a Vault file in use cannot be deleted except by the service, which removes its links first.
CREATE TABLE IF NOT EXISTS evidence_file_links (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL,
    evidence_file_id TEXT NOT NULL,
    place_kind TEXT NOT NULL,
    place_id TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE,
    FOREIGN KEY (evidence_file_id) REFERENCES evidence_files(id) ON DELETE RESTRICT,
    FOREIGN KEY (created_by) REFERENCES profiles(user_id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_evidence_file_links_file_place ON evidence_file_links(evidence_file_id, place_kind, place_id);
CREATE INDEX IF NOT EXISTS idx_evidence_file_links_place ON evidence_file_links(place_kind, place_id);
CREATE INDEX IF NOT EXISTS idx_evidence_file_links_engagement_id ON evidence_file_links(engagement_id);

-- Risks
CREATE TABLE IF NOT EXISTS risks (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL,
    risk_area TEXT NOT NULL,
    description TEXT NOT NULL,
    risk_type TEXT NOT NULL DEFAULT 'significant',
    inherent_risk TEXT NOT NULL DEFAULT 'medium',
    control_risk TEXT NOT NULL DEFAULT 'medium',
    combined_risk TEXT NOT NULL DEFAULT 'medium',
    key_controls TEXT,
    audit_response TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'mitigated', 'closed')),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_risks_engagement_id ON risks(engagement_id);

-- Review Notes
CREATE TABLE IF NOT EXISTS review_notes (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL,
    procedure_id TEXT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'responded', 'resolved')),
    priority TEXT NOT NULL DEFAULT 'medium',
    response TEXT,
    assigned_to TEXT,
    resolved_by TEXT,
    resolved_at TEXT,
    approval_stage TEXT NOT NULL DEFAULT 'draft',
    locked INTEGER NOT NULL DEFAULT 0,
    unlock_reason TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_to) REFERENCES profiles(user_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_review_notes_engagement_id ON review_notes(engagement_id);
CREATE INDEX IF NOT EXISTS idx_review_notes_procedure_id ON review_notes(procedure_id);

-- Compliance Applicability
CREATE TABLE IF NOT EXISTS compliance_applicability (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL UNIQUE,
    inputs TEXT NOT NULL DEFAULT '{}', -- JSON object
    results TEXT NOT NULL DEFAULT '[]', -- JSON array
    reasons TEXT NOT NULL DEFAULT '[]', -- JSON array
    created_by TEXT,
    updated_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_compliance_applicability_engagement ON compliance_applicability(engagement_id);

-- Materiality Risk Assessment
CREATE TABLE IF NOT EXISTS materiality_risk_assessment (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    engagement_id TEXT NOT NULL UNIQUE,
    risk_state TEXT NOT NULL DEFAULT '{}', -- JSON object
    materiality_state TEXT NOT NULL DEFAULT '{}', -- JSON object
    created_by TEXT,
    updated_by TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (engagement_id) REFERENCES engagements(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_materiality_risk_assessment_engagement ON materiality_risk_assessment(engagement_id);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL,
    link TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (user_id) REFERENCES profiles(user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON notifications(is_read);

CREATE TRIGGER IF NOT EXISTS update_evidence_files_timestamp
AFTER UPDATE ON evidence_files
BEGIN
    UPDATE evidence_files SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_risks_timestamp
AFTER UPDATE ON risks
BEGIN
    UPDATE risks SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_review_notes_timestamp
AFTER UPDATE ON review_notes
BEGIN
    UPDATE review_notes SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_compliance_applicability_timestamp
AFTER UPDATE ON compliance_applicability
BEGIN
    UPDATE compliance_applicability SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_materiality_risk_assessment_timestamp
AFTER UPDATE ON materiality_risk_assessment
BEGIN
    UPDATE materiality_risk_assessment SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
