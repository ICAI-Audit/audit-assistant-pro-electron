# Evidence Vault linking: one mechanism, coverage record

Task T-141, feature F-013. Branch `feat/evidence-linking`. This file is the record the owner asked for on 5 December 2026: which modules link Evidence Vault files through the shared mechanism, what the work was checked against, and how to check a later change so it does not open a gap.

Status of this record: **work in progress**; committed on `feat/evidence-linking` with the Audit Execution redesign (T-142, pull request #171) merged in, pull request open. The table below is updated at every step.

"User-tested" means the real app was used in a window. On the owner's instruction of 5 December 2026, the complete user testing was done by agents in place of his own hand check. What still needs a human hand:
- the real Windows file picker, and dragging files in from Explorer;
- the real save window;
- files opening in their own viewers;
- Protected View in Office for a file opened from the Vault.

## What was checked, and against what

| Baseline | Value |
|---|---|
| `main` | `e3feb65` (5 December 2026). It includes pull requests #167 (theme, one Settings area, per-person permissions, locks on closed and finalised work, Completion screens, audit file export), #168 (Global Search) and #169 (Audit Execution hardening). |
| Pull request #170 (IFC report previews; policy disclosures in Financial Statement Review), open on 5 December 2026 | checked at `59c632b`: trial merge clean; it adds no place where a file is attached, uploaded, listed or opened, no lock and no delete of records ("Upload Policy Format" reads an Excel workbook into the policy text and stores no file) |
| This branch | Sits on that `main`. The work began before the three merges and was fitted to them afterwards. |
| Audit Execution redesign | Not merged here. It is in progress and will come as its own pull request. |

Anything merged to `main` after these points has **not** been checked against this record. See "Checking a later change" below.

## The mechanism

### Parts

- **One service** in the main process, `electron/evidence-links.cjs`. Screens reach it through `window.electronAPI.evidenceLinks`:
  - `list`: the files of one place, and whether the place takes changes now.
  - `usage`: every use of every file of an assignment, and which links this user may remove.
  - `usageOf`, `add`, `remove`, `deleteCheck`, `deleteFile`, `openFile`.
- **One screen kit** in `src/components/evidence/`, with pure rules in `src/lib/evidenceLinks.ts`. It holds the evidence field (full or a compact paperclip), the attach dialog, the file chips, "Used in" (with "Remove from here"), the delete flow and opening a file.

### Places

A **place** is `{ kind, id }`. Each kind is registered once in the service, and says:
- whether the record exists, and which assignment it belongs to;
- whether it is locked, and in what words;
- what it is called on screen, and which screen opens it;
- where its links are stored.

The Vault's "Used in", the audit file export, Global Search and the Dashboard take these names and routes from the service. A few small repeats remain:
- the Dashboard names its module ("Appointment & Engagement") itself; no test keeps it equal to the service's name;
- the export has its own fallback wording for a Tax Audit clause;
- `src/lib/recordEvidence.ts`, `reportEvidence.ts` and `appointmentEvidence.ts` repeat the service's kinds, slots and items for their screens; tests keep most of these equal.

### Storage

- Audit Execution keeps `audit_program_attachments`.
- Tax Audit keeps `tax_audit_clause_evidence`.
- Every other kind uses `evidence_file_links`.

Except as below, no screen reads or writes these tables directly:
- Audit Execution and PDF Tools insert `audit_program_attachments` through the general query channel. Each row is checked there: the place exists, the file is of the same assignment, the file is not already attached to that place, and the place is not locked and not on a closed assignment. Nothing of an attachment in a locked place changes. Deleting one is for a Partner or Admin.
- The audit file export reads `audit_program_attachments` and `tax_audit_clause_evidence`.

The general query channel also allows:
- no write to `evidence_file_links` or `tax_audit_clause_evidence`;
- no delete of an `evidence_files` row;
- no unlocking or un-approving of a file by a user below Manager;
- no move of a record that holds files to another record or assignment (see rule 1).

## Rules, all enforced in the main process

1. **Where a file can go.** A file can be linked only to a record of its own assignment. The record must exist, and the user must have access to the assignment. A record that holds files never moves, with its files, to another record or assignment through the general query channel, for anyone: a box keeps its line item, a line item and an attachment their execution, an execution its assignment, a clause its tax audit. Every other record keeps its assignment by main's own rule. An attachment may still move between the boxes of its own execution, under rule 3.
2. **No duplicates.** The same file cannot be linked twice to the same place, on every path.
3. **Locked places.** Nothing can be attached to or removed from a locked or approved record, or anything on a closed assignment (main's rule and words). The kind says what counts as locked, as its screen decides it:
   - a review note's lock is `locked`;
   - a cleared review note is finished, not locked: its files stay as they are while it is cleared, and can be changed again once it is reopened;
   - a Form 3CD draft converted to Form No. 26 takes no new file (files go on Form No. 26), but is not locked.

   An adjustment entry in Financial Statement Review is shared by every assignment of its client and year. If a closed assignment holds files for it, the entry is not deleted, and neither is its Trial Balance. "Import and keep AJEs" adds no link to a closed assignment.
4. **Removing a link.** Whoever may edit a record may remove a link from it. Removing a link never deletes the Vault file.
5. **Deleting a Vault file.**
   - Only Manager and above may do it.
   - An approved or locked file is never deleted, and neither is a file used in a locked place.
   - If the delete is refused, the message names each place that stops it, with that place's own reason (a cleared review note is "cleared", not "locked").
   - A use **points nowhere** only when its kind is unknown or its record is absent, checked by the record's id. Such a use does not stop the delete, and a Manager or above may take it off from the Vault's "Used in" ("Remove from here").
   - A use whose record is there but no longer fits this assignment stays locked, and the file is not deleted. For example, an adjustment entry after the assignment's year or client was changed: changing the year or client back restores the place. A use in another assignment also stays locked, and its link is not removed from the other assignment's side.
   - Otherwise the user is shown every place the file is used. The file is deleted only if that list is still exactly what was shown.
   - The links, the row and the stored file go together, and the delete is written to the activity log.
6. **Stored bytes.** An upload writes a file's bytes once. After that they are never replaced, for anyone: a new version is a new file. They are never removed alone either; the older bytes-only delete refuses every Vault file.
7. **Opening files.** Opening a file from any screen opens a read-only copy marked as downloaded, never the Vault's own file. Only safe file types are opened; others are downloaded.
8. **Uploads.** Every upload path has a 50 MB limit and one list of allowed types. They are checked on screen, in the preload, and in the main process: on the bytes as they are written, and on the size and type the new row claims.
9. **Deleting a record removes its links.**
10. **Locks cannot be lifted, or locked records deleted, through the general query channel by anyone the screen would refuse.**
    - A tax audit clause: approving, locking or unlocking it, or changing any lock field of an approved or locked clause, needs Manager and above.
    - An approved or locked clause, and the tax audit above it, are not deleted.
    - The CARO report lock and its unlock: main's words.
    - A locked review note is not deleted. Unlocking it needs Manager and above.
    - Unlocking an Audit Execution box needs Manager and above.
    - Not covered yet: an Audit Execution line item (`ae-section`) can be unlocked by anyone, on screen and through the channel. This is to be decided in Audit Execution's step.

## Coverage by module

| Module | Place kinds | State |
|---|---|---|
| Evidence Vault | (home of the files: "Used in" with "Remove from here", delete, open, upload) | Built, reviewed, user-tested twice. |
| Tax Audit: Form 3CD and Form No. 26 | `tax-clause` | Built, reviewed, user-tested twice. |
| Tax Audit: signed Form 3CA | `form-3ca-doc` | Built, reviewed, user-tested. |
| Audit Report: CARO 2020 | `caro-clause` | Built, reviewed, user-tested twice. "Used in" opens the CARO tab. |
| Appointment & Engagement tabs | `appointment-doc` | Built, reviewed, user-tested twice. |
| Engagement letter (the signed letter) | `engagement-letter` | Built, reviewed, user-tested. |
| Review Notes | `review-note` | Built, reviewed, user-tested. |
| Risk Register | `audit-risk` | Built, reviewed, user-tested. |
| Materiality | `materiality` | Built, reviewed, user-tested. |
| Misstatements | `misstatement` | Built, reviewed, user-tested. |
| Compliance Applicability | `compliance-item` | Built, reviewed, user-tested. |
| Completion (the items whose evidence is a document) | `completion-item` | Built, reviewed, user-tested. |
| Audit Report: the signed report and its support | `audit-report` | Built, reviewed, user-tested. |
| Audit Report: key audit matters | `key-audit-matter` | Built and reviewed. Not user-tested: the feature is switched off on `main`. |
| Audit Report: internal financial controls | none | No kind, because no screen writes those responses. |
| Financial Statement Review: adjustment support | `fs-adjustment` | Built, reviewed, user-tested. |
| Audit Execution (execution, line item, box) | `ae-program`, `ae-section`, `ae-box` | Service and rules are done. The screen still uses its own dialog and chips until the Audit Execution redesign is merged here. |
| PDF Tools (attach a result to an execution, line item or box) | uses Audit Execution's kinds | Still on its own dialog, like Audit Execution. |
| Global Search | reads the service | Built (step 15). A Vault file is listed with every place it is used, and each place opens it. Not yet user-tested. |
| Audit file export | reads the service | "Where files are attached" and Tax Audit's "Clause evidence links" name every kind in words. User-tested. |
| Dashboard | reads the service | Appointment & Engagement counts its files by links, not by file type (fix round 8). Not yet user-tested. |
| Permanent File, CAAT tools | own stores | Not Vault material by design. Showing a Permanent File document linked to an assignment on the assignment side is planned. |

**Planned as its own step for every module: "Save a copy to the Evidence Vault".** This covers:
- documents the tool produces that an audit file needs: the issued audit report, Form 3CD, 3CA or 3CB and Form No. 26, the financial statements, the engagement letter, and sign-off exports;
- keeping what the client gave, such as the trial balance as received.

## Known limits

- **Duplicates.** The same document uploaded twice is two Vault files; nothing compares content.
- **Where "Used in" lands.** Some links open the screen rather than the exact place:
  - an Audit Execution box opens its execution, not the box, until Audit Execution's step;
  - an adjustment entry opens Financial Statement Review, not the entry;
  - a Completion item opens the Completion screen.
- **Global Search** lists only the places in the file's own assignment.
- **Line items.** Anyone may unlock an Audit Execution line item (rule 10).
- **Uses that stay locked.** A file used in a record of another assignment, or in a record that is there but no longer fits this assignment, cannot be deleted, and no screen clears such a link. For an adjustment entry, changing the assignment's year or client back frees it. For a place of a fixed list (an Appointment slot, a Completion item, a compliance check) that a later code change drops, the delete stays blocked until the code names it again.
- **Wording.** A Vault file used in a cleared review note cannot be deleted while the note is cleared, and the refusal calls the place "locked".
- **Key audit matters** cannot be tried on screen until the feature is switched on on `main`.

## Checking a later change

Any pull request that does one of the following must be checked against this file before it merges.

1. **Adds a table or screen where a user attaches, uploads, lists or opens a file.**
   - It must use the kit and register a place kind in `electron/evidence-links.cjs`, with tests in `scripts/test-evidence-links.cjs`.
   - No new link table, no file ids kept in JSON, no path on the user's disk.
   - The test "a file used in a place of every registered kind" must be given a place of the new kind.
2. **Adds a way to lock, approve, sign off or reopen a record that can hold evidence.**
   - The record's kind must report `locked` the same way the screen decides it.
   - If the state is a real lock, the general query channel must not let it be lifted, or the record deleted, by someone the screen would refuse.
   - A finished state that the team may reopen, such as a cleared review note, is not a lock. Say so in the kind and in this file.
3. **Deletes records** (a new delete, a cascade, a clean-up job). The links must go with the record; the Vault file must stay.
4. **Touches any of these:**
   - `electron/evidence-links.cjs`, the evidence handlers in `electron/main.cjs` (`file-save`, `file-delete`, `sqlite-query`), `electron/preload.cjs`;
   - `electron/sqlite-authorization.cjs` (`isProtectedUpdate`), `electron/engagement-locks.cjs`, `electron/db-migrations.cjs` (the closed-assignment guard on `tb_aje`);
   - `electron/global-search.cjs`, `electron/fsg/ipc/aje.js` (the carry);
   - the link-removing triggers in `sqlite/schema/04_audit_report_tables.sql`, `10_fsg_tables.sql` and `13_engagement_records.sql`;
   - `src/hooks/useEvidenceFiles.ts`, `src/components/evidence/`, `src/lib/{recordEvidence,reportEvidence,appointmentEvidence}.ts`;
   - the three link tables.
5. **Adds an upload** anywhere. It goes through `useEvidenceFiles.uploadFile`, which carries the limits.
6. **Counts or lists files by module** (the Dashboard, an export, a report). It reads the service's `usage`, never the file type.

**How to check:**
1. Run `npm run test:evidence-links`, `npm run test:global-search`, the full test run and the type check.
2. Search the change for `window.open(`, `window.confirm(`, `deleteFile(` and the three table names outside the service.
3. Add or correct the module's row in the table above, and the baseline at the top.
