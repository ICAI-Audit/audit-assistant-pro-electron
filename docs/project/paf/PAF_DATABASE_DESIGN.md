# PAF database design

Proposed, additive. The five existing tables keep their rows, IDs and columns. The DDL below was written for review; it is not in the application.

## Conventions

- IDs: `TEXT` UUID, as today. Business dates: `TEXT YYYY-MM-DD`. Timestamps: `TEXT` UTC ISO-8601.
- Money: `INTEGER` minor units plus ISO currency. Shares: `INTEGER` (read as BigInt). Ratios: integer numerator and denominator. Areas: decimal `TEXT`.
- `actor` columns hold `profiles.user_id` without a cascading foreign key, so removing an account never removes history.
- Foreign keys have no `ON DELETE` action (RESTRICT in effect). No PAF row is physically deleted by the application.
- Unknown historical values are `NULL`; nothing is back-filled with invented data.
- Structured records keep current values in their table and every saved state in `paf_record_revisions`.

## Table register

| Table | Purpose | Confidentiality | Deletion | Migration |
| --- | --- | --- | --- | --- |
| permanent_file_* (5) | Existing | Confidential; sensitive where classified | Blocked by trigger for versions | Added columns only |
| paf_schema_migrations | Applied versions | Internal | Never | Created first |
| paf_audit_events | Append-only events | Confidential | Triggers block | Empty |
| paf_user_grants | Capability and sensitive access | Confidential | Revoked, not deleted | Empty; no grant seeded |
| paf_record_revisions | Immutable snapshots | As source | Triggers block | Empty; legacy rows revised on first edit or link |
| paf_engagement_assembly | Report date, deadline, finalisation | Confidential | Never | Empty |
| paf_engagement_evidence | Exact evidence references | Confidential | Status change only | Empty |
| paf_legacy_links | Reconciliation of old links | Confidential | Status only | One `unresolved` row per old link |
| paf_verifications, paf_reviews, paf_review_queries, paf_query_messages | Verification and review | Confidential | Never | Legacy status stays on version; no verifier invented |
| paf_review_policy | Review class by record type | Internal | Update with reason | Seeded as "unapproved" |
| paf_requirements, paf_client_requirements, paf_requirement_documents | Completeness | Internal / confidential | Retired, not deleted | Catalogue seeded unapproved |
| paf_version_integrity | Last integrity check | Internal | Replaced | Filled by check |
| paf_entity_profile, paf_entity_changes, paf_locations, paf_contacts, paf_identifier_exceptions | Entity and KYC | Contacts: personal, sensitive | Inactive | Branch strings become unparsed locations |
| paf_share_classes, paf_share_capital, paf_*_detail, paf_ratio_sets, paf_ratio_lines | Ownership | Sensitive | End-dated | Legacy people rows unchanged |
| paf_registrations, paf_registration_periods | Licences | Confidential | Status | Empty |
| paf_audit_reports, paf_relationships, paf_auditor_appointments | Registers | Confidential | Status | Empty |
| paf_observations, paf_observation_responses, paf_observation_engagements | Observations | Confidential | Status | Empty |
| paf_properties, paf_property_documents, paf_property_leases, paf_property_valuations | Property | Confidential | Status | Empty |
| paf_retention_extensions, paf_legal_holds, paf_legal_hold_items, paf_disposals | Retention and disposal | Restricted | Never | Empty |
| paf_recent_access | Recently opened | Personal | Trimmed to 20 per user | Empty |

## DDL

