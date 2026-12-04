'use strict';

// Migration 004 (PAF steps 2.1 to 4): review, registers, retention and the dashboard.
// All tables are new; no existing row changes. The columns the design added to existing
// tables are held in side tables, because the runner proves those rows never change.
// The requirement catalogue is a DRAFT until a named domain reviewer confirms it (OD-09).

const VERSION_REF = 'version_id TEXT REFERENCES permanent_file_versions(id)';
const CLIENT = 'client_id TEXT NOT NULL REFERENCES clients(id)';
const PERSON = 'person_id TEXT PRIMARY KEY REFERENCES permanent_file_people(id)';

const tables = {
  paf_document_flags: `document_id TEXT PRIMARY KEY REFERENCES permanent_file_documents(id),
    sensitivity TEXT NOT NULL CHECK (sensitivity IN ('unclassified','normal','restricted')), reason TEXT, set_by TEXT NOT NULL, set_at TEXT NOT NULL`,
  paf_version_flags: 'version_id TEXT PRIMARY KEY REFERENCES permanent_file_versions(id), effective_from TEXT, disposed_at TEXT',
  paf_verifications: `id TEXT PRIMARY KEY, version_id TEXT NOT NULL REFERENCES permanent_file_versions(id),
    outcome TEXT NOT NULL CHECK (outcome IN ('unverified','verified','rejected')), verified_on TEXT NOT NULL, reason TEXT, user_id TEXT NOT NULL, recorded_at TEXT NOT NULL`,
  paf_review_policy: `record_type TEXT PRIMARY KEY, class TEXT NOT NULL CHECK (class IN ('independent_mandatory','review_by_policy','verification_only','none')),
    approved_by TEXT, approved_on TEXT, updated_by TEXT, updated_at TEXT`,
  paf_reviews: `id TEXT PRIMARY KEY, ${CLIENT}, ${VERSION_REF}, revision_id TEXT REFERENCES paf_record_revisions(id),
    state TEXT NOT NULL CHECK (state IN ('draft','submitted','in_progress','changes_requested','reviewed','reopened')),
    policy_class TEXT NOT NULL, submitted_by TEXT, submitted_at TEXT, reviewer_id TEXT, started_at TEXT, completed_on TEXT,
    extent TEXT, conclusion TEXT, comments TEXT, approval TEXT CHECK (approval IN ('pending','approved','not_approved','not_required')),
    independent INTEGER CHECK (independent IN (0,1)), reopen_reason TEXT, row_version INTEGER NOT NULL DEFAULT 1,
    CHECK ((version_id IS NULL) <> (revision_id IS NULL)),
    CHECK (state <> 'reviewed' OR (reviewer_id IS NOT NULL AND completed_on IS NOT NULL AND extent IS NOT NULL AND conclusion IS NOT NULL))`,
  paf_review_queries: `id TEXT PRIMARY KEY, review_id TEXT NOT NULL REFERENCES paf_reviews(id),
    status TEXT NOT NULL CHECK (status IN ('open','answered','resolved','reopened')), raised_by TEXT NOT NULL, raised_at TEXT NOT NULL, resolved_by TEXT, resolved_at TEXT`,
  paf_query_messages: 'id TEXT PRIMARY KEY, query_id TEXT NOT NULL REFERENCES paf_review_queries(id), body TEXT NOT NULL, user_id TEXT NOT NULL, recorded_at TEXT NOT NULL',
  paf_requirements: `code TEXT PRIMARY KEY, constitution TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL,
    obligation TEXT NOT NULL CHECK (obligation IN ('mandatory','conditional','optional')), needs_current_validity INTEGER NOT NULL DEFAULT 0,
    approved_by TEXT, approved_on TEXT, retired_on TEXT`,
  paf_client_requirements: `id TEXT PRIMARY KEY, ${CLIENT}, requirement_code TEXT NOT NULL REFERENCES paf_requirements(code),
    financial_year TEXT NOT NULL, applicability TEXT NOT NULL CHECK (applicability IN ('applicable','not_applicable','undetermined')), reason TEXT, set_by TEXT NOT NULL, set_at TEXT NOT NULL,
    UNIQUE (client_id, requirement_code, financial_year), CHECK (applicability <> 'not_applicable' OR reason IS NOT NULL)`,
  paf_requirement_documents: `client_id TEXT NOT NULL, requirement_code TEXT NOT NULL REFERENCES paf_requirements(code), document_id TEXT NOT NULL,
    linked_by TEXT NOT NULL, linked_at TEXT NOT NULL, ended_at TEXT, PRIMARY KEY (client_id, requirement_code, document_id),
    FOREIGN KEY (document_id, client_id) REFERENCES permanent_file_documents(id, client_id)`,
  paf_entity_profile: `client_id TEXT PRIMARY KEY REFERENCES clients(id), llpin TEXT, lei TEXT, formation_date TEXT, client_reference TEXT,
    nature_of_business TEXT, business_description TEXT, msme_class TEXT CHECK (msme_class IN ('micro','small','medium','not_msme')), udyam_ref TEXT,
    listed_status TEXT CHECK (listed_status IN ('listed','unlisted')), regulated INTEGER CHECK (regulated IN (0,1)), regulator TEXT, row_version INTEGER NOT NULL DEFAULT 1`,
  paf_locations: `id TEXT PRIMARY KEY, ${CLIENT}, type TEXT NOT NULL CHECK (type IN ('registered','corporate','branch','factory','warehouse','other')),
    address TEXT NOT NULL, city TEXT, district TEXT, state TEXT, pin TEXT, country TEXT, active INTEGER NOT NULL DEFAULT 1, effective_from TEXT, effective_until TEXT`,
  paf_contacts: `id TEXT PRIMARY KEY, ${CLIENT}, name TEXT NOT NULL, designation TEXT, department TEXT, email TEXT, telephone TEXT, mobile TEXT,
    authorised_representative INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1`,
  paf_identifier_exceptions: `id TEXT PRIMARY KEY, ${CLIENT}, identifier TEXT NOT NULL CHECK (identifier='PAN'), value TEXT NOT NULL, reason TEXT NOT NULL,
    approved_by TEXT NOT NULL, approved_at TEXT NOT NULL, revoked_at TEXT`,
  paf_share_classes: `id TEXT PRIMARY KEY, ${CLIENT}, name TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('equity','preference','other')),
    votes_num INTEGER, votes_den INTEGER CHECK (votes_den > 0), voting_restrictions TEXT, ${VERSION_REF}, UNIQUE (client_id, name), CHECK ((votes_num IS NULL) = (votes_den IS NULL))`,
  paf_share_capital: `id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES paf_share_classes(id), outstanding INTEGER NOT NULL CHECK (outstanding >= 0),
    effective_from TEXT NOT NULL, effective_until TEXT, ${VERSION_REF}`,
  paf_shareholding_detail: `${PERSON}, holder_type TEXT NOT NULL CHECK (holder_type IN ('individual','entity')),
    class_id TEXT NOT NULL REFERENCES paf_share_classes(id), shares INTEGER NOT NULL CHECK (shares >= 0)`,
  paf_director_detail: `${PERSON}, din TEXT, designation TEXT`,
  paf_partner_detail: `${PERSON}, agreed_capital_minor INTEGER CHECK (agreed_capital_minor >= 0), currency TEXT, remuneration_terms TEXT, capital_interest_terms TEXT, other_interest_clauses TEXT`,
  paf_kmp_detail: `${PERSON}, designation TEXT`,
  paf_ratio_sets: `id TEXT PRIMARY KEY, ${CLIENT}, effective_from TEXT NOT NULL, effective_until TEXT, state TEXT NOT NULL CHECK (state IN ('draft','complete')),
    ${VERSION_REF}, UNIQUE (client_id, effective_from)`,
  paf_ratio_lines: `set_id TEXT NOT NULL REFERENCES paf_ratio_sets(id), subject_id TEXT NOT NULL, profit_num INTEGER CHECK (profit_num >= 0), profit_den INTEGER CHECK (profit_den > 0),
    loss_num INTEGER CHECK (loss_num >= 0), loss_den INTEGER CHECK (loss_den > 0), PRIMARY KEY (set_id, subject_id)`,
  paf_registrations: `id TEXT PRIMARY KEY, ${CLIENT}, type TEXT NOT NULL CHECK (type IN ('gst','pan','tan','mca','llp','udyam','iec','epfo','esic','factory','fssai','trade')),
    number TEXT NOT NULL, registered_name TEXT, authority TEXT, registered_on TEXT, state TEXT, address TEXT, status TEXT NOT NULL DEFAULT 'unknown',
    non_expiring INTEGER CHECK (non_expiring IN (0,1)), UNIQUE (client_id, type, number)`,
  paf_registration_periods: `id TEXT PRIMARY KEY, registration_id TEXT NOT NULL REFERENCES paf_registrations(id), valid_from TEXT, valid_until TEXT, renewed_on TEXT,
    ${VERSION_REF}, last_verified_on TEXT, recorded_by TEXT NOT NULL, recorded_at TEXT NOT NULL`,
  paf_audit_reports: `id TEXT PRIMARY KEY, ${CLIENT}, type TEXT NOT NULL CHECK (type IN ('statutory','tax')), financial_year TEXT NOT NULL, assessment_year TEXT,
    period_start TEXT, period_end TEXT, report_date TEXT, auditor_name TEXT, engagement_id TEXT REFERENCES engagements(id),
    version_id TEXT NOT NULL REFERENCES permanent_file_versions(id), replaces_id TEXT REFERENCES paf_audit_reports(id)`,
  paf_relationships: `id TEXT PRIMARY KEY, ${CLIENT}, related_name TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('holding','subsidiary','associate','joint_venture','common_control','kmp')),
    identifier TEXT, description TEXT, ${VERSION_REF}, active INTEGER NOT NULL DEFAULT 1`,
  paf_auditor_appointments: `id TEXT PRIMARY KEY, ${CLIENT}, auditor_name TEXT NOT NULL, frn TEXT, membership_no TEXT, audit_type TEXT NOT NULL, appointed_on TEXT,
    period_start TEXT, period_end TEXT, tenure TEXT, joint INTEGER NOT NULL DEFAULT 0, remarks TEXT, ${VERSION_REF}`,
  paf_observations: `id TEXT PRIMARY KEY, ${CLIENT}, title TEXT NOT NULL, description TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open','awaiting_response','under_consideration','resolved','closed','withdrawn','cancelled','not_applicable')),
    source_engagement_id TEXT REFERENCES engagements(id), carry_ref TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, row_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE (client_id, carry_ref)`,
  paf_observation_responses: 'id TEXT PRIMARY KEY, observation_id TEXT NOT NULL REFERENCES paf_observations(id), response TEXT NOT NULL, recorded_by TEXT NOT NULL, recorded_at TEXT NOT NULL',
  paf_observation_engagements: `observation_id TEXT NOT NULL REFERENCES paf_observations(id), engagement_id TEXT NOT NULL REFERENCES engagements(id),
    consideration TEXT NOT NULL DEFAULT 'not_considered' CHECK (consideration IN ('not_considered','considered')), note TEXT, considered_by TEXT, considered_at TEXT, created_at TEXT NOT NULL,
    PRIMARY KEY (observation_id, engagement_id)`,
  paf_properties: `id TEXT PRIMARY KEY, ${CLIENT}, description TEXT NOT NULL, type TEXT NOT NULL, address TEXT, reference_no TEXT, area TEXT, area_unit TEXT,
    ownership TEXT NOT NULL DEFAULT 'not_verified' CHECK (ownership IN ('owned','joint','leasehold','other','not_verified')), owner_name TEXT, ${VERSION_REF}`,
  paf_property_documents: `id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES paf_properties(id), deed_ref TEXT, registration_no TEXT, registration_date TEXT, authority TEXT,
    version_id TEXT NOT NULL REFERENCES permanent_file_versions(id)`,
  paf_property_leases: `id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES paf_properties(id), lessor TEXT, lessee TEXT, commenced_on TEXT, expires_on TEXT, deed_ref TEXT, ${VERSION_REF}`,
  paf_property_valuations: `id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES paf_properties(id), report_date TEXT, valuer TEXT, amount_minor INTEGER CHECK (amount_minor >= 0),
    currency TEXT, purpose TEXT, version_id TEXT NOT NULL REFERENCES permanent_file_versions(id)`,
  paf_retention_extensions: `id TEXT PRIMARY KEY, ${CLIENT}, engagement_id TEXT REFERENCES engagements(id), document_id TEXT REFERENCES permanent_file_documents(id),
    retain_until TEXT NOT NULL, reason TEXT NOT NULL, approved_by TEXT NOT NULL, approved_at TEXT NOT NULL`,
  paf_legal_holds: `id TEXT PRIMARY KEY, ${CLIENT}, engagement_id TEXT REFERENCES engagements(id), reason TEXT NOT NULL, imposed_on TEXT NOT NULL, imposed_by TEXT NOT NULL,
    released_on TEXT, released_by TEXT, release_reason TEXT, supporting_ref TEXT`,
  paf_legal_hold_items: 'hold_id TEXT NOT NULL REFERENCES paf_legal_holds(id), document_id TEXT NOT NULL REFERENCES permanent_file_documents(id), PRIMARY KEY (hold_id, document_id)',
  paf_recent_access: 'user_id TEXT NOT NULL, version_id TEXT NOT NULL REFERENCES permanent_file_versions(id), accessed_at TEXT NOT NULL, PRIMARY KEY (user_id, version_id)',
};

