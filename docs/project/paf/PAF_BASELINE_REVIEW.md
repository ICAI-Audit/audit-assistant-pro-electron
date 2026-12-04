# PAF baseline review

Status: Stage 1 discovery, 1 December 2026. No application source, schema, database or Git state was changed. Package index: [approval report](PAF_APPROVAL_REPORT.md).

## 1. Baseline identity

| Item | Value |
| --- | --- |
| Archive | `auditAssistant_01122026_1816.zip` (parent folder of the checkout) |
| SHA-256 | `361de5c6a74725018697f866e9887744f4a5f4d6aeff2f18c4bc466539d6877f` |
| Size | 222,808,613 bytes; 3,097 entries |
| File time | 1 December 2026, 18:16 |
| Matching source | Equal to commit `c7d158b` for the sampled files except `src/modules/fsg/components/TrialBalance/ActualTBTable.jsx`; it contains no `.git` folder or `node_modules`. It is not an exact image of any one commit. |
| Checkout at start of review | Branch `ui-redesign`, HEAD `23be400`, with an **uncommitted merge** of `8561beb` (12 staged paths). At 19:09 HEAD was `d9349b4` with a further merge of `0ab9111` in progress, made outside this review |
| Archive against checkout | 14 differences: records, `electron/main.cjs`, FSG statement rows (T-106), one FSG test script and `ActualTBTable.jsx`. **No Permanent File file differs.** |

Findings about the archive itself: it contains `.env` and `_archive/backups/tally_tb_database.db`. Neither was opened. The owner should confirm that the archive holds no secret or client data before it is shared.

Branch and backup: Policy 06 allows the implementation branch only after approval, so none was created. The archive plus Git history is the source backup. No database was read or backed up, because discovery used schema files and synthetic databases only; a database backup is the first step of Stage 4.

## 2. Confirmed architecture

| Layer | Observed |
| --- | --- |
| Shell | Electron 40, main process `electron/main.cjs` (2,667 lines in the archive), preload `electron/preload.cjs`; `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true` |
| Renderer | React, TypeScript and Vite; Financial Statement Review is JavaScript in `src/modules/fsg` |
| Database | better-sqlite3, `audit_assistant.db` in Electron `userData`; `foreign_keys=ON`, `journal_mode=WAL`, `synchronous=NORMAL` (`electron/main.cjs:85-87`) |
| Schema | 11 files in `sqlite/schema` applied at start-up; ad hoc upgrade functions in `main.cjs`. **No versioned migration framework** |
| Files | `userData/files/<bucket>`; Permanent File in `userData/files/permanent-file` with random UUID names |
| Permanent File IPC | One channel, `permanent-file:request`, registered at `electron/main.cjs:836` |
| Generic data IPC | `sqlite-query`, authorised by `electron/sqlite-authorization.cjs`; it denies all `permanent_file_*` tables |
| Deployment | Single Windows profile, local database. Several application accounts share it. No server and no LAN sharing (T-092 leaves LAN open) |

## 3. Authentication and authorisation

- Accounts: `profiles` with bcrypt hashes (cost 10); roles in `user_roles`: admin, partner, manager, senior, staff.
- Session: one process-wide variable, `currentAuthenticatedUserId`; no expiry or idle timeout; cleared by logout or exit.
- Account status is re-read on every request (`getAuthorizationContext`), so deactivation takes effect at once.
- `isTrustedRendererEvent` (`electron/main.cjs:796-801`) checks only that the sender is alive. It does not check the frame or origin.
- Self-registration: the `signup` action accepts any caller; the first account is Admin, later ones Staff (`electron/main.cjs:856-898`).
- Permanent File access: Admin sees every client; everyone else needs an assignment to **any** engagement of the client (`electron/permanent-file/authorization.cjs:12-21`). Partners get no global access here.
- No action-level permission: whoever can see a client can upload, verify, reject, relink, edit entity details and end history. Only client master editing needs Manager or above.

## 4. Engagement finalisation

**There is no engagement finalisation mechanism.** `engagements.status` is `planning`, `fieldwork`, `review` or `completion` (`sqlite/schema/01_core_tables.sql:126`), freely updatable, with no lock, date or protection. Partial, module-only locks exist:

| Mechanism | Scope |
| --- | --- |
| `entity_periods.is_final` / `locked` | Financial Statement Review periods |
| `tax_audit_*` `locked` | Tax Audit; documented as a screen-level lock (GAP-25) |
| `audit_report_setup.locked`, `report_date`; `audit_report_main_content.is_finalized` | Audit report |
| `evidence_files.locked`, `approval_stage` | Audit evidence vault, not Permanent File |

## 5. Existing Permanent File functionality

