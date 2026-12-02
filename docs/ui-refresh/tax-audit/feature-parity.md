# Tax Audit redesign: feature parity (T-110, 1 December 2026)

Presentation only. Handlers, payloads, validation, calculations, persistence and export code are unchanged. Evidence is a session-only Playwright click-through on an isolated synthetic profile (34 of 35 checks at the redesign; the failing export check passes since T-111) and screenshots in `before/` and `after/`. This is not owner UAT.

| Area | Controls, and where they are now | Checked by click-through |
| --- | --- | --- |
| Header | Refresh Prefill, Review Queue (top right); Form chip; AY review chip when it applies; info popover | Popover text, Refresh, queue and opening a clause |
| Overview | 8 tiles (three still open the Review Queue); acknowledgement A to I, checkbox, name, Save; Known Limitations; Workflow Snapshot and Pilot Diagnostics collapsed | Save stored; both rows expand; a tile opens the queue |
| Setup and Applicability | Same fields in three cards; Recalculate and Save; result panel with warnings | Turnover stored; result shown |
| Acceptance and Eligibility | Section rail A to F (one section shown at a time); response and remarks per item; status panel; progress bar; Save | Answers in two sections kept and stored |
| Compliance Tracker | Same fields in three cards; warnings; Save Tracker | Stored, with the specified-date helper |
| Audit Programme | 7 totals; section rail; search, group and status filters; Save; per item status, response, assignee, due date, review box, area link; chevron for reference and remarks. A search or status filter lists all matching sections | Every field stored; filters; link navigates |
| 3CA / 3CB | Prefill fields, collapse, Apply prefill, observations on the left; editor on the right; Back, Save draft, Export Word below the left panel; 3CA upload | Open, observation, Save draft, Back, Export Word (fixed in T-111) for both |
| 3CD Clause Workspace | Same three panes and controls; text floor 11.5px | Filters, Prepared, evidence pane toggle |
| Review Summary | Same content; one scrolling pane | Report pack preview; a download started |
| Create New Audit Execution | Same fields; details in one row; name and reference side by side | Member selected; execution stored |

"Done" in the programme rail and section header counts Completed, Reviewed and Not applicable, as the existing completion percentage does.

## Not click-tested

Attach, upload and unlink of evidence; Approve, Reviewed and unlock of a clause; the structured clause tables; Word, PDF and HTML Form 3CD exports; certificate upload and delete.

## Fixed afterwards (T-111, 1 December 2026)

Form 3CA and 3CB "Export Word" now write the file: the hanging indent is given as `hanging: 360`, and the title lines inside the template's `<header>` are exported (they were skipped).

## Decisions for tabs without a mockup, and other choices

- 3CA/3CB: two panes as the other letter editors. 3CD workspace: existing panes sized to the window. Review Summary: existing cards with the shared card style, scrolling inside the tab; its two wide tables have a minimum width of 1040px.
- Sidebar colour changed to #0F1E3D for the whole application (one shared token).
- Roomier column sizes start at 1800px wide, because at 1536px the sidebar is open.
- Where an engagement also keeps a Form No. 26 draft, its notice sits above this page, which then scrolls by the notice's height (not exercised).

## Existing test updated (T-111)

`node scripts/test-tax-audit-ui.cjs --short` now reads the Act and Rule from the "About this module" popover, reads the update name from the header label's tooltip, and opens the two closed Overview cards before comparing page text. The Overview and Clauses text in `threecd-snapshot.json` was recorded again; tabs, audit rows and clause rows are the original recording.

## Split Workbench / Calm Professional pass (2 December 2026, uncommitted, not owner-accepted)

Presentation only; every control, label, handler and default is kept. Where each control now lives:

| Tab | Change |
| --- | --- |
| Header and tab bar | One row; chips "Form 3CA + 3CD" and "AY review required"; the info popover and Refresh Prefill / Review Queue unchanged. Tabs are a pill track that scrolls with edge fades. |
| Audit Programme | Sections rail, item list, detail panel. Status is a five-way radio group (same five values); Response, Assigned to, Due date, Working Reference, Remarks, the evidence/area link ("Open") and "Mark as reviewed" moved into the detail panel; the per-row Status/Response selects and the expand arrow are gone from the list (same state, same handlers, same save). Required stays a small blue dot. |
| Overview, Setup, Acceptance, Tracker | Restyled; Setup's applicability reason is a full-width notice; Acceptance rail and status panel resizable. |
| 3CA/3CB, 3CD, Review Summary | Shared theme only (scoped to `.tax-audit-ui`); 3CD clause list and evidence panel resizable. |
| Resizable panels | 64 to 300px for left rails (default 300, 240 below 1280px wide), 64 to 420px for right panels; width remembered per user in localStorage `vera.taxAudit.panelWidth.<user>.<panel>`. |

"Create New Audit Execution" belongs to the Audit Execution module and was not changed. Form No. 26 workspace was not restyled.

## Round 2 (2 December 2026, uncommitted)

- One vertical scroll per tab: while Tax Audit is open the shell main loses its padding and scroll (CSS only, `main:has(.tax-audit-ui)`); the workspace body scrolls, working panes (Audit Programme, Acceptance, 3CD, Review Summary) scroll inside themselves.
- Headings that repeated the tab name (Setup, Acceptance) are gone; each tab has one 36px action row with the same status chips and buttons. The Tracker heading text is kept inside its action row.
- 3CD clause list: the two rows of filter chips became one Filter dropdown beside the search box (All, Attention, Need Evidence, Evidence, Remarks, Reviewed, with their counts; same logic). The text snapshot `scripts/tax-audit-form26/threecd-snapshot.json` was updated for this layout change only.
- Review Summary: outcome cards (Overall status, Items pending, Open remarks, Evidence coverage; existing values only) above a section list and one detail area (Report readiness, Clause review, Working Paper Report Pack, Statutory Form 3CD Export); every control and handler is kept.
- Font sizes come from `--ta-fs` per screen (13, 12.5 for 3CA/3CB, 12 for 3CD and Review Summary, 12 below 1366px wide or 800px high).
