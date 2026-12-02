# Security and database fix register (T-118, 2 December 2026)

Task T-118 is provisional. It implements the owner's decisions recorded in the "Action" column of `ICAI_VERA_Fix_Register_2026-12-02.xlsx`, which is kept outside the repository. The work is on branch `fix/security-db-register`. It has not been owner-accepted or UAT-tested.

Owner answers that clarified the sheet (2 December 2026):

| Question | Owner answer |
| --- | --- |
| How is the S-17 super-admin password set? | Set at install, one per computer, stored as a bcrypt hash |
| What does "permanent delete option" on DB-29 refer to? | Both items: move the localStorage records to the database, and give engagements an archive plus an Admin-only permanent delete |
| What scope for DB-21? | Round on write (2 decimals). No conversion to integer paise |
| How to remove orphan tables and columns? | Take a backup first, then drop only what is empty; keep and report anything that holds data |

## Security

| ID | Owner action | Done |
| --- | --- | --- |
| S-20 | Delete it | `supabase/` deleted: the admin-reset-password, send-invite and tally-bridge functions and the config |
| S-01 | Desktop app, no external evidence connection | No change |
| S-04 | Users with client/engagement access see only the permanent file; Partners/Admins have organisation-wide access | Engagements can be created only by a Manager or above. Only a Partner or Admin can change `client_id`. Partners now have organisation-wide Permanent File access (`electron/permanent-file/authorization.cjs`). The UI hides "New Engagement" for senior/staff |
| S-05 | Clients are created by Partners, Managers and Admins | Client insert was already Manager+. Public sign-up now works only for the first (admin) account of an install. Admins, Partners and Managers create users; a creator cannot grant a role above their own |
| S-17 | Hidden super-admin login for troubleshooting | "Support" login opened with Ctrl+Shift+Alt+S on the sign-in page. The password is set once per computer (minimum 10 characters, bcrypt cost 12). The profile is hidden from user lists and has admin rights |
| S-26 | As suggested | `xlsx` replaced by SheetJS 0.20.3 (CDN build). `npm audit fix` (no `--force`) took production findings from 35 to 8; the remaining 8 need major upgrades |
| S-02 | As suggested | Renderer `sandbox: true`. A Content-Security-Policy meta tag is added to the production build (`vite.config.ts`) |
| S-03 | As suggested | DevTools are disabled and removed from the menu when the app is packaged |
| S-08 | Keep Welcome@123; let users change it, not forced | "Change password" card in Settings → Security. New main-process action `change_password` |
| S-15 | As suggested | FSG general notes are sanitised on save (`sanitize-html`, main process) and on render/export (DOMPurify) |
| S-12 | As suggested | The `odbc-*` channels require a session. Port and financial-year inputs are validated. Tally hosts are limited to loopback, private IPv4 and LAN machine names (`electron/tally-guard.cjs`, also used by the FSG `tally:*` channels) |
| Supabase connections | Not used; delete | `@supabase/supabase-js` removed. `VITE_SUPABASE_*` removed from `.env`. **The old keys remain in git history**, and `.env` (with the GSTZen key) is still tracked (S-19 was marked Ignore) |
| Other S-items | Ignore | No change |

## Database

| ID | Done |
| --- | --- |
| DB-01 | A schema statement that fails is retried after the migrations. If it still fails, start-up stops with the statement and error |
| DB-02 | `electron/db-migrations.cjs`: numbered migrations keyed on `PRAGMA user_version`, one transaction each, with a `VACUUM INTO` backup before any pending step. "Ensure" steps run on every start |
| DB-03 | The letter-template rebuild takes a backup, exports rows with retired types to JSON, follows the 12-step ALTER procedure and checks foreign keys |
| DB-05 | Permanent File tables declared in `12_permanent_file_tables.sql` with CHECKs. `fsg_branches` declared in `10_fsg_tables.sql` with a foreign key and triggers |
| DB-06 / DB-06b | New `13_engagement_records.sql` declares `ifc_clause_library`, `ifc_control_responses` and `ifc_report_content`. Columns added: `caro_clause_responses.version_number` and `review_notes.unlock_reason` |
| DB-07 | Dead `sqlite/*.ts` init paths deleted; only `sqlite/schema` is packaged |
| DB-10 | The generic insert, upsert and update each run in one transaction; the engagement and its owner assignment are written together |
| DB-11 | Users cannot be deleted (trigger); they are deactivated |
| DB-12 | Engagement delete is now an archive (`deleted_at`/`deleted_by`, Manager+) with restore. An Admin-only permanent delete (`engagement:permanent-delete`) removes the engagement, its cascaded rows, its Permanent File links and its evidence folder. A trigger refuses deleting a non-archived engagement |
| DB-13 | Delete policy: see below |
| DB-14 | A client with engagements cannot be deleted. An engagement cannot lose its client |
| DB-15 / DB-16 | Triggers check that 47 "who acted" columns refer to an existing user, and that the tax-audit `statutory_version` exists. Placeholders `''` and `'system'` are allowed |
| DB-18 | Unique indexes: client PAN and CIN (case- and space-insensitive, active clients), engagement per client + FY + type, FY code, partner membership number and PAN, TB lines, TB versions, firm FRN, signatory membership number |
| DB-19 | Allowed-value triggers on 18 closed-list columns and the main boolean flags. Free-text columns stay unconstrained: notification type, tax-audit assessee status and imported risk ratings |
| DB-20 | Evidence must belong to an engagement. An engagement keeps its client |
| DB-21 | Amounts written through the query layer are rounded to 2 decimals in JS. Existing amounts are rounded once. SQLite's `round()` is not used because `round(1.005, 2)` gives 1.0. FSG tables are not rounded; FSG keeps its 0.005 tolerance |
| DB-22 | Stored `YYYY-MM-DD HH:MM:SS` values are converted to ISO-8601 UTC. Triggers and schema defaults use `strftime('%Y-%m-%dT%H:%M:%fZ','now')`. Financial-year labels (`FY 2024-25` vs `2024-25`) are **not** normalised; this needs an owner decision because display and FSG matching depend on them |
| DB-24 | Indexes on core and FSG foreign-key columns |
| DB-27 | Append-only `audit_log`, written by triggers on 20 tables. The actor comes from `app_session`, which only the main process sets. `audit_trail` is now append-only. The main process sets `performed_by`/`user_id`. FSG `tb_adjustment_log.changed_by` is recorded. Managers and above see it in Audit Trail → Data changes |
| DB-28 / DB-28b | The FSG boot repair runs once, inside a transaction, and skips locked, final and hand-fixed rows. The outer-alias `ORDER BY` was rewritten in 3 places, with an equivalence check |
| DB-29 | Acceptance checklist, independence and confidentiality declarations, procedure assignments, letter drafts and the template sync flag are moved from localStorage to `engagement_records`. Each moves once, on first open |
| Ignored rows | DB-04, DB-08, DB-09, DB-17, DB-23, DB-25, DB-26, DB-30, DB-31: no change |