| Area | Works and is to be retained | Limits |
| --- | --- | --- |
| Documents | Categories PF-01 to PF-15, references, immutable version files, SHA-256 and size check on download, 25 MiB limit, exclusive file creation, rollback on failed upload, search filters | Links and expiry at document or free metadata level; backend accepts any file type |
| Preview and download | PDF and image preview, download | Not recorded; PDF preview in an empty-sandbox iframe not verified |
| Entity | Client master edit (Manager+), trade name, incorporation date, TAN, branches, group details, audit partner; GSTIN-to-PAN reconciliation | No history; `incorporationPlace` and `keyPersonnel` have no edit field |
| Ownership history | Effective-dated records of nine kinds, overlap check, year-end comparison, PDF and Excel export | Free-text details; no shares, DIN or ratios |
| Storage | Warning for orphaned, missing or unexpected files | Checks presence only, not content |

## 6. Existing database schema

Created on first Permanent File request by `electron/permanent-file/migration.cjs`, after a `VACUUM INTO` backup of the database only.

| Table | Key columns and constraints |
| --- | --- |
| `permanent_file_entities` | PK `client_id` → `clients` RESTRICT; text fields; `branches_json` |
| `permanent_file_people` | PK `id`; `client_id` → `clients`; `subject_id`, `kind`, `effective_from`, `effective_until`, `attributes_json`, `recorded_by/at`; CHECK until > from |
| `permanent_file_documents` | PK `id`; `client_id`, `category`, `document_number`; UNIQUE (client, category, number) |
| `permanent_file_versions` | PK `id`; `document_id`; `version`, `storage_key` UNIQUE, `size_bytes`, `sha256`, `verification_status`, `reviewed_date`, `expiry_date`, `document_year`, `keywords`, `uploaded_by/at` |
| `permanent_file_engagements` | PK (`document_id`, `engagement_id`) — **no version** |

The upgrade is all-or-nothing on exactly these five tables: a partial set raises an error (`migration.cjs:85-88`).

## 7. Confirmed defects

Line numbers refer to the baseline archive.

"Reproduced" means observed on 1 December 2026 against the real `main.cjs` of the baseline archive, in a new temporary profile with synthetic data.

| ID | Severity | Defect | Evidence |
| --- | --- | --- | --- |
| BD-01 | **Critical** | Anyone at the sign-in screen can register, create an engagement for any client, and thereby read, download and mark verified that client's Permanent File | `main.cjs:856-898`, `:1158-1191`; `sqlite-authorization.cjs:70-73`, `:174-177`; `permanent-file/authorization.cjs:15-21`. Reproduced end to end |
| BD-02 | **Critical** | An assigned user can change an engagement's `client_id`, moving access (and any document links) to another client | `sqlite-authorization.cjs:450` protects only `id`, `created_by`; used by `DataIntegrityPanel.tsx:245-251`. Code inspection |
| BD-03 | High | Future expiry dates are rejected | `permanent-file/ipc.cjs:74-77`; `DocumentMetadata.tsx:65`. Reproduced. `scripts/test-permanent-file-ipc.cjs:151-153` asserts the wrong rule |
| BD-04 | High | Future-dated planned appointments and end dates are rejected | `records.cjs:50-51,103`; `History.tsx:197-198`; `validation.ts:20-21` |
| BD-05 | High | Engagement links are per document; a new version silently changes what a past engagement appears to rely on | `migration.cjs:71-75`; `ipc.cjs:36-40` |
| BD-06 | High | Saving metadata deletes and rewrites all links, with no finalisation check, reason or history | `ipc.cjs:91-93` |
| BD-07 | High | Verification and metadata are overwritten without the acting user; any assigned role may verify | `ipc.cjs:71-99`. Reproduced (self-registered Staff verified) |
| BD-08 | High | Entity details and client master are overwritten without history; ending a record stores no user or reason | `entities.cjs:75-80,99-109`; `records.cjs:107-108` |
| BD-09 | High | The existing `audit_trail` and `activity_logs` accept inserts naming any user | `sqlite-authorization.cjs:200-202`; only `created_by` is forced (`main.cjs:1167`). Reproduced |
| BD-10 | Medium | The constitutions Private Limited Company and Unlisted Public Company (T-105) cannot be saved from Permanent File | `entities.cjs:47-52` against `src/data/constitutionTypes.ts:3-4`. Reproduced |
| BD-11 | Medium | No server-side file type check | `documents.cjs:23-31`; the type list is only in the renderer |
| BD-12 | Medium | Downloads and previews leave no access record | `ipc.cjs:67-70` |
| BD-13 | Medium | Backups before upgrade exclude document files; no backup or restore feature (GAP-10, GAP-30) | `migration.cjs:95-98` |
| BD-14 | Medium | No encryption of database, documents or backups | Source search found none outside PDF Tools |
| BD-15 | Low | The admin "archive engagement" action writes a status the table's CHECK forbids (outside PAF; not to be changed without approval) | `DataIntegrityPanel.tsx:329`; schema line 126. Code inspection |
| BD-16 | To verify | PDF preview may be blank in `sandbox=""` iframe | `PermanentFile.tsx:159` |

BD-01 and BD-02 are present in the current application today, independently of this project.

## 8. Baseline test results

Run on 1 December 2026 on an extracted copy of the archive (dependencies linked from the checkout), Windows 11, Node 24, synthetic data and temporary profiles. Results are recorded in section 8 of the [approval report](PAF_APPROVAL_REPORT.md#18-baseline-test-results).
