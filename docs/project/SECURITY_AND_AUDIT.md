# Security and audit controls

This record is code-grounded verification against active Electron handlers. It is not a penetration test or legal certification.

## Active path and remediation scope

- Active handlers: `electron/main.cjs` + `electron/preload.cjs`.
- Data path: renderer IPC to local SQLite (`audit_assistant.db` under Electron `userData`) and local evidence files under `userData/files`.
- Remediation delivered in `electron/main.cjs` and `electron/sqlite-authorization.cjs`.
- Isolated evidence harness: `scripts/t003-electron-entry.cjs`, `scripts/test-t003-authorization.cjs`.

## Current control matrix (post-remediation)

| Case | Expected policy | Actual behavior | Classification |
| --- | --- | --- | --- |
| Global Search (`search:global`, T-139) | Read-only; names and typed text (review notes, risks, Audit Execution box content, tax audit remarks) only of assignments the user is assigned to (Admin and Partner: all), files of those assignments, and Permanent File documents of a client with such an assignment; archived assignments excluded; restricted Permanent File documents only with the module's `sensitive` capability; the access clause is inside every query and a snippet comes only from a row the user may open; no count or hint of hidden rows | `electron/global-search.cjs` and `electron/global-search-text.cjs`: fixed SQL with bound values; refuses without a session (`Authentication required.`); other failures return a fixed message; 68 cases in `scripts/test-global-search.cjs` and `scripts/test-global-search-text.cjs` with the real authorization context; the four typed sources also run once on the real driver (better-sqlite3 under Electron's node) in a probe | Enforced |
| Unauthenticated and post-logout SQLite reads | Deny protected table access | `sqlite-query` returns `Authentication required.` | Enforced |
| Role-protected core updates | Staff denied; manager/admin allowed per approved mapping | Staff client update denied; manager and admin update allowed | Enforced (per scoped policy) |
| Cross-engagement list/read/write | Restrict non-partner/admin users to assigned engagements | Staff list is filtered to assigned engagement; forged cross-engagement update/delete denied | Enforced |
| Protected role-field changes | Deny non-admin role edits and self-escalation | Staff self-role escalation denied | Enforced |
| Indirect evidence links | Prevent cross-engagement procedure↔evidence links | Cross-engagement insert blocked; cross-engagement read path blocked | Enforced |
| Unfiltered bulk update/delete | Deny update/delete without filters | Both operations rejected with filtered-only error | Enforced |
| Evidence file path/save/download/delete | Require auth + engagement ownership metadata | All four operations denied when unauthenticated; engagement ownership enforced | Enforced |
| Evidence metadata claiming another engagement's path (review finding 1) | `file_path` must be relative, normalized, unique (case-insensitive) and inside `<engagement_id>/`; `file_path` is immutable | Reproduced before the fix (insert, re-point, traversal, duplicate accepted; foreign bytes downloaded and overwritten). Now rejected; file handlers resolve only a single canonical record | Enforced |
| Child parent-key moves (review finding 2) | Prospective post-change row must stay in an accessible engagement; applies to update and upsert | Reproduced before the fix (checklist item and evidence link moved to engagement B). Now rejected; same-value key writes still pass | Enforced |
| Trial balance tables (review finding 3) | Assigned users read/write their engagement's `engagement_trial_balance_header`/`_lines`; header and line engagement must match | Reproduced before the fix (absent from mapping, legitimate insert denied). Now authorized, scoped, and cross-engagement/mismatched-header writes denied | Enforced |
| Failed upload rollback (review finding 4) | Uploader may remove only own fresh unlocked draft unlinked metadata; no general staff evidence deletion | Reproduced before the fix (rollback denied). New `evidence-upload-rollback` IPC passes; other users' rows, other engagements, linked rows and staff general delete remain denied | Enforced |
| Evidence byte deletion (`file-delete`) | Manager-level, matching evidence metadata deletion | Staff byte deletion now denied (previously permitted for any assigned user) | Enforced; policy assumption mirrors existing `MANAGER_DELETE_TABLES` |
| Locked/approved evidence writes | Requires explicit product-approved transition policy | Assigned manager writes to locked/approved records still observed as allowed | Policy unresolved |
| Export while logged out | Requires explicit export authorization policy | Export currently succeeds to local downloads path | Policy unresolved |
| Profile isolation during tests | Must not touch real user profile | Harness verifies temporary profile before main import; only synthetic data used | Enforced in harness |
| Consented GSTIN lookup | Require authenticated app session, explicit consent, local GSTIN validation and fixed destination | `gstin:lookup-details` checks the current authenticated renderer and `consentConfirmed`; helper validates length/structure/state/checksum, uses only the fixed e-waybill endpoint, and sends only the GSTIN. Spreadsheet bytes and invalid rows stay local | Enforced in code and unit tests; valid-provider response, terms/rate limits, and durable consent audit are unverified |

## Implemented backend controls

