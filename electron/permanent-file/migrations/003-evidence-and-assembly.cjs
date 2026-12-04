'use strict';

// Migration 003 (PAF step 1.5): version-specific evidence, legacy link
// reconciliation, assembly protection and version retention triggers.
// Every existing document-level engagement link is mirrored as one `unresolved`
// legacy row; none becomes evidence on its own (OD-07). Existing rows of the
// five Permanent File tables are not changed; the runner proves that.
module.exports = {
  version: 3,
  name: 'evidence-legacy-links-assembly',
  statements: [
    'CREATE UNIQUE INDEX ux_pf_documents_id_client ON permanent_file_documents(id, client_id)',
    'CREATE UNIQUE INDEX ux_pf_versions_id_document ON permanent_file_versions(id, document_id)',
    'CREATE UNIQUE INDEX IF NOT EXISTS ux_engagements_id_client ON engagements(id, client_id)',

    // Finalisation is a Permanent File assembly record only (OD-03): it freezes
    // this file's evidence for the engagement and nothing else in the application.
    `CREATE TABLE paf_engagement_assembly (
       engagement_id TEXT PRIMARY KEY, client_id TEXT NOT NULL,
       report_date TEXT, group_report_date TEXT, assembly_due TEXT,
       assembled_on TEXT, assembled_by TEXT, recorded_by TEXT NOT NULL, recorded_at TEXT NOT NULL,
       CHECK (assembled_on IS NULL OR (report_date IS NOT NULL AND assembled_on >= report_date AND assembled_by IS NOT NULL)),
       FOREIGN KEY (engagement_id, client_id) REFERENCES engagements(id, client_id))`,
    "CREATE TRIGGER paf_assembly_fixed BEFORE UPDATE ON paf_engagement_assembly WHEN OLD.assembled_on IS NOT NULL BEGIN SELECT RAISE(ABORT,'an assembled file cannot be reopened'); END",
    "CREATE TRIGGER paf_assembly_no_delete BEFORE DELETE ON paf_engagement_assembly BEGIN SELECT RAISE(ABORT,'assembly records are retained'); END",

    `CREATE TABLE paf_engagement_evidence (
       id TEXT PRIMARY KEY, client_id TEXT NOT NULL, engagement_id TEXT NOT NULL,
       document_id TEXT, version_id TEXT, revision_id TEXT,
       status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','superseded','unlinked')),
       supersedes_id TEXT REFERENCES paf_engagement_evidence(id),
       after_assembly INTEGER NOT NULL DEFAULT 0 CHECK (after_assembly IN (0,1)),
       reason TEXT, linked_by TEXT NOT NULL, linked_at TEXT NOT NULL,
       CHECK ((version_id IS NOT NULL AND document_id IS NOT NULL AND revision_id IS NULL)
           OR (version_id IS NULL AND document_id IS NULL AND revision_id IS NOT NULL)),
       CHECK (after_assembly = 0 OR reason IS NOT NULL),
       FOREIGN KEY (engagement_id, client_id) REFERENCES engagements(id, client_id),
       FOREIGN KEY (document_id, client_id) REFERENCES permanent_file_documents(id, client_id),
       FOREIGN KEY (version_id, document_id) REFERENCES permanent_file_versions(id, document_id),
       FOREIGN KEY (revision_id, client_id) REFERENCES paf_record_revisions(id, client_id))`,
    "CREATE UNIQUE INDEX ux_paf_evidence_version ON paf_engagement_evidence(engagement_id, version_id) WHERE status = 'active' AND version_id IS NOT NULL AND after_assembly = 0",
    "CREATE UNIQUE INDEX ux_paf_evidence_revision ON paf_engagement_evidence(engagement_id, revision_id) WHERE status = 'active' AND revision_id IS NOT NULL AND after_assembly = 0",
    'CREATE INDEX ix_paf_evidence_engagement ON paf_engagement_evidence(engagement_id)',
    'CREATE INDEX ix_paf_evidence_version ON paf_engagement_evidence(version_id)',
    // Once assembled, nothing already recorded changes and nothing is added except as a flagged amendment.
    `CREATE TRIGGER paf_evidence_locked BEFORE UPDATE ON paf_engagement_evidence
       WHEN EXISTS (SELECT 1 FROM paf_engagement_assembly a WHERE a.engagement_id = OLD.engagement_id AND a.assembled_on IS NOT NULL)
       BEGIN SELECT RAISE(ABORT,'evidence of an assembled file cannot be changed; add an amendment'); END`,
    `CREATE TRIGGER paf_evidence_insert_locked BEFORE INSERT ON paf_engagement_evidence
       WHEN NEW.after_assembly = 0 AND EXISTS (SELECT 1 FROM paf_engagement_assembly a WHERE a.engagement_id = NEW.engagement_id AND a.assembled_on IS NOT NULL)
       BEGIN SELECT RAISE(ABORT,'evidence of an assembled file cannot be changed; add an amendment'); END`,
    `CREATE TRIGGER paf_evidence_amendment_only_after_assembly BEFORE INSERT ON paf_engagement_evidence
       WHEN NEW.after_assembly = 1 AND NOT EXISTS (SELECT 1 FROM paf_engagement_assembly a WHERE a.engagement_id = NEW.engagement_id AND a.assembled_on IS NOT NULL)
       BEGIN SELECT RAISE(ABORT,'an amendment needs an assembled file'); END`,
    "CREATE TRIGGER paf_evidence_no_delete BEFORE DELETE ON paf_engagement_evidence BEGIN SELECT RAISE(ABORT,'evidence references are retained'); END",

    // The review of an amendment is a separate append-only record, because the
    // amendment row itself cannot be updated after assembly.
    `CREATE TABLE paf_amendment_reviews (
       id TEXT PRIMARY KEY, evidence_id TEXT NOT NULL REFERENCES paf_engagement_evidence(id),
       reviewer_id TEXT NOT NULL, reviewed_on TEXT NOT NULL,
       outcome TEXT NOT NULL CHECK (outcome IN ('accepted','not_accepted')), comments TEXT, recorded_at TEXT NOT NULL,
       UNIQUE (evidence_id, reviewer_id))`,
    "CREATE TRIGGER paf_amendment_review_no_update BEFORE UPDATE ON paf_amendment_reviews BEGIN SELECT RAISE(ABORT,'reviews are append-only'); END",
    "CREATE TRIGGER paf_amendment_review_no_delete BEFORE DELETE ON paf_amendment_reviews BEGIN SELECT RAISE(ABORT,'reviews are append-only'); END",

    `CREATE TABLE paf_legacy_links (
       document_id TEXT NOT NULL, engagement_id TEXT NOT NULL,
       status TEXT NOT NULL DEFAULT 'unresolved' CHECK (status IN ('unresolved','confirmed','not_established')),
       evidence_id TEXT REFERENCES paf_engagement_evidence(id), reason TEXT, resolved_by TEXT, resolved_at TEXT,
       PRIMARY KEY (document_id, engagement_id),
       FOREIGN KEY (document_id, engagement_id) REFERENCES permanent_file_engagements(document_id, engagement_id))`,
    "INSERT INTO paf_legacy_links (document_id, engagement_id, status) SELECT document_id, engagement_id, 'unresolved' FROM permanent_file_engagements",

    // The old document-level link table is kept for history and becomes read-only.
    "CREATE TRIGGER paf_legacy_engagements_no_insert BEFORE INSERT ON permanent_file_engagements BEGIN SELECT RAISE(ABORT,'document-level engagement links are read-only; link an exact version as evidence'); END",
    "CREATE TRIGGER paf_legacy_engagements_no_update BEFORE UPDATE ON permanent_file_engagements BEGIN SELECT RAISE(ABORT,'document-level engagement links are read-only'); END",
    "CREATE TRIGGER paf_legacy_engagements_no_delete BEFORE DELETE ON permanent_file_engagements BEGIN SELECT RAISE(ABORT,'document-level engagement links are read-only'); END",

    // A stored version's content and identity never change, and a version is never deleted.
    `CREATE TRIGGER paf_version_content_fixed BEFORE UPDATE OF document_id, version, file_name, storage_key, size_bytes, sha256, uploaded_by, uploaded_at
       ON permanent_file_versions BEGIN SELECT RAISE(ABORT,'version content is immutable'); END`,
    "CREATE TRIGGER paf_version_no_delete BEFORE DELETE ON permanent_file_versions BEGIN SELECT RAISE(ABORT,'versions are retained'); END",
  ],
};
