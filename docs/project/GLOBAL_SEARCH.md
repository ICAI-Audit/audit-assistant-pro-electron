# Global Search (T-139, F-035)

Status: **built on 5 December 2026 to the design the owner approved that day ("Proceed"), with the proposal of section 9 for clients, and changed the same day by his second-round decisions (below); the owner did his hand check on 5 December 2026 and the work was committed and a pull request opened on his word; not merged; checks in the [handoff](SESSION_HANDOFF.md#t-139-global-search-5-december-2026).** Branch `feat/global-search`, from `main` at `878594c`.

Request source: the VERA Tools meeting of 2 November 2026 (action point "Global Search", "Search a file name inside the database", assigned to the owner). Owner decisions of 5 December 2026, first round: scope B below; the two small edits to shared files are allowed.

Owner decisions of 5 December 2026, second round:

- The search is opened from the **header's box**, which used to be a dead "Search evidence, notes..." field, and by Ctrl+K. The sidebar is no longer changed by this branch: `src/components/layout/AppSidebar.tsx` and `sidebar.css` are untouched, and pull request #167 removes the sidebar's box.
- **Typed content is added before the pull request:** review notes, risks, the text typed in Audit Execution boxes, and tax audit remarks. A result opens its clause ("in tax audit also the clause is clickable").

Items marked **(owner decision)** were decided by the owner. Items marked **(design call)** were decided by the author and are open to change at review.

## 1. Why

A user who remembers a file's name, a client, an assignment, or something typed in a review note, a risk, a working paper or a tax audit remark has no single place to find it. About 27 screens have a search box of their own, each for its own list. The header showed "Search evidence, notes..." and the sidebar showed "Search anything… Ctrl K", but both were pictures: neither did anything. Files are kept in five separate places, so finding one today means knowing where it was put.

## 2. What it does

One window, opened from the header's box or with Ctrl+K. The user types part of a name or a word; results appear in groups; choosing one goes to where it lives.

```
┌───────────────────────────────────────────────────────────┐
│ 🔍 bank                                                    │
├───────────────────────────────────────────────────────────┤
│ Files                                                     │
│   Bank statement Mar 2026.pdf                             │
│   ABC Ltd · Audit 2025-26 · Evidence Vault                │
│ Notes and working papers                                  │
│   Review note: Cash                                       │
│   ...confirm the bank balance with the statement...       │
│   ABC Ltd · Audit 2025-26 · Review Notes                  │
│ Assignments                                               │
│   Bankim Traders · Statutory audit 2025-26                │
└───────────────────────────────────────────────────────────┘
```

A group with no match is not shown (here, Screens).

Scope **(owner decision: B, widened in the second round)**: file names, client names, assignment names and screen names; and the typed content of review notes, risks, Audit Execution boxes and tax audit remarks. Not the text inside files. A client's name finds that client's assignments; there is no separate group of clients (section 9).

Each result in "Notes and working papers" shows a name, a line of the text around the match (at most 120 characters), and client · assignment · place.

### Goals

- Find a file by its name wherever it is stored, and go to its screen.
- Find a client, an assignment or a screen by name and go there.
- Find a review note, a risk, a working paper box or a tax audit remark by a word typed in it, and go to it.
- Show a user only what that user may already open.
- One box, no settings, plain words (the standing rule: keep it simple and user friendly).

### Not in this work

- Text inside PDF, Word or Excel files.
- Procedures, ledger entries, amounts.
- Misstatements, completion and feedback: they are not stored in the database, so they cannot be searched.
- Spelling tolerance ("did you mean"), recent searches, filters, sorting choices.
- Opening or downloading the file from the result. The result goes to the screen that holds it.
- Text sections of reports (`audit_report_documents`): they are documents typed in the application, not files.
- Engagement letter templates (admin set-up, not engagement files).

### Must never happen

- A result that names a client, an assignment, a file or a piece of typed text the user cannot open in the application.
- A count or hint of hidden results ("3 more you cannot see").
- A restricted Permanent File document shown to a user without the capability to see restricted documents.
- A search that changes any data.

## 3. What is searched

| Group | Source | Matched | Shown under the name | Goes to |
| --- | --- | --- | --- | --- |
| Files | `evidence_files` | `name` | client · assignment · "Evidence Vault" | `/evidence`, with the file's name placed in the vault's own search box **(design call)** |
| Files | `audit_program_attachments` | `file_name` | client · assignment · "Audit Execution" | `/audit-execution` |
| Files | `caat_source_files` | `file_name` | client · assignment · "CAAT Tools" | `/audit-tools?tab=caat` |
| Files | `permanent_file_documents`, `permanent_file_versions` | document `name`, version `file_name` | client · "Permanent File" | `/permanent-file` |
| Files | FSG `trial_balances` | `filename` | client · assignment · "Financial Statement Review" | `/financial-statement-review` |
| Notes and working papers | `review_notes` | `title`, `content`, `response` | client · assignment · "Review Notes" | `/review-notes?search=` |
| Notes and working papers | `risks` | `risk_area`, `description`, `audit_response`, `key_controls` | client · assignment · "Risk Register" | `/risks?search=` |
| Notes and working papers | `audit_program_boxes` | `content` only; never the box header or the section name alone; empty and `0` content is skipped | client · assignment · "Audit Execution" | `/audit-execution?program=<id>&search=` |
| Notes and working papers | `tax_audit_clause_responses` | `auditor_remarks_html`, `qualification_text_html` only, not the prefilled response | client · assignment · "Tax Audit" | `/tax-audit?clause=<key>&search=<word>` |
| Assignments | `engagements` | `name`, `client_name`, `financial_year` | client · year | that assignment's dashboard (`/`) |
| Screens | the sidebar's list and the tabs of VERA Tools and Appointment (Settings is one result: its tabs cannot be opened directly, and its file is not edited here) | the label the user sees | the group it belongs to | that route |

Rules **(design calls)**:

- A programme attachment whose `file_path` is also an Evidence Vault row is shown once, as the Evidence Vault file.
- Tax audit clause evidence points at Evidence Vault files and has no name of its own; those files appear as Evidence Vault files.
- A Permanent File document and its versions give one result per document (the document's name; a version's file name counts as a match for its document).
- The Permanent File tables that are created on first use are searched only if they exist.
- A trial balance of Financial Statement Review is kept by client and period, not by assignment. It is shown only when its period is linked to an assignment (`entity_periods.engagement_id`) that the user may open and that is not archived; that assignment is the one named and opened. A trial balance with no such link is left out: stricter than the module's own client rule, so that every result can be opened. Recorded as a limit.
- A review note that is a comment on a working paper has an internal id as its title. It is named "Comment on a working paper", and its title takes no part in matching.
- Tax audit remarks: only clauses of the form the Tax Audit screen shows for that assignment's year are returned. The rule of `src/lib/taxAuditForm26Year.ts` is mirrored in the main process: a year starting 2026 or later is Form No. 26, an earlier or unreadable year is Form 3CD. The result opens that clause in Form 3CD or in the Form No. 26 workspace.
- The link to a review note, a risk or a box carries one typed word (the longest) as `?search=`, because those screens filter by a phrase within one field while the search matches each word. The Review Notes filter now also matches the reply, and the Risk Register filter the audit response and key controls. A box is returned only when the Audit Execution page's own filter would also show it.

## 4. Matching

- Starts at 2 characters. Below that the window says "Type at least 2 letters."
- Not case-sensitive. Every word typed must be found in the name or text, in any order ("stat bank" finds "Bank statement").
- The characters `%` and `_` typed by the user are matched as themselves.
- Order inside a group: names that start with the text first, then names that contain it; newest first among equals.
- At most 8 results per group **(design call)**. When a group has more, one quiet line says "Showing the first 8. Type more to narrow." No paging.
- Nothing found: "Nothing found for "xyz"."
- The search runs about 150 ms after typing stops; an answer to an older text is dropped.
- HTML text (Audit Execution boxes, tax audit remarks) is converted to plain text in the main process (`electron/global-search-text.cjs`, linear time; each column is cut at 64 KB). HTML sources cannot be filtered in SQL, so up to 1,000 rows per source (newest first) are examined per search. The converted text is remembered while the row is unchanged (at most 5,000 rows or 20 million characters, then cleared).
- Limits, recorded: content beyond the newest 1,000 boxes or 1,000 remark rows a user may see is not searched; text beyond 64 KB of one box is not searched; capital letters outside A to Z match only in the same case in plain-text sources; choosing a result may show other rows containing the same word, because the screen's own filter works on a phrase.

## 5. Choosing a result

- **Screen:** goes there. A screen that needs an assignment behaves as it does from the sidebar.
- **Assignment:** makes it the current assignment, then opens its dashboard. This is the existing switch (`setCurrentEngagement`), so the existing question about unsaved work is asked; if the user chooses to stay, nothing happens.
- **File:** if the file belongs to another assignment than the current one, the result's second line ends "· opens this assignment", and choosing it switches (same question as above) and then opens the screen. A Permanent File document opens with the current assignment if it is that client's; otherwise with the user's most recent assignment of that client.
- **Note, risk, box or remark:** the same switch rule as a file. Review Notes and Risk Register open with the typed word in their own search box. Audit Execution selects the programme, puts the word in its search box and expands the sections that hold a match. Tax Audit opens the clause, in Form 3CD or in the Form No. 26 workspace; an unknown clause key selects nothing and does no harm. Choosing the same result again applies it again.
- **Client:** there is no client screen in the application and no group of clients. Typing a client's name finds its assignments (matched on `client_name`), each shown as client · assignment · year.

The window closes on a choice and on Escape. Arrow keys and Enter work as in any list.

## 6. Who sees what

The search runs in the main process with the signed-in user's rights; the screen only shows what comes back.

- Not signed in: refused ("Authentication required.").
- Admin and Partner: every assignment and file.
- Everyone else: an assignment only if assigned to it; a file only if its assignment is one of those; a client's Permanent File documents only if assigned to at least one of its assignments.
- Archived assignments (`deleted_at` set) and their files are left out for everyone. Closed assignments are shown.
- Every result must be openable, so a client's Permanent File documents are shown only when the user has an assignment of that client that is not archived (for Admin and Partner: when the client has one at all). `canAccessPermanentFile` alone is not enough here: it also passes on an archived assignment, and the Permanent File screen opens only through a current one.
- A Permanent File document marked restricted is shown only to a user who may see restricted documents (the module's own rule, `can(…, 'sensitive')`); disposed versions do not count as a match.
- Notes, risks, boxes and remarks follow the same rule as files: assignment membership, Admin and Partner all, archived left out. The access clause is inside every query, and a snippet comes only from a row the user may open.
- Screens: the same list the user's sidebar shows.

The existing helpers are used, not copied: `getAuthorizationContext`, `hasEngagementAccess`/`buildEngagementScope` (`electron/sqlite-authorization.cjs`), `canAccessPermanentFile` and `restricted`/`can` (`electron/permanent-file`).

Noted, not changed here: the general database channel lets any signed-in role read the whole `clients` table. Global Search applies the stricter rule above; the general channel is a separate matter for the security register.

## 7. How it is built

- **Main process:** `electron/global-search.cjs` exporting `createGlobalSearchHandler({ getDb, getContext })`, in the manner of `clients:save`, and `electron/global-search-text.cjs` (HTML to plain text and the snippet). One read-only channel, `search:global`, taking `{ text }` and returning `{ files, filesMore, assignments, assignmentsMore, notes, notesMore }`, each a short list of hits plus a `more` flag. A hit carries `{ id, name, detail, engagementId?, clientId?, route }` and, for notes, a `snippet`, a `programId` and a `clauseKey`. Fixed SQL with bound values; no SQL is built from the user's text. Each of the four typed sources runs in its own try/catch, so a failing source does not stop files and assignments from answering.
- **Shared files edited by this branch (small edits; owner decision: allowed):** `electron/main.cjs` (one `require` and one `ipcMain.handle`), `electron/preload.cjs` (one entry), `src/electron.d.ts` (its type), `package.json` (the script `test:global-search`), `src/components/layout/Header.tsx` (the dead field is replaced by the search button), `src/components/layout/startupBranding.test.tsx`, `src/pages/EvidenceVault.tsx` (reads `?search=`), `src/pages/ReviewNotes.tsx`, `src/pages/RiskRegister.tsx`, `src/pages/AuditExecution.tsx`, `src/pages/TaxAudit.tsx` and `src/components/tax-audit/form26/Form26Workspace.tsx` (each reads its landing link). Not edited: `src/components/layout/AppSidebar.tsx`, `sidebar.css`, `src/components/ui/command.tsx`.
- **Screen:** new folder `src/components/global-search/`: the window, `HeaderSearch.tsx` (the header's button, which mounts it), a small hook that asks the main process, pure functions for the screen list, grouping and the destination of each result, and `landing.ts` (reads the link a page was opened with).
- **Ctrl+K:** opens the window from anywhere in the application, including from a text field **(design call)**. It does not open inside the PDF Tools viewer and dialogs, which keep every Ctrl key to themselves by design; recorded as a limit.
- **Evidence Vault:** `src/pages/EvidenceVault.tsx` reads one optional `?search=` value into its own search box (a few lines) **(design call)**.
- **Landing pages:** Review Notes and Risk Register read `?search=` into their own box when the link has text (an effect that does not run again, so typing afterwards is never overwritten). Audit Execution reads `?program=` and `?search=`, selects the programme and expands the sections that match. Tax Audit and the Form No. 26 workspace read `?clause=` and open that clause. On Audit Execution the first matching box, and on Form 3CD the remark or qualification text that holds the word, is brought into view for about two seconds; any wheel, key or pointer input stops it.

Left to the builder: file and function names inside the new folders, the SQL's exact shape, the look of a result row within the existing header and dialog styles.

## 8. Checks

- **Access, at the channel:** a `node --test` script in the manner of `scripts/test-permanent-file-security.cjs`, with the real `getAuthorizationContext`: not signed in; Admin; Partner; Manager and Staff assigned to one of two assignments of two clients; an unassigned user; an archived assignment; a restricted Permanent File document; a disposed version; `%` and `_` in the text; the limit of 8; the Permanent File tables absent; the four typed sources, including the form rule for tax remarks. A second script covers the HTML conversion, its limits and its time on hostile input.
- **Screen logic:** unit tests for the screen list, grouping, the destination of each kind of result, the "opens this assignment" line and the landing link.
- **Real window:** Ctrl+K and the header box; a file in another assignment (the question about unsaved work, then the screen); Escape; a 1,000-file database for speed; the notes group and the four landings.
- Type check, lint on changed files, `npm run docs:check` after `npm run docs:inventory`.
- Records in the same change: `FEATURE_REGISTER.md` (F-035), `SECURITY_AND_AUDIT.md` (control matrix row), `CURRENT_STATUS.md`, `NEXT_TASKS.md`, `SESSION_HANDOFF.md`.

## 8a. As built: differences from the design, and limits

- The window is composed from the project's `Dialog` and `Command` parts inside `GlobalSearch.tsx`, because `CommandDialog` does not pass options to `Command`; `ui/command.tsx` is unchanged.
- The window is pinned near the top of the screen and its list scrolls, so it does not jump while results change; the previous results stay until the new ones arrive.
- Settings and Help Centre are listed under "Application"; they are not sidebar items.
- A user without the Permanent File's `sensitive` capability does not see restricted documents; by that module's rule an Admin needs a grant too.
- Any failure other than "not signed in" shows one fixed sentence, "Search could not be completed."; the cause is not shown.
- Capital letters outside A to Z are matched only in the same case in plain-text sources (SQLite's own rule).
- Two files with the same name in the same assignment look the same in the list.
- Ctrl+K does not open inside the PDF Tools page viewer.
- The header's box was the owner's question; it is settled (second round): the box is the way in.
- Notes and working papers: content beyond the newest 1,000 boxes or 1,000 remark rows a user may see is not searched, and text beyond 64 KB of one box is not searched. Inside the HTML sources the "starts with the text" order applies only to what was found before the search stopped at 9 matches.
- A working paper box is returned only when the Audit Execution page's own filter would show it (the page's text-stripping rule is mirrored). A box header or section name alone never matches.
- Choosing a result may show other rows containing the same word, because the screen filters by one typed word within one field.
- In Audit Execution, a link to a programme that is not in the current assignment's list leaves the normal selection and applies the word once the list has loaded.
- Not searched, because not in the database: misstatements, completion, feedback. Text inside files is still not searched.

## 9. Approaches considered, and the open question

| Approach | What it is | Why chosen or not |
| --- | --- | --- |
| **A. Search in the main process, one channel** (chosen) | The screen sends the text; the main process runs fixed queries with the user's rights | Access is decided where the data is. Small: two new files and one line in `main.cjs` |
| B. Search in the screen over the general database channel | The screen loads lists and filters them | That channel has no "contains" filter, refuses the Permanent File and FSG tables, and gives every client to every role. Would need the shared channel changed |
| C. A search index (SQLite full-text) | A separate index table kept in step by triggers | Needed for text inside files, which is out of scope. For names and typed text at this size, plain matching over a few thousand rows answers quickly (a no-match search over 1,000 boxes and 1,000 remarks of about 5 KB each took 265 ms first and 143 ms again in one probe); an index adds a migration and upkeep for nothing gained |

**Clients (settled, owner's "Proceed" of 5 December 2026 on the author's recommendation):** no separate group. A client's name finds its assignments through `client_name`. Not chosen: a group that opens Assignments filtered to the client (an edit to the Assignments screen, and an empty list for a client with no assignment); a group that opens the client's Permanent File (a switch of assignment the user did not ask for). Known limit: a client with no assignment is not found here; an Admin finds it under Settings.