- Fail-closed check for authenticated principal before `sqlite-query` and evidence-file IPC handlers.
- Global Search (`search:global`, T-139): one read-only channel that applies the assignment rule, the archived rule and the Permanent File restricted-document rule in the main process, to files and to typed text (notes, risks, boxes, remarks); the renderer only displays what is returned. HTML text is converted to plain text in the main process in linear time, each column cut at 64 KB; an unclosed-tag input that could freeze the main process was found in review and fixed before release. The converted-text cache holds text only, is consulted only for rows the access-scoped query returned, and is bounded (5,000 rows or 20 million characters). Not checked: a packaged build.
- Central authorization helper for table/action validation and engagement-scoped checks.
- Row-level ownership checks for update/delete and sensitive inserts.
- Explicit denial for unfiltered update/delete.
- Role-change protection for `user_roles` and protected-field checks.
- Evidence file handlers now resolve evidence metadata and enforce caller engagement access.
- Canonical evidence ownership: a path must be inside its own engagement folder, unique and immutable; handlers accept only a single matching record.
- Prospective-row validation on update and upsert; upsert now requires explicit conflict columns and no longer uses `OR REPLACE`.
- Authorization coverage review against all `.from('<table>')` callers added `engagement_trial_balance_header`, `engagement_trial_balance_lines`, `engagement_tb_classification` (parent-scoped) and read-only `ifc_clause_library`.
- GSTIN details lookup is exposed through one fixed IPC method. The renderer must send an explicit consent flag; the main process rechecks the GSTIN and does not accept a URL or arbitrary request payload from the renderer. The UI checkbox is not a durable/cryptographic consent record, and the general untrusted-renderer/frame limitation above still applies.

## Financial Statement Review channels (T-019)

FSG tables are not in any `sqlite-query` allow-list, so the generic proxy refuses them. The module uses its own `fsg:*` channels. Each is checked in the main process by `electron/fsg/authorization.js`:
- authenticated active user and trusted frame;
- a per-channel policy, with unknown channels refused;
- client and financial-year scope for every named id, with all ids in one call belonging to one client;
- manager-only unlock and global masters;
- partner-only full export;
- file paths limited to those chosen in a dialog during the session;
- ITR template names restricted to the bundled three;
- the PDF render window blocked from navigation and pop-ups.

Removed in the same change: `app:openPath` (opened any path) and `app:getDownloadsPath`. Evidence: `npm run test:fsg` (41/41) and `npm run test:fsg-ui` (37/37); the T-003 suite still passes 26/26. The same session limitations apply: one module-global user, and no protection against an untrusted renderer. The policy choices are listed as assumptions in [FINANCIAL_STATEMENT_REVIEW.md](FINANCIAL_STATEMENT_REVIEW.md).

## Known gaps found by the coverage review

- `engagement_tb_classification` and `ifc_clause_library` have no definition in `sqlite/schema` (only in `_archive` Supabase migrations); callers fail with a missing-table error. This is a schema defect outside this task, not an authorization result. The mapping is forward-looking only.
- Session identity is still one module-global user, and `isTrustedRendererEvent` is not a frame check; this does not protect against an untrusted renderer or multiple windows.
- Legacy evidence rows whose `file_path` is not under `<engagement_id>/` become inaccessible through file handlers.

## T-118 fix register changes (2 December 2026)

Source: the owner's decisions in `ICAI_VERA_Fix_Register_2026-12-02.xlsx`. Details are in the [fix register](FIX_REGISTER_2026-12-02.md).

**Accounts and sign-in**
- Public sign-up works only for an install's first account; after that, Admins, Partners and Managers create users.
- Engagement creation needs Manager or above. Only a Partner or Admin can change `client_id`.
- Partners have organisation-wide Permanent File access.
- A hidden support (super-admin) login is set once per computer.
- A Change password option is available, not forced.

**Window and network**
- The renderer is sandboxed, has a Content-Security-Policy in production builds and has no DevTools when packaged.
- Tally/ODBC channels require a session; their host and port inputs are validated.
- The Supabase edge functions and SDK are removed.

**Data**
- FSG general notes are sanitised.
- An append-only data-change `audit_log` is written by triggers; the actor is set by the main process.
- `audit_trail` is append-only.
- Users cannot be deleted. Engagements are archived; permanent deletion is Admin-only.

The schema defect above (`engagement_tb_classification` / `ifc_clause_library`) is resolved: the IFC tables are declared in `13_engagement_records.sql`, and `engagement_tb_classification` was removed from the authorization lists.

Still open from this register:
- `npm audit` findings that need major upgrades;
- the `xlsx-js-style` parser;
- keys in `.env` git history (S-19 marked Ignore);
- the single global session (S-09 marked Ignore).

## Remaining policy decisions

1. Final export authorization model (including post-logout behavior).
2. Evidence approval/review/lock/reopen state-transition policy.
3. Long-term role policy confirmation for `admin`, and mapping for `viewer`/`user`.

## Validation evidence

- T-118 (2 December 2026): `node --test scripts/test-t003-authorization.cjs` **28 passed, 0 failed**. Checks that used the removed tables were moved to live tables (risks, audit programme sections, tax-audit clause responses and evidence links); no denial was weakened.
- Earlier: **26 passed, 0 failed**. Before the fixes the new regressions failed (5 failing review subtests plus the rollback subtest; 19 passed), recorded as reproduction evidence.
- Uses synthetic users/data and temporary Electron `userData`/downloads paths only.
