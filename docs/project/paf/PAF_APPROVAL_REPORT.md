# PAF implementation readiness and specification approval report

1 December 2026. Task ID not yet allocated (a concurrent merge on 1 December 2026 took T-110). **Approved by the owner on 2 December 2026 with the exceptions in the open decisions document (encryption deferred; domain reviewer and review policy still open). Implementation may start on unblocked steps.**

Readiness: **not ready to implement** the package until the blocking decisions in section 19 are answered. Two critical access defects (BD-01, BD-02) were found; on the owner's instruction they are fixed on branch `fix/engagement-client-access` (uncommitted, so the current application still has them).

## Decision status

| Status | Items |
| --- | --- |
| Approved | Packages A–M requirements as written; Policies 01–06; exclusions |
| Proposed | Every design, matrix, table, contract, screen, period rule and sequence in this package |
| Blocking | OD-01, 02, 03, 04, 05, 06, 08, 09, 17, 20 |
| Non-blocking | OD-07, 10–16, 18, 19, 21, 22 |
| Excluded | The list in [approved scope](PAF_APPROVED_SCOPE.md) |

## 1. Architecture
Offline Electron 40 desktop; React/TypeScript renderer; better-sqlite3 database and evidence files in the Windows profile; one Permanent File IPC channel; ad hoc start-up upgrades. [Detail](PAF_BASELINE_REVIEW.md#2-confirmed-architecture).

## 2. Baseline and checksum
`auditAssistant_01122026_1816.zip`, SHA-256 `361de5c6a74725018697f866e9887744f4a5f4d6aeff2f18c4bc466539d6877f`. It differs from the checkout in 14 paths, none in Permanent File. When the review started the checkout (`ui-redesign`, `23be400`) had an uncommitted merge; further merges were made during the review.

## 3. Existing Permanent File functions
Document categories, versions, references, checksum-verified download, preview, search; client master and extra entity details with GSTIN reconciliation; effective-dated ownership history, year comparison, PDF and Excel export; storage warning. [Detail](PAF_BASELINE_REVIEW.md#5-existing-permanent-file-functionality).

## 4. Database
Five `permanent_file_*` tables; engagement links are per document. [Schema](PAF_BASELINE_REVIEW.md#6-existing-database-schema).

## 5. Authentication and authorisation
Local bcrypt accounts, five roles, one process session without expiry, open self-registration; Permanent File access by client assignment only. [Detail](PAF_BASELINE_REVIEW.md#3-authentication-and-authorisation).

## 6. Finalisation
None at engagement level. Proposed minimum: a Permanent File assembly record that protects PAF evidence only (OD-03).

## 7. Confirmed defects

| ID | Severity | Defect | Location |
| --- | --- | --- | --- |
| BD-01 | Critical | A self-registered account can give itself any client's Permanent File | `electron/main.cjs:856-898,1158-1191`; `permanent-file/authorization.cjs:15-21` |
| BD-02 | Critical | An assigned user can move an engagement to another client | `electron/sqlite-authorization.cjs:450` |
| BD-03 | High | Future expiry rejected | `permanent-file/ipc.cjs:74-77`; `DocumentMetadata.tsx:65` |
| BD-04 | High | Planned appointment dates rejected | `records.cjs:50-51,103`; `History.tsx:197-198` |
| BD-05 | High | Evidence links not tied to a version | `migration.cjs:71-75` |
| BD-06 | High | Links silently rewritten | `ipc.cjs:91-93` |
| BD-07 | High | Verification without identity or permission | `ipc.cjs:71-99` |
| BD-08 | High | Overwrites without history | `entities.cjs:75-80,99-109`; `records.cjs:107-108` |
| BD-09 | High | Existing audit trail can be forged | `sqlite-authorization.cjs:200-202` |
| BD-10 | Medium | Two new constitutions cannot be saved | `entities.cjs:47-52` |
| BD-11–14 | Medium | No server file-type check; no access log; no file backup; no encryption | [detail](PAF_BASELINE_REVIEW.md#7-confirmed-defects) |
| BD-15–16 | Low / to verify | Archive status violates schema; PDF preview sandbox | same |

Reproduced at runtime with synthetic data: BD-01, BD-03, BD-07, BD-09, BD-10. The rest are from code inspection.

## 8–11. Traceability
[Matrix](PAF_REQUIREMENT_TRACEABILITY_MATRIX.md): 72 requirement rows, with a [crosswalk](PAF_REQUIREMENT_TRACEABILITY_MATRIX.md#crosswalk-from-the-101-feature-list) from all 101 features in the supplied CSV (to be confirmed, OD-01). Counts below are requirement rows.

| Report item | Class | Count | Rows |
| --- | --- | --- | --- |
| 9 | Exists, retain | 2 | A01, C08 |
| 10 | Modify: correct | 3 | A02, C02, M05 |
| 10 | Modify: enhance | 19 | A05, A06, A08, A10, C01, C03, C04, C05, D02, E01, E04, E05, E07, E08, F03, L01, M08, M09, M10 |
| 19 | Needs approval first | 3 | A04, I02, M07 |
| 11 | New | 45 | all other rows |

Working functions to retain beyond these rows: everything in section 3 and all unselected history kinds and categories.

## 12. Dependencies
DEP-01 to DEP-10, notably changes in `main.cjs`, `sqlite-authorization.cjs`, the Clients and Financial Statement Review writers, and one existing test. No new package. [Detail](PAF_DEPENDENCIES_AND_SCOPE_CONFLICTS.md).

## 13. Conflicts
Thirteen, with minimum resolutions; the material ones are C-01 (access fix changes application behaviour), C-02 (no finalisation), C-03 (no migration framework), C-05 (partners can assign themselves), C-07 and C-08 (limits of a local audit trail and of disposal). [Detail](PAF_DEPENDENCIES_AND_SCOPE_CONFLICTS.md#conflicts-and-minimum-resolutions).

## 14. Professional gaps outside scope
Risk assessment, full related-party work, deficiency communication, acceptance and independence, controls, policies, litigation, engagement quality review, locks over other modules' working papers, data-protection notices. SQC 1 continues; SQM 1 and 2 deferred without a new date. [Mapping](PAF_ICAI_COMPLIANCE_MAPPING.md).

## 15. Migration and recovery
Backup of database and files with manifest, additive versioned migrations in transactions, digests of existing IDs and checksums before and after, legacy links marked unresolved, restore only into an empty folder. [Plan](PAF_MIGRATION_AND_ROLLBACK_PLAN.md).

## 16. Encryption
Recommended: option B (all PAF documents and sensitive PAF fields, encrypted backups), AES-256-GCM, per-file keys under a master key protected by Windows and by a separately kept recovery key. Core client data remains plain. [Design](PAF_ENCRYPTION_AND_RECOVERY_DESIGN.md).

## Specification summary

| Topic | Proposal | Document |
| --- | --- | --- |
| Screens | One page, twelve sections, partner view | [UI](PAF_UI_SCREEN_SPECIFICATIONS.md) |
| Database | Five tables kept; 46 `paf_` tables; additive | [Design](PAF_DATABASE_DESIGN.md) |
| IPC | Same channel; existing actions compatible; typed new actions | [IPC](PAF_IPC_SPECIFICATIONS.md) |
| Permissions | 18 actions by 5 roles with recorded grants | [Matrix](PAF_SECURITY_AND_PERMISSION_MATRIX.md) |
| Review | Separate verification and review; policy classes | [Lifecycle](PAF_DOCUMENT_LIFECYCLE.md) |
| Completeness | Policy 01; optional excluded; "Not assessed"; 15/18 = 83.33% | [Functional](PAF_FUNCTIONAL_SPECIFICATIONS.md#6-dashboard) |
| Retention | Report date + 7 years, latest obligation, holds, approved disposal | [Policy](PAF_RETENTION_AND_DISPOSAL_POLICY.md) |
| Acceptance tests | Named cases for every area | [Tests](PAF_TEST_CASES.md) |

## 17. Phases
Access fix first, then dates, migration and backup, audit, evidence; review and security; registers; dashboard; verification and release. [Roadmap](PAF_DEVELOPMENT_ROADMAP.md).

## 18. Baseline test results

Run 1 December 2026 on the extracted archive (Windows 11, Node 24.22.1, synthetic data, temporary profiles).

| Check | Result |
| --- | --- |
| Six Permanent File Node test files | 33 passed, 0 failed |
| Permanent File native smoke; native modules smoke | Passed |
| Other Node tests (documentation checker, export options, GSTIN, development profile) | 18 passed |
| `vitest run src` | 4,810 of 4,813 passed; the 3 failures were PDF Tools time limits, and their three files passed 59/59 when rerun alone |
| Application type check | Passed |
| ESLint, Permanent File paths | Passed |
| Documentation check; T-003 authorisation | Passed; 28/28 |
| FSG integration | Passed (exit 0) |
| Repository ESLint | 471 errors, 75 warnings (existing) |
| FSG UI | Did not run: the harness needs Git history, which the archive lacks |
| CAAT UI | Stopped with "clients: Authentication required" (a start-up race recorded earlier in the project) |
| PDF Tools UI | 181 of 181 |
| Tax Audit UI | 300 of 301; the failure is a typing-speed limit (two of twelve keys above 100 ms, run alongside other work) |

The owner also supplied `BASELINE_TEST_LOG.txt`: 33 passed, with the same 33 test names as the six Permanent File files here. It records no command, date, runtime version or source checksum, and covers only those tests. Its two future-date tests pass because they expect rejection; one of them (`IPC rejects future module dates`) therefore locks in defect BD-03.

## 19. Decisions needed

| ID | Question | Recommendation |
| --- | --- | --- |
| OD-20 | Fix the two critical access defects now? | Yes |
| OD-01 | Is the supplied CSV the approved list of 101 features? | Yes |
| OD-04 | Accept the access-control changes outside Permanent File? | Yes |
| OD-03 | Accept a Permanent File-only finalisation record? | Yes |
| OD-02 | Encryption option? | B with recovery key |
| OD-05 | Review classes and first professional grant? | As proposed |
| OD-06 | One call in engagement creation for carry-forward? | Yes |
| OD-08 | Backup of the whole database and all files? | Yes |
| OD-09 | Who approves the document checklist? | A named CA reviewer |
| OD-17 | Who confirms SA 230, SQC 1 and NFRA periods? | Same or another named reviewer |

Non-blocking and future items: [open decisions](PAF_OPEN_DECISIONS.md).

## 20. Files proposed

**Created in this stage:** the 20 `PAF_*.md` documents and this report in `docs/project/paf/`. Project records (status, next tasks, handoff) are not yet updated: a merge was in progress.

**Stage 4, after approval.** Modify: `electron/permanent-file/*.cjs`; `electron/main.cjs` (registration, start-up migration, access and session changes, carry-forward, backup); `electron/sqlite-authorization.cjs`; `electron/preload.cjs` only if a bridge change proves necessary; `electron/fsg` auditee save (recorder); `src/pages/PermanentFile.tsx`; `src/modules/permanent-file/*`; `src/electron.d.ts`; `src/components/clients/ClientFormDialog.tsx`; `src/components/admin/DataIntegrityPanel.tsx` (message); `scripts/test-permanent-file-*.cjs`, `scripts/test-t003-authorization.cjs`; project records.
Create: `electron/permanent-file/{guard,audit,revisions,evidence,review,retention,disposal,backup,crypto,dashboard}.cjs`, `migrations/`, `registers/`; section components under `src/modules/permanent-file/`; new test scripts.

## Approval requested

Reply with approval or changes to this package and answers to section 19. Approval of the package does not approve encryption migration, removal of plain originals, or disposal of anything; each needs its own approval.
