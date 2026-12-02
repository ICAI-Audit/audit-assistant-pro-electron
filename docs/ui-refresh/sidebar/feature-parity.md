# Sidebar redesign: feature parity (T-118)

Links read from the running app (synthetic profile, 1536x864, expanded), before and after. Order of the shared items is unchanged: **yes**.

| # | Menu item (before) | After |
| --- | --- | --- |
| 1 | Dashboard | present |
| 2 | Assignments | present |
| 3 | Permanent File | present |
| 4 | Appointment & Engagement | present |
| 5 | Compliance Applicability | present |
| 6 | Materiality & Risk Assessment | present |
| 7 | Audit Execution | present |
| 8 | Financial Statement Review | present |
| 9 | Audit Report | present |
| 10 | Tax Audit | present |
| 11 | Review Notes | present |
| 12 | Evidence Vault | present |
| 13 | VERA Tools | present |
| 14 | Feedback | present |
| 15 | Audit Trail | present |
| 16 | Completion | present |
| 17 | Admin | present |
| 18 | Admin Settings | present |

Added: a gear link in the profile card to the existing `/settings` route (the sidebar had no such link before). Routes, handlers, active-route detection (`pathname === href`), the engagement requirement (disabled with a hint when no engagement is selected), the admin-only items, the Alt access-key underlines, the Collapse / Expand button and its state (manual choice, automatic below 1440px, reset on sign-in) are the same code.

## Static placeholders and what would make them live

| Piece | State | To make it live |
| --- | --- | --- |
| Search box ("Search anything…", Ctrl K) | Visual only: the app has no global search or command palette | A command-palette component and a key handler |
| Review Notes badge | Hidden (`SIDEBAR_PLACEHOLDERS.reviewNotes = 0` in `AppSidebar.tsx`) | A count of pending review notes for the engagement |
| Evidence Vault amber dot | Hidden (`evidenceAttention = false`) | A flag for evidence awaiting action |
| Tax Audit "62%" in the rail tooltip | Not shown: no progress value is computed outside the page | Share the Tax Audit progress value with the shell |
| Assignments badge | **Live**: number of engagements not completed or archived, from the existing engagement list | n/a |
| Profile card | **Live**: logged-in user name and role | n/a |