```sql
ALTER TABLE permanent_file_documents ADD COLUMN sensitivity TEXT NOT NULL DEFAULT 'unclassified'
  CHECK (sensitivity IN ('unclassified','normal','restricted'));
ALTER TABLE permanent_file_versions ADD COLUMN effective_from TEXT;
ALTER TABLE permanent_file_versions ADD COLUMN disposed_at TEXT;
CREATE UNIQUE INDEX ux_pf_documents_id_client ON permanent_file_documents(id, client_id);
CREATE UNIQUE INDEX ux_pf_versions_id_document ON permanent_file_versions(id, document_id);
CREATE UNIQUE INDEX ux_engagements_id_client ON engagements(id, client_id);

CREATE TABLE paf_schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL, backup_ref TEXT);

CREATE TABLE paf_audit_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, client_id TEXT, engagement_id TEXT,
  record_type TEXT NOT NULL, record_id TEXT, version_id TEXT, action TEXT NOT NULL,
  previous_json TEXT, revised_json TEXT, reason TEXT, user_id TEXT, occurred_at TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('success','denied')), correlation_id TEXT NOT NULL,
  sensitive INTEGER NOT NULL DEFAULT 0 CHECK (sensitive IN (0,1)), prev_hash TEXT, hash TEXT NOT NULL);
CREATE INDEX ix_paf_audit_client ON paf_audit_events(client_id, occurred_at);
CREATE INDEX ix_paf_audit_record ON paf_audit_events(record_type, record_id);
CREATE TRIGGER paf_audit_no_update BEFORE UPDATE ON paf_audit_events BEGIN SELECT RAISE(ABORT,'audit events are append-only'); END;
CREATE TRIGGER paf_audit_no_delete BEFORE DELETE ON paf_audit_events BEGIN SELECT RAISE(ABORT,'audit events are append-only'); END;

CREATE TABLE paf_user_grants (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, client_id TEXT REFERENCES clients(id),
  capability TEXT NOT NULL CHECK (capability IN ('review','approve','reopen','sensitive','legal_hold','dispose','configure','export')),
  basis TEXT NOT NULL, granted_by TEXT NOT NULL, granted_at TEXT NOT NULL, revoked_by TEXT, revoked_at TEXT);
CREATE UNIQUE INDEX ux_paf_grant_active ON paf_user_grants(user_id, ifnull(client_id,''), capability) WHERE revoked_at IS NULL;

CREATE TABLE paf_record_revisions (
  id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), record_type TEXT NOT NULL, record_id TEXT NOT NULL,
  revision_no INTEGER NOT NULL CHECK (revision_no > 0), snapshot_json TEXT NOT NULL, sha256 TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (record_type, record_id, revision_no), UNIQUE (id, client_id));
CREATE TRIGGER paf_revision_no_update BEFORE UPDATE ON paf_record_revisions BEGIN SELECT RAISE(ABORT,'revisions are immutable'); END;
CREATE TRIGGER paf_revision_no_delete BEFORE DELETE ON paf_record_revisions BEGIN SELECT RAISE(ABORT,'revisions are immutable'); END;

CREATE TRIGGER paf_version_content_fixed BEFORE UPDATE OF document_id, version, file_name, storage_key, size_bytes, sha256, uploaded_by, uploaded_at
  ON permanent_file_versions BEGIN SELECT RAISE(ABORT,'version content is immutable'); END;
CREATE TRIGGER paf_version_no_delete BEFORE DELETE ON permanent_file_versions BEGIN SELECT RAISE(ABORT,'versions are retained'); END;

CREATE TABLE paf_engagement_assembly (
  engagement_id TEXT PRIMARY KEY, client_id TEXT NOT NULL,
  report_date TEXT, group_report_date TEXT, assembly_due TEXT,
  assembled_on TEXT, assembled_by TEXT, recorded_by TEXT NOT NULL, recorded_at TEXT NOT NULL,
  CHECK (assembled_on IS NULL OR (report_date IS NOT NULL AND assembled_on >= report_date AND assembled_by IS NOT NULL)),
  FOREIGN KEY (engagement_id, client_id) REFERENCES engagements(id, client_id));

CREATE TABLE paf_engagement_evidence (
  id TEXT PRIMARY KEY, client_id TEXT NOT NULL, engagement_id TEXT NOT NULL,
  document_id TEXT, version_id TEXT, revision_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','superseded','unlinked')),
  supersedes_id TEXT REFERENCES paf_engagement_evidence(id), after_assembly INTEGER NOT NULL DEFAULT 0 CHECK (after_assembly IN (0,1)),
  reason TEXT, linked_by TEXT NOT NULL, linked_at TEXT NOT NULL, reviewed_by TEXT, reviewed_on TEXT,
  CHECK ((version_id IS NOT NULL AND document_id IS NOT NULL AND revision_id IS NULL) OR (version_id IS NULL AND document_id IS NULL AND revision_id IS NOT NULL)),
  CHECK (after_assembly = 0 OR reason IS NOT NULL),
  FOREIGN KEY (engagement_id, client_id) REFERENCES engagements(id, client_id),
  FOREIGN KEY (document_id, client_id) REFERENCES permanent_file_documents(id, client_id),
  FOREIGN KEY (version_id, document_id) REFERENCES permanent_file_versions(id, document_id),
  FOREIGN KEY (revision_id, client_id) REFERENCES paf_record_revisions(id, client_id));
CREATE UNIQUE INDEX ux_paf_evidence_version ON paf_engagement_evidence(engagement_id, version_id) WHERE status='active' AND version_id IS NOT NULL;
CREATE UNIQUE INDEX ux_paf_evidence_revision ON paf_engagement_evidence(engagement_id, revision_id) WHERE status='active' AND revision_id IS NOT NULL;
CREATE TRIGGER paf_evidence_locked BEFORE UPDATE ON paf_engagement_evidence
  WHEN EXISTS (SELECT 1 FROM paf_engagement_assembly a WHERE a.engagement_id=OLD.engagement_id AND a.assembled_on IS NOT NULL)
  BEGIN SELECT RAISE(ABORT,'evidence of an assembled file cannot be changed; add an amendment'); END;
CREATE TRIGGER paf_evidence_no_delete BEFORE DELETE ON paf_engagement_evidence BEGIN SELECT RAISE(ABORT,'evidence references are retained'); END;
CREATE TRIGGER paf_assembly_fixed BEFORE UPDATE ON paf_engagement_assembly WHEN OLD.assembled_on IS NOT NULL
  BEGIN SELECT RAISE(ABORT,'an assembled file cannot be reopened'); END;

CREATE TABLE paf_legacy_links (
  document_id TEXT NOT NULL, engagement_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unresolved' CHECK (status IN ('unresolved','confirmed','not_established')),
  evidence_id TEXT REFERENCES paf_engagement_evidence(id), reason TEXT, resolved_by TEXT, resolved_at TEXT,
  PRIMARY KEY (document_id, engagement_id),
  FOREIGN KEY (document_id, engagement_id) REFERENCES permanent_file_engagements(document_id, engagement_id));

CREATE TABLE paf_verifications (id TEXT PRIMARY KEY, version_id TEXT NOT NULL REFERENCES permanent_file_versions(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('unverified','verified','rejected')), verified_on TEXT NOT NULL, reason TEXT, user_id TEXT NOT NULL, recorded_at TEXT NOT NULL);
CREATE TABLE paf_review_policy (record_type TEXT PRIMARY KEY,
  class TEXT NOT NULL CHECK (class IN ('independent_mandatory','review_by_policy','verification_only','none')),
  approved_by TEXT, approved_on TEXT, updated_by TEXT, updated_at TEXT);
CREATE TABLE paf_reviews (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), version_id TEXT REFERENCES permanent_file_versions(id), revision_id TEXT REFERENCES paf_record_revisions(id),
  state TEXT NOT NULL CHECK (state IN ('draft','submitted','in_progress','changes_requested','reviewed','reopened')),
  policy_class TEXT NOT NULL, submitted_by TEXT, submitted_at TEXT, reviewer_id TEXT, started_at TEXT, completed_on TEXT,
  extent TEXT, conclusion TEXT, comments TEXT, approval TEXT CHECK (approval IN ('pending','approved','not_approved','not_required')),
  independent INTEGER CHECK (independent IN (0,1)), reopen_reason TEXT, row_version INTEGER NOT NULL DEFAULT 1,
  CHECK ((version_id IS NULL) <> (revision_id IS NULL)),
  CHECK (state <> 'reviewed' OR (reviewer_id IS NOT NULL AND completed_on IS NOT NULL AND extent IS NOT NULL AND conclusion IS NOT NULL)));
CREATE TABLE paf_review_queries (id TEXT PRIMARY KEY, review_id TEXT NOT NULL REFERENCES paf_reviews(id),
  status TEXT NOT NULL CHECK (status IN ('open','answered','resolved','reopened')), raised_by TEXT NOT NULL, raised_at TEXT NOT NULL, resolved_by TEXT, resolved_at TEXT);
CREATE TABLE paf_query_messages (id TEXT PRIMARY KEY, query_id TEXT NOT NULL REFERENCES paf_review_queries(id), body TEXT NOT NULL, user_id TEXT NOT NULL, recorded_at TEXT NOT NULL);

CREATE TABLE paf_requirements (code TEXT PRIMARY KEY, constitution TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL,
  obligation TEXT NOT NULL CHECK (obligation IN ('mandatory','conditional','optional')), needs_current_validity INTEGER NOT NULL DEFAULT 0,
  approved_by TEXT, approved_on TEXT, retired_on TEXT);
CREATE TABLE paf_client_requirements (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), requirement_code TEXT NOT NULL REFERENCES paf_requirements(code),
  financial_year TEXT NOT NULL, applicability TEXT NOT NULL CHECK (applicability IN ('applicable','not_applicable','undetermined')), reason TEXT, set_by TEXT NOT NULL, set_at TEXT NOT NULL,
  UNIQUE (client_id, requirement_code, financial_year), CHECK (applicability <> 'not_applicable' OR reason IS NOT NULL));
CREATE TABLE paf_requirement_documents (client_id TEXT NOT NULL, requirement_code TEXT NOT NULL REFERENCES paf_requirements(code), document_id TEXT NOT NULL,
  linked_by TEXT NOT NULL, linked_at TEXT NOT NULL, ended_at TEXT, PRIMARY KEY (client_id, requirement_code, document_id),
  FOREIGN KEY (document_id, client_id) REFERENCES permanent_file_documents(id, client_id));
CREATE TABLE paf_version_integrity (version_id TEXT PRIMARY KEY REFERENCES permanent_file_versions(id),
  result TEXT NOT NULL CHECK (result IN ('ok','missing','mismatch','unreadable')), size_bytes INTEGER, modified_ms INTEGER, checked_at TEXT NOT NULL);

CREATE TABLE paf_entity_profile (client_id TEXT PRIMARY KEY REFERENCES clients(id), llpin TEXT, lei TEXT, formation_date TEXT, client_reference TEXT,
  nature_of_business TEXT, business_description TEXT, msme_class TEXT CHECK (msme_class IN ('micro','small','medium','not_msme')), udyam_ref TEXT,
  listed_status TEXT CHECK (listed_status IN ('listed','unlisted')), regulated INTEGER CHECK (regulated IN (0,1)), regulator TEXT, row_version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE paf_entity_changes (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), field TEXT NOT NULL, previous_value TEXT, revised_value TEXT,
  effective_date TEXT, recorded_at TEXT NOT NULL, recorded_by TEXT, version_id TEXT REFERENCES permanent_file_versions(id), source TEXT NOT NULL);
CREATE TABLE paf_locations (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id),
  type TEXT NOT NULL CHECK (type IN ('registered','corporate','branch','factory','warehouse','other')),
  address TEXT NOT NULL, city TEXT, district TEXT, state TEXT, pin TEXT, country TEXT, active INTEGER NOT NULL DEFAULT 1, effective_from TEXT, effective_until TEXT,
  CHECK (effective_until IS NULL OR effective_from IS NULL OR effective_until > effective_from));
CREATE TABLE paf_contacts (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), name TEXT NOT NULL, designation TEXT, department TEXT,
  email TEXT, telephone TEXT, mobile TEXT, authorised_representative INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE paf_identifier_exceptions (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), identifier TEXT NOT NULL CHECK (identifier='PAN'),
  value TEXT NOT NULL, reason TEXT NOT NULL, approved_by TEXT NOT NULL, approved_at TEXT NOT NULL, revoked_at TEXT);

CREATE TABLE paf_share_classes (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('equity','preference','other')), votes_num INTEGER, votes_den INTEGER CHECK (votes_den > 0), voting_restrictions TEXT,
  version_id TEXT REFERENCES permanent_file_versions(id), UNIQUE (client_id, name), CHECK ((votes_num IS NULL) = (votes_den IS NULL)));
CREATE TABLE paf_share_capital (id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES paf_share_classes(id), outstanding INTEGER NOT NULL CHECK (outstanding >= 0),
  effective_from TEXT NOT NULL, effective_until TEXT, version_id TEXT REFERENCES permanent_file_versions(id));
-- detail tables are 1:1 with permanent_file_people (the existing effective-dated record)
CREATE TABLE paf_shareholding_detail (person_id TEXT PRIMARY KEY REFERENCES permanent_file_people(id), holder_type TEXT NOT NULL CHECK (holder_type IN ('individual','entity')),
  class_id TEXT NOT NULL REFERENCES paf_share_classes(id), shares INTEGER NOT NULL CHECK (shares >= 0));
CREATE TABLE paf_director_detail (person_id TEXT PRIMARY KEY REFERENCES permanent_file_people(id), din TEXT, designation TEXT);
CREATE TABLE paf_partner_detail (person_id TEXT PRIMARY KEY REFERENCES permanent_file_people(id), agreed_capital_minor INTEGER CHECK (agreed_capital_minor >= 0), currency TEXT,
  remuneration_terms TEXT, capital_interest_terms TEXT, other_interest_clauses TEXT);
CREATE TABLE paf_kmp_detail (person_id TEXT PRIMARY KEY REFERENCES permanent_file_people(id), designation TEXT);
CREATE TABLE paf_ratio_sets (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), effective_from TEXT NOT NULL, effective_until TEXT,
  state TEXT NOT NULL CHECK (state IN ('draft','complete')), version_id TEXT REFERENCES permanent_file_versions(id), UNIQUE (client_id, effective_from));
CREATE TABLE paf_ratio_lines (set_id TEXT NOT NULL REFERENCES paf_ratio_sets(id), subject_id TEXT NOT NULL,
  profit_num INTEGER CHECK (profit_num >= 0), profit_den INTEGER CHECK (profit_den > 0), loss_num INTEGER CHECK (loss_num >= 0), loss_den INTEGER CHECK (loss_den > 0), PRIMARY KEY (set_id, subject_id));

CREATE TABLE paf_registrations (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id),
  type TEXT NOT NULL CHECK (type IN ('gst','pan','tan','mca','llp','udyam','iec','epfo','esic','factory','fssai','trade')),
  number TEXT NOT NULL, registered_name TEXT, authority TEXT, registered_on TEXT, state TEXT, address TEXT, status TEXT NOT NULL DEFAULT 'unknown',
  non_expiring INTEGER CHECK (non_expiring IN (0,1)), gstin_row_id TEXT REFERENCES client_gstins(id), UNIQUE (client_id, type, number));
CREATE TABLE paf_registration_periods (id TEXT PRIMARY KEY, registration_id TEXT NOT NULL REFERENCES paf_registrations(id), valid_from TEXT, valid_until TEXT, renewed_on TEXT,
  version_id TEXT REFERENCES permanent_file_versions(id), last_verified_on TEXT, recorded_by TEXT NOT NULL, recorded_at TEXT NOT NULL,
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from));

CREATE TABLE paf_audit_reports (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), type TEXT NOT NULL CHECK (type IN ('statutory','tax')),
  financial_year TEXT NOT NULL, assessment_year TEXT, period_start TEXT, period_end TEXT, report_date TEXT, auditor_name TEXT, engagement_id TEXT REFERENCES engagements(id),
  version_id TEXT NOT NULL REFERENCES permanent_file_versions(id), replaces_id TEXT REFERENCES paf_audit_reports(id));
CREATE TABLE paf_relationships (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), related_name TEXT NOT NULL, related_client_id TEXT REFERENCES clients(id),
  type TEXT NOT NULL CHECK (type IN ('holding','subsidiary','associate','joint_venture','common_control','kmp')), identifier TEXT, description TEXT,
  version_id TEXT REFERENCES permanent_file_versions(id), active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE paf_auditor_appointments (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), auditor_name TEXT NOT NULL, frn TEXT, membership_no TEXT,
  audit_type TEXT NOT NULL, appointed_on TEXT, period_start TEXT, period_end TEXT, tenure TEXT, joint INTEGER NOT NULL DEFAULT 0, remarks TEXT,
  version_id TEXT REFERENCES permanent_file_versions(id), CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start));

CREATE TABLE paf_observations (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), title TEXT NOT NULL, description TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','awaiting_response','under_consideration','resolved','closed','withdrawn','cancelled','not_applicable')),
  source_engagement_id TEXT REFERENCES engagements(id), carry_ref TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, row_version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (client_id, carry_ref));
CREATE TABLE paf_observation_responses (id TEXT PRIMARY KEY, observation_id TEXT NOT NULL REFERENCES paf_observations(id), response TEXT NOT NULL, recorded_by TEXT NOT NULL, recorded_at TEXT NOT NULL);
CREATE TABLE paf_observation_engagements (observation_id TEXT NOT NULL REFERENCES paf_observations(id), engagement_id TEXT NOT NULL REFERENCES engagements(id),
  carried_forward INTEGER NOT NULL DEFAULT 1, consideration TEXT NOT NULL DEFAULT 'not_considered' CHECK (consideration IN ('not_considered','considered')),
  note TEXT, considered_by TEXT, considered_at TEXT, created_at TEXT NOT NULL, PRIMARY KEY (observation_id, engagement_id));

CREATE TABLE paf_properties (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), description TEXT NOT NULL, type TEXT NOT NULL, address TEXT, reference_no TEXT,
  area TEXT, area_unit TEXT, ownership TEXT NOT NULL DEFAULT 'not_verified' CHECK (ownership IN ('owned','joint','leasehold','other','not_verified')), owner_name TEXT,
  version_id TEXT REFERENCES permanent_file_versions(id));
CREATE TABLE paf_property_documents (id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES paf_properties(id), deed_ref TEXT, registration_no TEXT, registration_date TEXT, authority TEXT,
  version_id TEXT NOT NULL REFERENCES permanent_file_versions(id));
CREATE TABLE paf_property_leases (id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES paf_properties(id), lessor TEXT, lessee TEXT, commenced_on TEXT, expires_on TEXT,
  deed_ref TEXT, version_id TEXT REFERENCES permanent_file_versions(id), CHECK (expires_on IS NULL OR commenced_on IS NULL OR expires_on >= commenced_on));
CREATE TABLE paf_property_valuations (id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES paf_properties(id), report_date TEXT, valuer TEXT,
  amount_minor INTEGER CHECK (amount_minor >= 0), currency TEXT, purpose TEXT, version_id TEXT NOT NULL REFERENCES permanent_file_versions(id));

CREATE TABLE paf_retention_extensions (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), engagement_id TEXT REFERENCES engagements(id), document_id TEXT REFERENCES permanent_file_documents(id),
  retain_until TEXT NOT NULL, reason TEXT NOT NULL, approved_by TEXT NOT NULL, approved_at TEXT NOT NULL);
CREATE TABLE paf_legal_holds (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), engagement_id TEXT REFERENCES engagements(id), reason TEXT NOT NULL,
  imposed_on TEXT NOT NULL, imposed_by TEXT NOT NULL, released_on TEXT, released_by TEXT, release_reason TEXT, supporting_ref TEXT);
CREATE TABLE paf_legal_hold_items (hold_id TEXT NOT NULL REFERENCES paf_legal_holds(id), document_id TEXT NOT NULL REFERENCES permanent_file_documents(id), PRIMARY KEY (hold_id, document_id));
CREATE TABLE paf_disposals (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), document_id TEXT NOT NULL REFERENCES permanent_file_documents(id), version_id TEXT NOT NULL REFERENCES permanent_file_versions(id),
  state TEXT NOT NULL CHECK (state IN ('requested','under_review','approved','rejected','executed','failed')), eligibility_json TEXT NOT NULL, reason TEXT NOT NULL,
  requested_by TEXT NOT NULL, requested_at TEXT NOT NULL, reviewed_by TEXT, reviewed_at TEXT, approved_by TEXT, approved_at TEXT, executed_by TEXT, executed_at TEXT, content_sha256 TEXT NOT NULL,
  CHECK (approved_by IS NULL OR approved_by <> requested_by));
CREATE TABLE paf_recent_access (user_id TEXT NOT NULL, version_id TEXT NOT NULL REFERENCES permanent_file_versions(id), accessed_at TEXT NOT NULL, PRIMARY KEY (user_id, version_id));
```

## Notes

- Cross-client checks not expressible as foreign keys (single-column `version_id`, `engagement_id`, class, person and property references) are enforced by one backend guard and tested per table; Stage 4 should prefer composite keys wherever a client column exists.
- Further indexes: `(client_id)` on every client table, `(version_id)` on referencing tables, `paf_registration_periods(valid_until)`, `permanent_file_versions(expiry_date)`.
- Sensitive columns for encryption: see [encryption design](PAF_ENCRYPTION_AND_RECOVERY_DESIGN.md). Identifiers used for duplicate detection need a keyed hash column if encrypted.
- Existing `permanent_file_engagements` becomes read-only after migration (trigger added by the migration after the rows are mirrored).
