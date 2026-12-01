# Tax Audit redesign: duplicates (T-090, 1 December 2026)

Scope: the Form 3CA/3CB/3CD workspace (years up to 2025-26) and the "Create New Audit Execution" dialog. The Form No. 26 workspace was not changed.

| Duplicate | Where it was | What was done |
| --- | --- | --- |
| Client name and financial year under the title | Page header; also in the top bar | Removed from the header |
| "Tax Audit Beta v0.1 RC1", "Income-tax Act, 1961", "Rule 6G" chips | Page header | Moved into the "About this module" popover |
| Applicability chip ("Not assessed" and others) | Page header and Setup toolbar; also the Applicability Result panel and the Overview tile | Removed from the header and the Setup toolbar |
| "Form 3CA + 3CD" chip | Header and Setup toolbar | Kept in the header only |
| "Setup and Applicability" section title | Under the tab of the same name | Removed; its description stays |
| Three status chips at the foot of the UDIN card | Repeated the three selects above them (the card header chip shows the overall state) | Removed |
| "3CD Review Progress" card | Same figures as the "Clause Progress" tile | Its progress bar moved into the tile; card removed |
| "Reference Area: …" text and "Open Area" button | Every programme item | One link "<Area> ↗" with the same handler |
| "Suggested Evidence:" caption | Every programme item | The evidence text stays once, as a muted line; the caption is its tooltip |
| "Required" and "Not started" chips | Every programme item | Required is a crimson dot with hidden text; the status shows in its select |
| Working Reference and Remarks | Open on all 49 items | In the row opened by the chevron; a tinted chevron marks a filled row |

## Kept although the mockup omits it

- **CA Workflow Snapshot** (Overview). It repeats some tiles but also shows Setup state, the applicability reason, the evidence-expected count and the export state. Collapsed to one row.
- Acknowledgement card keeps the application's title "Professional Responsibility and Disclaimer"; its description is one line with the full text on hover.
