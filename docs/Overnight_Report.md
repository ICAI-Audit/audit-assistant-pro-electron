# Overnight report (T-117): UI consistency, first-use check, screenshots, user manual

Branch `ui-redesign`, 2 December 2026. Dummy client only ("Sample Traders Pvt Ltd"), in a throw-away profile; no real data was touched.

## 1. Issues found and FIXED

**Sidebar**
- Labels cut off on the left (expanded sidebar in a narrow window): the list could scroll sideways and clipped long names. Labels now wrap and the list no longer scrolls sideways.

**Tax Audit**
- 3CD Clause Workspace, Audit Programme and Review Summary cut long names with "...". They now wrap; the clause rail is wider (280 to 292 px); the group heading and the programme evidence line wrap cleanly.
- Setup and Applicability: the labels of Assessee, Status, Nature, Business Turnover, Professional Gross Receipts, Cash Receipts % and Cash Payments % were not tied to their boxes (screen readers and click-on-label did nothing). Fixed.
- Status "company" with a proprietorship-style name: a yellow hint (not a block) now shows under Status.
- AY notice: reworded to say plainly that nothing is wrong and what to check. The recorded Form 3CD text snapshot was updated for this sentence only.
- Form No. 26 header: same title size, chips and button size as the other Tax Audit screens.

**Feedback**
- Now uses the shared page header and panels; no page scrollbar at 1440x900.

**Several screens**
- A stray "0" after the "Draft" badge, beside lock icons and next to evidence rows (a database 0 printed as text) on Review Notes, Evidence Vault, Audit Execution and the period list. Fixed.

**Compliance Applicability**: "Dormant Company" and "Significant RPT Exists" labels no longer cut.

**Layout audit** (`scripts/ui-audit.cjs`, 19 screens and their tabs at 1280, 1366, 1440 and 1920 wide): 3,428 findings in the first pass (mostly the clause lists); zero cut-off text, off-screen elements or sideways page scroll in the second pass.

**Walkthrough** (`scripts/manual/walkthrough.cjs`, 26 steps: Overview, Refresh Prefill, Review Queue, Setup with save and reopen, acceptance, tracker, programme, clauses with evidence attached and reopened, Form No. 26): 26/26 after the fixes above and after correcting the test driver.

## 2. Found and NOT fixed

| Issue | Why | Suggested fix |
| --- | --- | --- |
| Financial Statement Review does not open for a client whose constitution is "Private Limited Company" or "Unlisted Public Company" ("could not be opened"). Both are standard choices. | The map is in `electron/fsg/index.js` (`CONSTITUTION_MAP`), a protected file. | Add both keys to the map as Company (code 3). |
| Setup > Status shows the raw code `private_limited_company`. | Changing it alters the saved value that feeds clause 5. | Store or display the label; one-line mapping once approved. |
| Form No. 26 keeps its small inline view switch instead of the full-width tab bar of Form 3CD. | The existing Form 26 UI test asserts that layout. | Move to the shared tab bar and update that test together. |
| Admin, Admin Settings, Audit Trail and Completion use an older header (icon tile, plain cards). | Separate, lower-traffic area; a larger redesign. | Move them to `PageHeader` and `Panel`. |
| Main-process PAN check (T-116) and a separate `llpin` column. | Protected `electron/main.cjs`. | See `docs/client-identity/summary.md`. |
| Buttons outside Tax Audit were described from their labels and a read of each screen, not every one clicked. | Time. | Extend `walkthrough.cjs`. |

## 3. Assumptions

- "Form 3CD library tagged AY 2025-26" is current; I did not change statutory content, only the wording of the notice.
- Screenshots: 1440x900 at 100% (captured at 1.5x pixel density, 2160x1350 files), sidebar open, app window only, numbered callouts drawn in the page. Dummy figures set through the UI (turnover Rs 12 crore, answers Yes). Evidence rows are records without files.
- Constitution `private_limited_company` was used for the dummy client because it is the standard option.
- The manual is A4, one page per screen, Arial; the PDF is made with LibreOffice.
- Per-module "tips" are per screen; the workflow diagram is one page.
- The layout audit treats text hidden by overflow as "cut off" and ignores screen-reader-only text.

## 4. Needs your decision

1. Allow the one-line fix in `electron/fsg/index.js` for the Financial Statement Review constitution map.
2. Show a readable Status (label) or keep the code.
3. Restyle the Admin pages and Form No. 26 tabs (needs test updates).
4. Everything listed in `docs/client-identity/summary.md` (main-process PAN check, LLPIN column, pop-up trigger).

## 5. Files

- App: `src/components/layout/AppSidebar.tsx`, `src/pages/TaxAudit.tsx`, `src/components/tax-audit/AuditProgrammePanel.tsx`, `StructuredClauseFields.tsx`, `form26/Form26Header.tsx`, `src/pages/Feedback.tsx`, `src/pages/ComplianceApplicability.tsx`, `src/pages/ReviewNotes.tsx`, `src/pages/EvidenceVault.tsx`, `src/pages/AuditExecution.tsx`, `src/components/audit/ApprovalBadge.tsx`, `ApprovalActions.tsx`, `src/components/layout/Header.tsx`, `src/lib/taxAuditStatutoryVersion.ts`, new `src/lib/taxAuditStatusHint.ts` (+ test), `scripts/tax-audit-form26/threecd-snapshot.json` (one sentence).
- Scripts (regenerate the manual and screenshots): `scripts/ui-audit.cjs`, `scripts/ui-demo-data.cjs`, `scripts/manual/` (`driver`, `probe`, `explore`, `walkthrough`, `capture`, `screens`, `manual-text`, `build-manual`, `pdf-pages.mjs`, `routes`).
- Output: `docs/screenshots/` (34 PNG), `docs/User_Manual.docx`, `docs/User_Manual.pdf` (40 pages, one per screen), this report.
- To rebuild: `npm run build`, `node scripts/manual/capture.cjs docs/screenshots final`, `node scripts/manual/build-manual.cjs`.

## Build and tests (all passed)

`npm run build`; type check 0 errors; `npx vitest run src` 9,734 tests; `npm run test:fsg` 438/438; `npm run test:fsg-ui` 222/222; `scripts/test-tax-audit-ui.cjs --short` 26/26; `scripts/test-client-fields-ui.cjs` 69/69; walkthrough 26/26; `npm run docs:check` after `docs:inventory`.