### Guards on existing data

A guard (unique index or trigger) is installed only when existing data already complies. Otherwise:

- the conflict is recorded in `schema_integrity_issues`, and the start-up log shows it;
- the guard is installed on a later start, once the data is clean.

No existing data is changed to satisfy a guard.

### Delete policy (DB-13)

| Object | What happens |
| --- | --- |
| User | Never deleted, only deactivated |
| Client | Cannot be deleted while it has engagements |
| Engagement | Archived first. Permanent delete is Admin-only and cascades to its workpapers. The client's Permanent File documents stay; only their links to the engagement are removed |
| Audit trail and audit log | Append-only |

## Orphan register (sheet 4)

Migration 2 removes the following from both new and existing databases. Existing databases get a backup first.

- **37 unused tables plus `evidence_links`.** A table is kept, and reported as `orphan_table_kept:<table>`, if it holds rows or if any table that stays references it. The rule applies all the way up the reference chain.
- **47 unused columns.** A column is dropped only when it holds nothing but default values. Otherwise it is reported as `orphan_column_has_data:<table.column>`.
- `review_notes` is rebuilt without its foreign key to the unused `audit_procedures`.

Kept, with the reason:

| Column | Why it stays |
| --- | --- |
| `engagements.firm_id`, `profiles.firm_id` | Foreign-key columns of core tables. Dropping them needs a table rebuild |
| `schema_migrations.applied_at` | FSG migration bookkeeping |

Wired up instead of dropped:

| Column | Where it is shown |
| --- | --- |
| `audit_trail` | Kept as written history; the new data-change log is shown on the Audit Trail page |
| `client_gstins.taxpayer_type` | GSTIN list |
| `caat_source_files.size_bytes` | CAAT header |

Sheet 5 (low-confidence) was marked Ignore.

## Also fixed while doing the above

| Problem | Fix |
| --- | --- |
| Review notes wrote status `'cleared'`, which the CHECK rejected | They now write `'resolved'` |
| Notifications to other users were refused | Now allowed; each user can still read only their own |
| The add-user list offered a `viewer` role that the server never accepted | Removed |

## Not done / needs the owner

| Item | What is needed |
| --- | --- |
| Remaining `npm audit` findings | `tar` and `node-pre-gyp` (via bcrypt 5 and odbc), react-router 7, zod 4, exceljs and uuid. All need major upgrades |
| `xlsx-js-style` 1.2.0 | Still parses uploaded files in FSG. It is a fork of the old SheetJS line |
| Keys in git history | `.env` history still holds the Supabase anon key; the GSTZen key is still tracked. Rotate them if they are live |
| Financial-year label normalisation | Owner decision needed (DB-22) |
| Packaged installer | Not built. Not checked: CSP under the installer, sandbox, DevTools off, support login set at install |
| Owner UAT of the new screens | Archive tab, permanent delete, Change password, support login, Audit Trail → Data changes |

## Tests

- `npm run test:db-migrations` (new `scripts/test-db-migrations.cjs`): builds an old database from the baseline schema files with sample data, upgrades it and checks the migrations, guards, rounding and timestamps. It also checks a fresh install and an idempotent restart.
- Updated to the owner decisions:
  - `scripts/test-permanent-file-authorization.cjs` and `scripts/test-fsg-integration.mjs`: partners have organisation-wide access.
  - `scripts/test-t003-authorization.cjs`: second sign-up refused; users created by an admin.
  - `scripts/test-fsg-ui.cjs`: the engagement TB tables are gone.
- The results of this session's run are in [current status](CURRENT_STATUS.md) and the [handoff](SESSION_HANDOFF.md).
