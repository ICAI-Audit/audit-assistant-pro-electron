# Data model and persistence

T-118 fix register, 2 December 2026 (see [fix register](FIX_REGISTER_2026-12-02.md)). Schema changes are now versioned:

- **Migrations.** `electron/db-migrations.cjs` holds numbered migrations keyed on `PRAGMA user_version`, plus integrity guards that run on every start. A `VACUUM INTO` backup is taken before any pending migration.
- **Removed.** 38 unused tables (06 and 07 schema files deleted) and 47 unused columns are removed, only when empty.
- **Added.** New schema files `12_permanent_file_tables.sql` and `13_engagement_records.sql`. The latter holds the IFC tables and the engagement records that replace renderer localStorage. Also added: engagement archive columns (`deleted_at`, `deleted_by`), the append-only `audit_log`, `app_session` and `schema_integrity_issues`.
- **Guards.** Constraints on existing tables are enforced with triggers. A guard that existing data would break is reported, not installed.
- **Superseded.** This replaces the T-028 note below about `fs_snapshots` being retained: it is now dropped when empty.

Retired feature storage, 13 November 2026:

T-028 removes the Cloudtail MCA publishing feature and all live snapshot publish/list handlers. The fs_snapshots table and previously saved records are intentionally retained for data preservation; this change performs no migration, table drop or historical rewrite. References below to active snapshot publication are historical and superseded by this note and the current Financial Statement Review record.

T-025 addition, 11 November 2026: investment disclosures reuse existing JSON note stores with reserved titles `Investment disclosure FY <entityPeriodId> <current|noncurrent>` and note numbers `-3000000 - 2 * entityPeriodId - (current ? 1 : 0)`. Real TBs use `note_details`; consolidated views use `entity_note_details`. The explicit year-scoped `investments:list/save` channels enforce permissions, TB/year association, source ledger membership and lock/final state. Generic note writes cannot target this namespace. No table/column migration or existing-data rewrite; see [T025 contract](T025_INVESTMENT_DISCLOSURES.md).

## Detailed field reference

The [schema field catalogue](SCHEMA_FIELD_CATALOG.md) records 78 declared tables and 1,055 columns from the nine SQL files reviewed on 30 October 2026; it predates T-019 (39 tables added in 10_fsg_tables.sql, 6 legacy tables removed from 05_trial_balance_tables.sql) and has not been regenerated. The [caller catalogue](PERSISTENCE_CALLER_CATALOG.md) supplies literal targets and source paths; the [tax field catalogue](TAX_AUDIT_FIELD_CATALOG.md) covers configured clause/field objects with lexical extraction limits. These references are source facts, not a claim that installed databases match every UI/type model. T-017 records missing engagement_tb_classification and ifc_clause_library declarations.

## Ownership

One local SQLite database sits in Electron userData. It contains firm settings, users and roles, clients, engagements, audit work, templates and tax-audit content. Local evidence bytes and renderer localStorage are additional stores. In development only, `ICAI_VERA_DEV_USER_DATA_DIR` can point Electron userData at a distinct absolute path; SQLite, evidence bytes and renderer storage then use that isolated profile. Production continues to use Electron's default userData path. Multi-firm tenancy and shared-network database access have not been established. Do not place the database on a mapped drive or invent a sync architecture as part of a documentation task.

## Schema families