const statements = Object.entries(tables).map(([name, columns]) => `CREATE TABLE ${name} (${columns})`);

for (const table of ['paf_verifications', 'paf_query_messages', 'paf_observation_responses']) {
  statements.push(`CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'this record is append-only'); END`,
    `CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'this record is append-only'); END`);
}
statements.push("CREATE TRIGGER paf_holds_no_delete BEFORE DELETE ON paf_legal_holds BEGIN SELECT RAISE(ABORT,'holds are retained'); END");

// Review classes approved by the owner on 4 December 2026 (OD-05).
const classes = {
  independent_mandatory: ['legalHoldRelease', 'amendment', 'panException'],
  review_by_policy: ['constitutionalDocument', 'shareClass', 'shareCapital', 'shareholdingDetail', 'directorDetail', 'partnerDetail', 'kmpDetail', 'ratioSet', 'auditReport', 'observation', 'ownership_history'],
  verification_only: ['registration', 'appointment', 'property', 'propertyDocument', 'lease', 'valuation', 'relationship', 'entityProfile', 'otherDocument'],
  none: ['contact', 'location'],
};
for (const [cls, types] of Object.entries(classes)) {
  for (const type of types) {
    statements.push(`INSERT INTO paf_review_policy (record_type, class, approved_by, approved_on) VALUES ('${type}', '${cls}', 'Owner decision (OD-05)', '2026-12-04')`);
  }
}

