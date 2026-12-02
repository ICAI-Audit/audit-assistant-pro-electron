# SQLite schema

ICAI VERA keeps its data in one local SQLite database, `audit_assistant.db`
under Electron `userData`. This folder holds only the schema files that create
it.

## How the database is created and upgraded

- `electron/main.cjs` opens the database with `better-sqlite3` and executes
  the files in `schema/` in the order listed there, on every start. Every
  statement is idempotent (`CREATE TABLE IF NOT EXISTS`,
  `CREATE INDEX IF NOT EXISTS`, `CREATE TRIGGER IF NOT EXISTS`).
- Changes to an installed database (new columns, data repairs) are applied by
  the migrations in `electron/` (for example `electron/db-migrations.cjs`) and,
  for Financial Statement Review, by `electron/fsg/db/schema.js`
  (`tryClaimMigration` records one-time work in `schema_migrations`).
- Never reset an existing database to fix a schema problem; see `AGENTS.md`.

## Schema files (`schema/`)

| File | Contents |
|------|----------|
| `01_core_tables.sql` | Profiles, roles, firms, clients, engagements |
| `02_audit_workflow_tables.sql` | Procedures, evidence, risks |
| `03_audit_program_tables.sql` | Audit programmes, sections, boxes |
| `04_audit_report_tables.sql` | Reports, CARO, KAM |
| `05_trial_balance_tables.sql` | Trial balance support tables |
| `08_template_system_tables.sql` | Templates, logs, feedback |
| `09_tax_audit_tables.sql` | Tax audit set-up, Form 3CD clauses, evidence links |
| `10_fsg_tables.sql` | Financial Statement Review (FSG) tables |
| `11_caat_tables.sql` | CAAT workspaces |
| `12_permanent_file_tables.sql` | Permanent file |
| `13_engagement_records.sql` | Engagement records |

The packaged application ships this folder as `sqlite/schema` (see `build` in
`package.json`).

## History

The earlier stand-alone toolkit in this folder (`init-database.ts`,
`database-manager.ts`, `access-control.ts`, `migrate-from-supabase.ts`,
`package.json.example`) was an unused parallel initialisation path from the
Supabase-to-SQLite migration and was removed (DB-07). The application never
imported it; authorization is enforced in `electron/sqlite-authorization.cjs`.