| Schema file | Principal records | Relationship and review concern |
| --- | --- | --- |
| 01_core_tables.sql | firm_settings, profiles, user_roles, partners, clients, financial_years, engagements, engagement_assignments | Client and engagement IDs connect working records; active main-process authorization needs verification |
| 02_audit_workflow_tables.sql | audit_procedures, procedure_assignees, checklist items, evidence_files, evidence_links, risks, review_notes, compliance_applicability, materiality_risk_assessment, notifications | Procedures, evidence and review records must stay within the engagement |
| 03_audit_program_tables.sql | audit_programs_new, audit_program_sections, audit_program_boxes, audit_program_attachments, engagement_letter_templates | Program hierarchy and letter templates; do not confuse templates with engagement execution |
| 04_audit_report_tables.sql | setup, content, documents, versions, comments, evidence, exports, key audit matters, CARO libraries and responses, IFC content | Saved report sections and exports need a consistent source snapshot and review history |
| 05_trial_balance_tables.sql | trial_balance_lines, engagement_trial_balance_header and lines | schedule_iii_config and the tb_new_* tables were removed in T-019 (dropped at start-up only when empty, after a backup). The remaining tables have no writer in the active UI (GAP-17) |
| 10_fsg_tables.sql | Financial Statement Review: entities (= clients), entity_periods (client financial year), trial_balances, tb_rows, mapped_tb, mapping rules, notes, depreciation, statements and year documents (39 tables) | Integer keys; linked to VERA by entities.client_id and entity_periods.engagement_id. Converted from PostgreSQL; see [FINANCIAL_STATEMENT_REVIEW.md](FINANCIAL_STATEMENT_REVIEW.md) |
| 04_audit_report_tables.sql (addition) | CARO Reporting Tool workspace per engagement: caro_tool_workspaces (JSON state), separate from caro_clause_responses | Read by the Export tab through the finished text saved in state.report; custom wordings are in localStorage, not the database |
| 11_caat_tables.sql | CAAT Tools workspace per engagement: caat_workspaces (JSON state) and caat_source_files (source files as base64) | Engagement-scoped through engagement_id; added by T-024, see [CAAT_TOOLS.md](CAAT_TOOLS.md) |
| 06_going_concern_tables.sql | workpapers, checklist items, net worth, profitability, borrowings, cash flows, ratios | Table presence does not verify a live completed workpaper flow |
| 07_rule_engine_tables.sql | AILE rule sets and mapping rules; group, keyword, override and validation rules | Distinguish stored rules from static classification data and user overrides |
| 08_template_system_tables.sql | standard programs/procedures, template checklist/evidence, FS templates, activity_logs, audit_trail, Tally bridge, feedback | Local mutable logs are not demonstrated immutable evidence |
| 09_tax_audit_tables.sql | client GSTINs, statutory versions, tax-audit engagements, clause responses/evidence, acceptance, qualifications, review notes, exports | Version key and assessment year affect interpretation and output |

The exact declared table names are in inventory.json. It is generated from SQL declarations and excludes tables created only by runtime migrations. Inspect main.cjs for the latter. This summary is complemented by the complete declared-schema field catalogue. It is not proof that effective runtime migrations, UI fields, foreign keys and indexes all agree or are adequate.

## Existing conventions

IDs are commonly text. Some objects and arrays cross IPC and are JSON-serialised. Boolean values can become SQLite integers. The active client's result wrapper returns data and error; some operations execute via a thenable chain and others call execute explicitly. `src/integrations/sqlite/client-ipc.ts` (an unused alternative client) was removed in T-020; `client.ts` is the only client.

Auth stores password hashes with bcrypt. The active process tracks the signed-in user in memory. React's remembered email and selected engagement are convenience state, not authority to read records. Inspect each payload's engagement_id and ownership, including indirect links through procedure or report IDs.

## Required contract for a changed field

T-023 adds nullable TEXT `firm_settings.place` for the firm's default financial-statement signing place, edited in both VERA firm settings screens. Existing rows receive NULL through a backup-before-ALTER startup migration; no identity or financial balance changes. Per-export edits do not write the profile. Contract, provenance and recovery evidence: [T023_FIRM_SIGNING_PLACE.md](T023_FIRM_SIGNING_PLACE.md).

Document field name and type, nullability and default, owning table, foreign key, user meaning, source, units and sign, permitted values, read and write paths, validation, migration, and tests. For financial amounts state whether the number is source signed value, debit/credit movement, display magnitude, or scaled presentation. Do not apply display scaling to stored source balances.

## Upgrade and recovery

Startup CREATE TABLE IF NOT EXISTS does not upgrade an existing table's columns. Any schema change needs an idempotent upgrade path and a retained old-database fixture. Verify row counts, key relationships and financial totals before and after upgrade. Test interruption and rerun behaviour. Never delete audit_assistant.db to make an upgrade pass.

A recovery plan must cover the database consistently with WAL state, evidence files, and required renderer settings. A live file copy without SQLite-consistent backup handling can be incomplete. Restore into an isolated profile, open records and files, compare totals, and record the result. An approved backup/restore facility has not been established by this review.
