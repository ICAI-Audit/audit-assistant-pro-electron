# Audit Report: premium look and agreed fixes (T-147)

Design, 6 December 2026. Branch `audit-report-UI-change`. Status: approved by the owner on 6 December 2026; built on 7 December 2026 (pull request open, not owner-accepted). Outcome and open items: [CURRENT_STATUS](CURRENT_STATUS.md#t-147-audit-report-premium-look-and-agreed-fixes-7-december-2026).

Analysis this design rests on (kept in the git-ignored ledger `.superpowers/sdd/2026-12-06-audit-report-ux/`):
`code-map.md` (what each file does, line by line), `ux-survey.md` (104 screens and states seen in the running app),
`fsr-study.md` (patterns from Financial Statement Review and other screens), `bug-check.md` (the code check of each bug).
Mockups the owner saw: `.superpowers/brainstorm/1457-1796578297/content/config-profile.html` and `other-screens-v2.html`.

## 1. Why

The Audit Report module is the last step of an engagement and produces the signed report. It works, but it looks like an
older form wizard sitting inside the new shell: big empty cards, Title Case, tick-box questionnaires, pop-ups for every
change, answers cut off mid-sentence, states shown only by toasts. The owner wants it to feel premium and professional,
in step with the rest of the tool (the accepted Audit Execution redesign is the house style), "fine-tuned to a granular
level", with "no loose ends", because the product is close to production.

## 2. What the owner decided

| Decision | Ruling |
|---|---|
| Scope | Look only: the logic and the flow are not changed, except the fixes listed in section 6, which he chose one by one |
| How to build | Rearrange each tab on the house skeleton; every rule, condition and saving function stays in its file |
| Config section | Option A: one calm "report profile" sheet (section 5.3) |
| Reference | Borrow ideas from Financial Statement Review, not its look or its style files |
| Fix now | R6, R7, R8, R9, R10, W1, W2, W3, W4, S1, S2, S3, S4, S5, S7, S8 (section 6) |
| Do not fix | R1 CARO threshold test, R2 and R3 Section 143(3) cards and lettering, R4 IFC default for private companies, R5 report date format, S9 CARO exclusion reason, P1 who may finalise |

## 3. Goals, non-goals, anti-goals

**Goals**
- Every tab reads as the same product as Audit Execution: same header, panels, chips, type sizes, spacing, states.
- A user always sees where they are, what is done, what is left, and whether their work is saved.
- Long questionnaires feel light: plain names, what each choice does, few clicks.
- Light and dark both correct; 1440, 1280 and 1100 wide all tidy; keyboard and screen reader usable.
- The agreed fixes are done and tested.

**Non-goals**
- No new features, no new settings, no new database columns.
- No change to what any setting means, what is calculated, or the order of the steps.
- No change to other modules or to shared components.
- The hidden Key Audit Matters editor and the unused `IFCNavigator` are not redesigned (see section 9).

**Anti-goals (these would make the work a failure even if it looks good)**
- A Word or PDF export that differs from today's, other than through fixes R6 to R10.
- A saved report, preview or setting that reads differently after the change.
- A screen that looks locked or saved when it is not, or the reverse.
- Anything copied from Financial Statement Review's own colour system, emoji icons or red lock banner.

## 4. Constraints

**The exported document.** The three preview editors are the document: their HTML is saved and exported. Do not change
`src/utils/auditReportPreviewStyles.ts`, the `report-preview` and `preview-doc` class names, `src/utils/htmlToDocx.ts`,
`src/components/ui/rich-text-editor.tsx`, or the light `.theme-paper` tokens. To restyle the sheet on screen, add a
scoped class of the module's own, as `CARO_PAPER_STYLES` does. `src/utils/auditReportPreviewHtml.ts`,
`src/services/auditReportGenerator.ts` and `src/data/legalRegulatoryWordings.ts` change only for R6, R7 and R10.

**Contracts that must stay**
- Tab ids `setup`, `main-report`, `caro`, `ifc`, `export`, and the rail values inside Main Report and IFC.
- `key={engagementId}` on the CARO screen; CARO's save-on-leave; unmounting of inactive tabs.
- Config's switches and the Profit or Loss choice still save at once. Only the typed text boxes change (S1).
- In the CARO working-papers area, "Attach" stays the first button (focus returns to the first button).
- Visible texts pinned by tests and the user manual keep their exact wording: "Download Word"; IFC "Preview", "Save",
  "Save Preview", "Back to Edit", "IFC Report Preview"; Setup "Setup", "Company Type", "Standalone Financial Statements",
  "Next Step". The IFC "Save" button is not disabled after a refused save (`scripts/test-ifc-report.cjs:96`).
- `ReportExport.tsx` is rendered by its test without a browser: no new hook or import there that needs a window.
- A save that changes nothing is still allowed on a finalised report (`scripts/test-t003-authorization.cjs:1203`).

**Files**
- Free to change: `src/pages/AuditReport.tsx`, everything under `src/components/audit-report/`.
- New files go under `src/components/audit-report/` (a small `ui/` folder for the shared pieces) and `src/lib/` for pure
  helpers with tests.
- Do not edit: `src/components/vera/layout.tsx`, `.vera-page` rules in `src/index.css`, `src/components/ui/*`,
  `src/components/evidence/*`, `src/components/audit/UnlockDialog.tsx`, `src/components/shared/FsgFigurePicker.tsx`,
  `src/theme/*`, `src/contexts/*`, `electron/main.cjs`. The hooks `useAuditReportSetup`, `useAuditReportContent`,
  `useIFCReportContent`, `useAuditReportDocument`, `useCaroReport` are used only by this module but hold the saving
  logic: change them only where a fix in section 6 names them, and say so in the report.
- If a shared file turns out to be the only real fix, stop and ask the owner with options.

**House rules**
- Theme tokens only (`bg-card`, `text-muted-foreground`, the `*-soft` and `*-ink` pairs); no raw palette classes or hex
  in new markup. Sentence case. British spelling. Plain words. Few options.
- Invented data only in tests and screenshots. No `npm install`.

## 5. The look

### 5.1 Shared pieces (new, owned by the module)

One small kit so the five tabs cannot drift apart. Presentation only; no data or saving inside them.

| Piece | What it is |
|---|---|
| Status chip | Dot plus word, one vocabulary: Not started, Draft, In progress, Under review, Finalised. Finalised is neutral with a padlock, never red and never green-for-success in one place and red in another |
| Setting row | Name, one grey line saying what it does, control on the right, optional follow-up area that opens beneath, optional "why this is fixed" line with a small padlock |
| Section card | Header (clause, short name, optional reference) and body; one radius, one border |
| Choice list | Full-sentence options as radio rows, for answers too long for a drop-down |
| Growing text box | A text area that grows with its text up to a tall limit, no inner scrollbar in normal use |
| State panels | Loading skeleton shaped like the screen (`role="status"`, hidden text for screen readers); empty state with icon tile, one sentence, one action; load-failed with "Try again" |
| Save state | "Unsaved" chip and a Save button that is filled only when there is something to save; a quiet "Saved" tick where saving is automatic |
| Summary strip | The Audit Execution tiles: small label, bold figure, progress bar with ring |

### 5.2 Page frame (all tabs)

- Directly under the header row, one muted line: client · financial year · company type · standalone. No line while
  loading. The shared `PageHeader` has no subtitle slot and is not edited: the line is the module's own element.
- Tabs keep their place and carry no dots (owner's ruling, section 12): the page loads only the setup row and could
  honestly mark only Setup. The Export checklist shows what is left. Tab icons are dropped at every width (today they
  appear only on very wide windows).
- Disabled tabs before Setup say why on hover and focus ("Complete Setup first"), and stay readable (AA contrast).
- Status chip from the kit. The CARO chip uses one look everywhere: "CARO applies", "CARO: clause (xxi) only",
  "CARO does not apply".
- "Finalise report" becomes an outline button (British spelling, sentence case). It still works on one click for every
  role, as today (P1 not changed). "Unlock report" replaces "Unlock / Undo Finalize".
- The finalised banner uses the kit: padlock, the same sentence, neutral tone.
- While the setup is loading for the first time (`loading && !setup`): no status chip, tabs not shown as "complete
  Setup first", skeleton in the body. A refresh of a setup that is already on screen must never replace the body with
  a skeleton or unmount a tab: the hook sets `loading` on every refetch, and an unmount would drop the open draft.
- No assignment chosen: the page header plus the house alert, as Evidence Vault does.
- Header stays on one row at 1280; at 1100 the chips may wrap but must not push the tabs.

### 5.3 Main report: Config (owner chose option A)

One sheet titled "Report profile" with the line "Tell VERA what applies to this company. Each choice adds or removes
wording in the report."

1. **Result for the year** first, in its own band: Profit | Loss. Until it is chosen, the groups below are dimmed with
   one line saying why, and the other rail items look unavailable with the reason on hover (the existing refusal stays).
2. **What the report covers**: Cash flow statement included; Internal financial controls report (with its annexure
   letter beside it; a neutral chip "Changed by you" shows only when the user has changed this switch during the
   visit, in place of the amber "manual override", which today also shows when nothing was changed; no chip
   otherwise); CARO 2020 report (annexure letter, and "Applies · set in Setup" or "Does not apply · set in Setup").
3. **About the company**: Public company; Private company, turnover of ₹50 crore or more last year; Private company,
   borrowings above ₹25 crore at any time this year; Holding company; Subsidiary; Has associates.
4. **Other auditors**: Previous year audited by another auditor (opens name and report date beneath it); Branches
   audited by other auditors (opens branch locations beneath it).
5. A foot line "This report will include" with chips built from the same settings.

Each row uses the Setting row with a switch and the answer written beside it ("Yes" / "No"). Every row that is disabled
by an existing rule says why in words. The same fields, the same conditions for disabling, the same save calls. The
header Save button is not shown on Config (Config saves by itself); the "Saved" tick shows there instead.

Wording of the two private-company rows keeps the meaning of today's labels; the builder must not change which field
each row writes.

### 5.4 Main report: the other sections

- Rail: plain labels in sentence case: Config, Opinion, Emphasis of matter, Other information, Section 143(3), Rule 11,
  Preview. The values behind them do not change.
- One readable column (about 860 px), one matter per Section card, no three-column ragged grid.
- **Opinion**: opinion type; going concern switch; basis for opinion in a Growing text box; drop "(editable)".
- **Emphasis of matter / Other matter**: items numbered ("Emphasis of matter 1"); "Remove" is a quiet button and asks
  first with the app's dialog; "Add item" at the foot of each list.
- **Other information (SA 720)**: one Section card.
- **Section 143(3)**: the same cards and fields as today, restyled. Labels and letters are not changed (R2, R3 are "no").
  The card with no control ("Details sought and obtained") becomes a plain note line, not an empty card.
- **Rule 11**: each three-way answer is a Choice list showing the full sentence; conditional boxes open beneath;
  "Reference:" notes are one quiet style, always below the box they explain.
- **Preview (in the rail)**: unchanged content, tidied frame.
- **Full preview**: one scrollbar, not two; the note "Edits in this preview are used for exports." stays; in dark mode
  the desk around the sheet is toned so the white page does not glare (scoped class, the sheet itself untouched).

### 5.5 Setup

- One panel; the steps (Client profile, CARO applicability, Signing details) sit in its header.
- Step 1: Company Type select as today. "Standalone Financial Statements" and the accounting framework are shown as
  facts with their radio semantics kept (the manual points at the text "Standalone Financial Statements"). The details
  fetched from the client master (CIN, registered office, nature of business) are shown read-only, or the sentence
  claiming they are fetched is removed if they are empty.
- Step 2: the three figures of today (paid-up capital, reserves, borrowings) as three cards: label, threshold, input
  with a "Use figure" button (tooltip "Fill from Financial Statement Review"), and beneath it the figure in rupees with
  Indian grouping and in crore. The private-company tick box says why when it cannot be used. The trial-balance
  cross-check keeps its content in the kit's callout style. The result is one sentence in a soft band:
  "CARO 2020 applies." / "CARO 2020 does not apply." No warning triangle for "does not apply".
- Step 3: facts strip in place of four heavy tiles (no "● Initial" chip); signing details in an aligned grid: label
  "UDIN" with the long form as a hint; date shown in the app's date style beside the native field; an empty partner list
  says who can add partners. Buttons: "Save details" and "Save and continue" (see W1).
- Editing a step from the summary shows "Back to summary" so the user is not forced through "Complete Setup" again.
  It only leaves the editing view; it saves nothing.

### 5.6 CARO 2020

- Summary strip above the panel: progress with bar; Done; In progress; Not started.
- Clause list keeps search, filters and counts; gets focus rings and the house rail look; "Clear search" on no match.
- A row is one compact line: status dot with hidden text, row id, the Order's text, the answer control on the right.
  Beneath the text: the saved remark in one muted line, or "Answered · remark still needed" in words.
- Clicking a row (or pressing Enter on it) opens it: remark editor with its toolbar, "Use my default", "Save as default",
  and Working papers. One row open at a time; the first row without a remark opens by default. Opening and closing is
  view state only; saving, defaults and attach behave as today. (The hook reports one save state for the whole screen,
  so a failed save is shown at panel level, not per row.)
- Answers Yes / No / NA: one neutral selected style for all three. Disabled answers look disabled.
- The row id is not repeated at the start of the Order's text where it is only a duplicate.
- Save failure: a clear line in the panel header with "Try again" (the existing action), not only small red text.
- The two browser confirm boxes become the app's dialog with the same question and the same condition for asking.
- Preview: "Show the Order's text" uses the house checkbox; the saved-preview note uses the kit's callout; opens at the
  top; desk toned in dark mode.
- The whole-window scroll is fixed (the hidden status texts get a positioned parent).
- Locked look: as today, with the kit's chip.

### 5.7 IFC report

- Rail and pane as Main Report. Opinion: the single "Unmodified Opinion" shown as a fact, radio semantics kept.
- Text areas become Growing text boxes. The first text area on the Opinion pane stays the first on the page.
- Material weaknesses and Deficiencies: one sentence-case callout in place of the ALL-CAPS block; items as Section
  cards with a named "Remove" button that asks first; the add form opens from an "Add" button.
- Button texts "Preview", "Save", "Save Preview", "Back to Edit" and the title "IFC Report Preview" unchanged.

### 5.8 Export

- Left panel "Before you download": a checklist built from the checks the screen already makes (result for the year
  chosen; IFC report written, shown when IFC applies; CARO rows done of total, hidden when CARO does not apply; signing details complete; signing partner chosen),
  each open item with a link that opens the right tab. The "Signed report and support" field stays at the foot.
- Right panel "Download": one hero "Full report pack" with "Download Word" (outline) and "Download PDF" (filled); below
  it two quiet lines, "Main report only" and "CARO 2020 only" (disabled with its reason when CARO does not apply).
  Annexure letters shown are the ones in Config.
- Status wording matches the header chip. No red for finalised.
- The sentence naming a button that does not exist is reworded.

### 5.9 Everywhere

- Skeletons for every loading card; load failures with "Try again" where a retry already exists.
- Empty cards on gated tabs get a "Go to Setup" action.
- Focus rings on every custom button; every control has a label tied to it; icon-only buttons have names.
- `motion-reduce` on every transition.
- Toasts stay for failures and for one-off successes (downloaded, finalised, unlocked); they no longer cover panel
  footers during normal typing because routine saves stop using them (S1).

## 6. The agreed fixes

Each keeps to the smallest change that cures it. "Document" means the Word and PDF output changes.

| # | Fix | Where | Document |
|---|---|---|---|
| R6 | Annexure headings take their letter from Config (fallback A for CARO, B for IFC), in the IFC and CARO annexure titles and on the Export card | `auditReportPreviewHtml.ts`, callers in `ReportExport.tsx` and `CARONavigator.tsx` | Yes, when a letter differs from A/B |
| R7 | The predecessor auditor paragraph prints the saved name and report date, and names the previous year end. Where the name or date is empty it keeps today's blank and stays highlighted for editing | `auditReportGenerator.ts` | Yes |
| R8 | Main and IFC previews warn, as CARO does, that Word and PDF use the saved preview; Export shows the same warning beside any section whose saved preview exists. No automatic rebuild | `MainReportEditor.tsx`, `IFCReportEditor.tsx`, `ReportExport.tsx` | No |
| R9 | The page's copy of the setup is refreshed after every Config save, so Export never works from old settings | `MainReportEditor.tsx` (its existing refetch call) | Yes: exports now reflect the latest Config |
| R10 | Rule 11 funds paragraph numbered "iv." in every case; "kinldy" corrected; the CARO "not applicable" sentence highlighted for editing like the other placeholders | `legalRegulatoryWordings.ts`, `auditReportGenerator.ts` | Yes |
| W1 | Setup step 3: "Save and continue" saves the signing details first and moves on only if the save succeeded | `AuditReportSetup.tsx` | No |
| W2 | Main Report and IFC: an "Unsaved" chip beside Save (outside the button, whose text stays exactly "Save") when the draft differs from what is saved; a question (Save, Discard, Stay) before leaving by a top tab, a `?tab=` link, a sidebar link, a shortcut, a change of assignment or Log Out; the window is held on close while unsaved. Unsaved edits in a Main, IFC or CARO preview hold a leave in the same way | `MainReportEditor.tsx`, `IFCReportEditor.tsx`, `AuditReport.tsx`, using the existing leave gate (`src/lib/screenLeave.ts`) and `src/lib/heldUnload.ts` without editing them | No |
| W3 | Main, IFC and CARO previews ask before "Reset to Template", "Back to Edit", "Questionnaire" and the "Not done" list, only when the preview has unsaved edits | the three editors | No |
| W4 | "Save Preview" shows the reason when the save is refused | the three editors; `useAuditReportDocument.ts` only if the reason cannot be read otherwise | No |
| S1 | Config text boxes (predecessor name and date, branch locations, the two annexure letters) keep what is typed and save when the user leaves the box; one quiet "Saved" tick in the pane header; no success toasts from Config. Switches and Profit or Loss still save at once | `MainReportEditor.tsx` | No |
| S2 | The "Select Profit or Loss" message shows once | `MainReportEditor.tsx` | No |
| S3 | The Setup wizard stays on its step when the save is refused; "Report unlocked" shows only when the unlock succeeded | `AuditReportSetup.tsx`, `AuditReport.tsx` | No |
| S4 | The three figure boxes can be cleared; an empty box means 0 | `AuditReportSetup.tsx` | No |
| S5 | On a finalised report or closed assignment, Main Report's Save and the Config controls are disabled, with the reason shown once | `MainReportEditor.tsx`, flag passed from `AuditReport.tsx` | No |
| S7 | Export file names: no doubled "FY", unsafe characters removed, and the CARO file named with client and year like the others | `ReportExport.tsx` and a pure helper in `src/lib/` | File name only |
| S8 | The readiness check and its warning agree: UDIN is listed as its own optional line, not hidden inside a warning that does not test it | `ReportExport.tsx` | No |

Calls made by the designer inside these fixes (the owner may change any of them):
- R7 wording: "…previously issued standalone financial statements for the year ended {previous year end}, which were
  audited by {name}, the predecessor auditors, who, vide their report dated {date}, expressed an unmodified opinion."
  The paragraph stays highlighted, because "unmodified" is still the user's to confirm.
- R8 is a warning, not an automatic rebuild, so nothing a user typed into a preview is ever replaced without their
  action.
- S5 disables Main Report's Save and Config controls only. Other Main Report fields, IFC and Setup are left as today,
  because the owner ruled out a general read-only state and a test pins IFC's Save.
- S8 treats UDIN as optional for readiness, as the code does today.
- W2 on a refused "Save" in the leave question: the user stays, with the reason shown.
- W2 covers unsaved preview edits in all three previews too (the preview is the exported document), not only the form
  drafts. CARO answers and remarks already save themselves and need no question.
- W2 and "Finalise report": with unsaved text on screen, the button asks the same question first (Save, Discard, Stay)
  and finalises only after Save succeeded or Discard was chosen. With nothing unsaved it works on one click as today.
- W2 on a report that is already finalised, or on a closed assignment: text typed there cannot be saved, so the
  question offers Discard and Stay only.
- S5 also skips the three automatic setup writes Main Report makes on opening (IFC applicability and public-company
  flags) when the report is finalised or the assignment closed. They are refused there anyway and each refusal shows a
  toast; skipping them is what makes "the reason shown once" true. Nothing stored changes.
- British spell-check for the module's text boxes was considered and dropped: the dictionary is chosen in
  `electron/main.cjs`, which this task does not edit. It is listed in section 7.

## 7. Known limits that remain

- The window's own Back and Forward are not held by the leave question (same as Form No. 26).
- Spell-check still underlines British spellings in the module's text boxes (needs a change in `electron/main.cjs`).
- Reports whose preview was saved before this change keep their old headings and paragraphs until the user resets the
  preview (R6, R7, R10 change only newly built text).
- The items the owner ruled "no" (section 2) stay as they are, including one-click finalise for every role, the date
  printed as 2026-12-05, and the Section 143(3) cards whose text does not print.
- The user-manual screenshots and the module tour GIF for this screen will show the old look until re-recorded.

## 8. How it will be proved

- Unit tests (vitest) for every new pure helper and for the report text changes (R6, R7, R10, S7).
- Existing checks must stay green: `ReportExport.logo.test.tsx`, `scripts/test-ifc-report.cjs`,
  `scripts/test-evidence-links.cjs`, `scripts/test-t003-authorization.cjs`, the caro and reportEvidence unit tests,
  `tsc`, the whole vitest run (three known Node-runner files fail on main and are not ours).
- **Document proof**: for the same invented assignment, build the generated HTML of Main, IFC and CARO and the Word
  file before and after; they must be identical except for the lines R6, R7 and R10 change. Done on a report with
  default letters (expect no difference from R6) and on one with changed letters and a predecessor auditor.
- Real-window pass on a throwaway profile with invented data: every tab, light and dark, at 1440, 1280 and 1100; states
  not started, in progress, finalised, closed, CARO applies / clause (xxi) only / does not apply, IFC applies or not,
  Staff and Manager; each fix in section 6 exercised by hand as a user; keyboard-only pass of each tab.
- Before-and-after screenshots of each tab for the owner.

## 9. Left to the builder

- Exact class names, spacing values and component file split, within the kit of 5.1 and the house tokens.
- How "one row open at a time" is held in CARO, as long as it is view state only.
- How the tab dots are derived, as long as no new data load is added to `ReportExport.tsx` and a dot is never a guess.
- Whether the hidden Key Audit Matters editor and the unused `IFCNavigator` import need a token-only tidy so they do not
  break the build; no redesign of either. Older dead code found is listed in the report, not removed.

## 10. Order of work

1. The kit (5.1) and the page frame (5.2).
2. Setup. 3. Main report (Config first). 4. CARO 2020. 5. IFC report. 6. Export.
7. The report text fixes R6, R7, R10 with the document proof, kept as their own step so they can be reviewed alone.
8. Whole-module review, real-window pass, docs (CURRENT_STATUS, SESSION_HANDOFF, NEXT_TASKS, FEATURE_REGISTER,
   SCREEN_MAP entry, MODULE_TOURS note).

Each fix in section 6 is done in the step that owns its file.

## 11. Notes for the builder from the pre-build check

- **Leave gate.** `registerScreenLeaveCheck` is exported from `src/contexts/EngagementContext.tsx`; the ready-made
  `createUnsavedLeaveCheck` saves silently and asks only Stay or Leave, so Save / Discard / Stay needs the module's own
  check. The gate's `request` is not exported: a change of top tab, a same-page `?tab=` link (these bypass the gate and
  `AuditReport.tsx` then switches tab) and "Finalise report" must be asked by the page itself. `src/lib/heldUnload.ts`
  is usable as it is.
- **IFC test** (`scripts/test-ifc-report.cjs`): the editor is mounted under `AuthProvider` only, so no router or
  engagement hook and no new required prop inside it; "Back to Edit" is clicked straight after "Save Preview", so the
  W3 question must not appear for unchanged text; one button must have the exact text "Save".
- **Export test** (`ReportExport.logo.test.tsx`): `ui/button` is mocked to export only `Button`, and
  `EngagementContext` only `useEngagement`. Anything used inside `ReportExport.tsx`, kit pieces included, must import
  nothing else from those two modules.
- **R9.** Widen the existing refetch condition in `MainReportEditor.tsx` (`saveSetupPatch`) to every Config save, and
  keep to the loading rule in 5.2.
- **W4.** `useAuditReportDocument` already returns `error`; no hook change is needed.

## 12. Settled by the owner on 6 December 2026

1. **Tab dots.** None. The mockups showed dots; they are not built.
2. **R7 date.** The predecessor auditor's report date prints inside the sentence in long form, "1 September 2025",
   built from the stored `YYYY-MM-DD` text without passing through a time zone. The report's own signing date is not
   changed (R5 is "no").
3. The designer's calls listed in section 6 stand.
