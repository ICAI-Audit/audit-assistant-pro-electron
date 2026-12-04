# PAF migration, backup and rollback plan

Proposed.

## Runner

`electron/permanent-file/migrations/NNN-name.cjs`, applied in order at start-up after the existing schema and upgrades, recorded in `paf_schema_migrations`. The existing five-table creation stays as is and is migration 0. The runner never adds names to the existing all-or-nothing `TABLES` list.

## Sequence

1. Pre-flight: integrity check, foreign key check, free space, detect partial state.
2. Backup: `VACUUM INTO` (consistent with WAL) plus copy of `files/permanent-file` and a manifest of every file (key, size, SHA-256); verify the manifest and open the copy read-only. No backup, no migration.
3. Baseline counts and a digest of IDs, categories, numbers, versions, storage keys, checksums, links.
4. Each migration in one `BEGIN IMMEDIATE` transaction including its record row.
5. Verification: counts and digests unchanged; `foreign_key_check` empty; `integrity_check` ok; every version file present; references reconcile.
6. On failure: transaction rolls back; Permanent File shows a maintenance message; other modules start.

| Migration | Content |
| --- | --- |
| 001 | migration table, audit events, grants, revisions |
| 002 | added columns, unique indexes, assembly, evidence, legacy links (all `unresolved`), immutability triggers |
| 003 | verification, review, queries, policy |
| 004 | retention, holds, disposal, integrity, recent access |
| 005–010 | entity; ownership; registrations and reports; relationships, observations, appointments; properties; requirements |
| later | encryption, only after its own approval |

## Data treatment

Existing rows are not rewritten. Branch strings are copied into unparsed locations. Legacy verification values stay. No verifier, reviewer, date, effective date, sensitivity or link version is invented. Single-version legacy links are shown as suggestions for bulk confirmation by an authorised user (OD-07).

Index precondition: `engagements(id, client_id)` is unique because `id` is the primary key. Existing cross-client legacy links are reported, left in place and cannot be confirmed.

## Interrupted migration

SQLite rolls back the open transaction; restart repeats pre-flight and continues from the recorded version. File steps (backup copy, later encryption) write to new names and are repeatable.

## Rollback

Before approval to use: close the application, keep the failed database and files aside, restore the matched database and files from the backup manifest, reinstall the previous build, verify checksums and counts. After users have entered data, rollback loses that data: fix forward instead. The previous build ignores the new tables but its metadata save would be blocked by the legacy-link trigger and engagement reassignment by new keys; downgrade without restore is unsupported.

## Backup content (A09)

Whole database, `files/` (all modules, OD-08), manifest with checksums, application and migration versions, wrapped recovery material kept in a separate item. Restore only into a chosen empty folder; the verify step compares integrity, foreign keys, counts and every checksum, then opens sample documents. The live profile is never the restore target.