// DRAFT checklist: approved_by stays NULL until a named domain reviewer confirms it.
const requirements = [
  ['ALL-PAN', 'all', 'PF-01', 'PAN of the entity', 'mandatory'], ['ALL-ADDR', 'all', 'PF-01', 'Proof of principal address', 'mandatory'],
  ['ALL-GST', 'all', 'PF-07', 'GST registration certificate', 'conditional'], ['ALL-TAN', 'all', 'PF-07', 'TAN allotment', 'conditional'],
  ['ALL-UDYAM', 'all', 'PF-07', 'Udyam registration', 'optional'], ['ALL-TRADE', 'all', 'PF-07', 'Trade licence', 'conditional', 1],
  ['ALL-BANK', 'all', 'PF-06', 'Borrowing and bank facility letters', 'conditional'], ['ALL-POLICY', 'all', 'PF-08', 'Significant accounting policies', 'mandatory'],
  ['CO-COI', 'company', 'PF-02', 'Certificate of incorporation', 'mandatory'], ['CO-MOA', 'company', 'PF-02', 'Memorandum of association', 'mandatory'],
  ['CO-AOA', 'company', 'PF-02', 'Articles of association', 'mandatory'], ['CO-DIR', 'company', 'PF-03', 'List of directors and KMP', 'mandatory'],
  ['CO-SHR', 'company', 'PF-03', 'Shareholding pattern', 'mandatory'],
  ['LLP-COI', 'llp', 'PF-02', 'Certificate of incorporation', 'mandatory'], ['LLP-DEED', 'llp', 'PF-02', 'LLP agreement', 'mandatory'],
  ['FIRM-DEED', 'partnership', 'PF-02', 'Partnership deed', 'mandatory'], ['FIRM-REG', 'partnership', 'PF-02', 'Firm registration certificate', 'conditional'],
  ['PROP-ID', 'proprietorship', 'PF-01', 'Proprietor identity record', 'mandatory'],
  ['TR-DEED', 'trust', 'PF-02', 'Trust deed', 'mandatory'], ['SOC-REG', 'society', 'PF-02', 'Registration certificate and bye-laws', 'mandatory'],
  ['AOP-DEED', 'aop', 'PF-02', 'Instrument forming the association', 'mandatory'], ['HUF-DEC', 'huf', 'PF-02', 'HUF declaration', 'mandatory'],
  ['COOP-REG', 'cooperative', 'PF-02', 'Registration certificate and bye-laws', 'mandatory'],
];
for (const [code, constitution, category, title, obligation, validity = 0] of requirements) {
  statements.push(`INSERT INTO paf_requirements (code, constitution, category, title, obligation, needs_current_validity) VALUES ('${code}', '${constitution}', '${category}', '${title}', '${obligation}', ${validity})`);
}

module.exports = { version: 4, name: 'review-registers-retention', statements };
