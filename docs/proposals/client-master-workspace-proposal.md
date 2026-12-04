# Client Master workspace: proposal for approval

Status: **proposal only. No code, schema or API has been changed for this brief.** Date: 3 December 2026.
Scope: one Add / Edit Client workspace for ICAI VERA, shared with Edit Auditee (Financial Statement Review) and aligned with the Permanent Audit File.

## 1. What exists today (inspection)

**Screens that edit the same client**

| Screen | File | Saves through |
|---|---|---|
| Add / Edit Client (Admin Settings > Clients, Create Engagement) | `src/components/clients/ClientFormDialog.tsx` (+ `ProfileFormShell.tsx`, `ClientIdentityFields`, `ClientCategoryPicker`, `GstRegistrations`, `AddressTypeToggle`, `TallyClientPrefill`) | The renderer writes `clients` directly through `sqlite-query` |
| Edit Auditee (Financial Statement Review > Master) | `src/modules/fsg/components/Master/AuditeeFormModal.jsx` (now a wrapper around the screen above) | Client record as above, then `fsg:entity:save` for the auditee settings |
| Permanent File > Entity | `src/modules/permanent-file/Entity.tsx` | Main process: `saveClientMaster()` and `saveEntity()` in `electron/permanent-file/entities.cjs` |

**Storage today**

| Data | Where | Note |
|---|---|---|
| Name, constitution, PAN, CIN/LLPIN, address, state, PIN, address type, category, contact, notes, Tally flags | `clients` | `industry` = Category. `address_type` added in migration 6 (in the working copy, see section 8) |
| GSTINs | `client_gstins(client_id, gstin, name, taxpayer_type)` | Many per client. No state or status column |
| Trade name, incorporation date/place, TAN, group details, audit partner, key personnel, `branches_json` (branch *addresses*, text) | `permanent_file_entities` | One row per client |
| People (partners, directors, KMP, beneficial owners, signatories) | `permanent_file_people` (dated, versioned) | Kinds: director, kmp, partner, shareholder, beneficial_owner, related_party, group_company, committee, authorized_signatory |
| Branches (names) | `fsg_branches(entity_id, name)` + `entities.has_branches` | Financial Statement Review only. `has_branches` is read in 39 places |
| Auditor | `auditors(entity_id, firm, FRN, name, membership_no...)` | Per auditee, read live by reports |
| Financial periods and locks | `entity_periods(locked, is_final, final_sign_*...)`, lock/unlock via `entityPeriod:lock` / `entityPeriod:unlock` | Unlock needs a typed confirmation |
| Constitution list | `src/data/constitutionTypes.ts`: company, private limited, unlisted public, LLP, partnership, proprietorship, trust, society, AOP, HUF, cooperative | |

**Findings that matter for the design**

1. Branches live in three places (`fsg_branches`, `entities.has_branches`, `permanent_file_entities.branches_json`) and do not agree with each other.
2. The Add / Edit Client form writes `clients` directly, so it **skips the checks that `saveClientMaster()` applies** (manager-or-above, PAN-versus-constitution, GSTIN reconciliation when the PAN changes). The brief asks to preserve validations and permissions, so the workspace should save through one main-process path.
3. A client name change updates `engagements.client_name` for **every** engagement, including closed and finalised ones. This breaks brief item 8.
4. The auditor is read live, so changing it today would alter an already finalised report. There is no snapshot and no history.
5. The Tally prefill reads company details and stores only `tally_access` and `tally_company`. There is no "last synchronised" value and no import preview beyond the fill itself.
6. Edit Auditee also writes `entities` (name, constitution, PAN, CIN, address, business type) as a copy of the client. Triggers added during this session keep business type in step with Category (section 8).

## 2. Proposed screen structure

Modal 1100-1200 px wide, up to 90% of the viewport height. Fixed header, fixed footer, **only the content area scrolls**. On mobile it becomes a full-screen form with the navigation as a top selector. Light and dark themes use the existing tokens only.

- **Header (fixed):** initials badge, "Add Client" or "Edit Client", client name and constitution, status chip, close.
- **Navigation (fixed, 220-240 px), three groups:** Client Master (General Details, Statutory Registrations, Locations & Branches, Contacts), Audit Administration (Auditor Assignment, Financial Periods), Additional Settings (Tally Integration, Internal Notes). A dot or count on an item marks a section with validation errors. A second marker shows the section has unsaved edits.
- **Content:** at most two columns. 40-44 px fields, 16 px between fields, 24 px between sections, 8-12 px radius.
- **Footer (fixed):** required-fields note, Cancel, Save changes. Save is disabled until something changed.
- **One form state** is held above the sections, so edits survive moving between sections. Closing with unsaved edits asks for confirmation using the styled in-app dialog (`ConfirmDialog`), not the browser box. Validation is inline, and the first section with an error is opened on a failed Save.
- **Add Client** uses the same workspace. Sections that need a saved client (Locations & Branches beyond the registered office, Auditor Assignment, Financial Periods, GST linkage) are shown but read-only with "Available after the client is saved".

## 3. Field mapping per section

| Section | Fields (existing storage unless marked **NEW**) |
|---|---|
| General Details | Legal / client name, constitution, Category / Nature of Business (one field, already merged), PAN, trade name (`permanent_file_entities.trade_name`), primary status |
| Constitution-specific block (shown automatically) | Company, Private/Public: **CIN** (`clients.cin`). LLP: **LLPIN** (`clients.cin`). Proprietorship: proprietor details **NEW** (or a Permanent File person). Partnership: firm registration details **NEW**. Trust, Society: registration details **NEW**. HUF: Karta details **NEW** (or a Permanent File person) |
| Statutory Registrations | GST status (Registered / Not registered / Not applicable) **NEW**; GSTIN list (`client_gstins`, state derived from the first two digits of the GSTIN, no new column); PAN-inside-GSTIN check (exists); TAN (`permanent_file_entities.tan`); Udyam registration **NEW** |
| Locations & Branches | Registered office = client address, state, PIN (exists). Head office = "same as registered" flag or its own address. Branches = the Financial Statement Review branch list. Structured location rows (address lines, state, PIN, GSTIN link, active/inactive) are phase 2 |
| Contacts | Contact person, email, phone (exists); further people stay in Permanent File |
| Auditor Assignment | Audit firm, partner (exists, firm list now comes from Settings > Firm and the Global list); assignment history **NEW** |
| Financial Periods | `entity_periods` list with Lock / Unlock, moved to an administrative panel |
| Tally Integration | `tally_access`, `tally_company` (exists); connection status and import preview from the existing prefill call; last synchronisation **NEW** |
| Internal Notes | `clients.notes` |

## 4. Component reuse plan

Kept: `ProfileFormShell` (becomes the fixed header / nav / footer shell), `ClientIdentityFields` + `useIdentityFields` (PAN / CIN / LLPIN rules, T-116), `ClientCategoryPicker`, `GstRegistrations`, `AddressTypeToggle`, `StateSelect`, `TallyClientPrefill`, `DuplicateClientWarning`, `ConfirmDialog`, `FirmPartnerPicker`, `BranchMaster`, the Excel / FSR button styles.
New: section components (one per navigation item) and one `useClientMasterForm` state hook. `AuditeeFormModal` keeps its job as the wrapper that adds Financial Statement Review settings and then saves them.
Removed: the three-column all-in-one layout and the "This client has branches" checkbox (see item 5 below).

## 5. Dependency analysis and decisions needed

1. **Single save path (recommended, needs approval).** Route Add / Edit Client through one main-process function based on `saveClientMaster()`, so permissions and validations are identical everywhere. This touches `electron/permanent-file/entities.cjs` and adds one IPC channel. It also makes the manager-only rule apply to the Add / Edit Client screen, which it does not today.
2. **Branch availability.** Derive "has branches" from branch records. 39 code paths read `entities.has_branches`. Recommended: keep the column, set it automatically from the branch list (a trigger, as done for Category), and remove only the checkbox. A full removal needs a code change in all 39 places.
3. **Constitution-specific data.** CIN and LLPIN need nothing. Proprietor, firm registration, trust / society registration and Karta details have no storage. Options: **(A)** one `registration_details_json` column on `permanent_file_entities`, so Permanent File and the client share the same record; **(B)** a new table. Recommend A.
4. **GST status.** Needs a stored status to tell "Not registered" from "Not applicable". One small column on `clients`. GSTIN state is derived, not stored.
5. **Historical protection.** Stop rewriting `engagements.client_name` on closed or finalised engagements. Snapshot the auditor and client name into `entity_periods` when a period is finalised, so later master changes cannot alter a signed report. Both are behaviour changes.
6. **Auditor assignment.** Treat the client-level auditor as the default for new engagements. This needs the finalisation snapshot above plus an assignment-history table, or a history kept in the audit trail.
7. **Financial periods.** Move Lock / Unlock to an administrative panel gated by a role check and written to the audit trail. Today `entityPeriod:lock` / `unlock` has the typed confirmation but no role gate that I could confirm in this inspection.
8. **Tally.** Add a "last synchronised" value (one column or a settings entry). "Test connection" and the import preview reuse the existing prefill call.
9. **Permanent File.** Entity.tsx and the new workspace must read the same fields: trade name, TAN, incorporation details and `branches_json`. Recommended: Permanent File keeps its own tab for the extra fields and the workspace shows the shared ones. `branches_json` should become a view of the branch list, not an independent copy.

## 6. Database and API changes (all need your approval)

| # | Change | Required for |
|---|---|---|
| D1 | `clients.gst_status` | GST status |
| D2 | `permanent_file_entities.registration_details_json` (or a new table) | Constitution-specific details, Udyam |
| D3 | Finalisation snapshot columns on `entity_periods` | Historical protection, auditor assignment |
| D4 | `auditor_assignment_history` table | Assignment history |
| D5 | `clients.tally_last_sync` | Tally section |
| D6 | Trigger: `entities.has_branches` follows branch records | Removing the checkbox |
| A1 | One main-process save channel for client master | Single save path |
| A2 | Lock / unlock role check + audit trail entry | Periods |

Phase 2, only if wanted: a `client_locations` table with structured rows (address lines, state, PIN, GSTIN, status) replacing `branches_json` and the branch names.

## 7. Potential regressions and conflicts

- `ClientFormDialog` is used by Admin Settings and Create Engagement, and `AuditeeFormModal` by Master. The Edit Auditee UI test (`scripts/test-fsg-ui.cjs`, "T-088 Edit Auditee saves a changed address") must be updated for the new structure.
- Adding the manager check to Add / Edit Client may block a role that can create clients today. Needs a decision.
- Changing `engagements.client_name` behaviour changes what users see in older engagement lists.
- Removing the checkbox changes how an auditee gets branches; existing auditees with branch rows but `has_branches = 0` would flip on.
- Two migrations are already in the working copy (see below), and the schema file and the migration list must stay in step.
- Dark mode: new section components must use tokens only; the current shell mixes a few fixed colours (the Excel buttons on the Stock page are FSR-only and out of scope).

## 8. What is already in the working copy (uncommitted)

These were built during this session on your earlier instructions and are **not committed**: the merged Add / Edit Client screen, the Category / Nature of Business merge, GST registered switch with PAN check, address type and state, branches dialog, auditor picker with Edit firm, and two database changes: **migration 6** (`clients.address_type`) and **two triggers** keeping `entities.business_type` in step with Category (`sqlite/schema/10_fsg_tables.sql`, plus a one-time backfill in `electron/fsg/db/schema.js`). If you prefer the workspace to start from a clean slate, say so and I will set these aside.

## 9. Proposed phases (after approval)

1. Shell, navigation, single form state, unsaved-changes guard, per-section error markers, General Details, Contacts, Internal Notes, Locations (registered / head office + branches). No new database change.
2. Statutory Registrations (D1, D2) and constitution-specific blocks.
3. Auditor Assignment and historical protection (D3, D4, A2).
4. Tally section (D5) and Permanent File alignment.
Each phase ends with a type check, FSR lint, the scoped unit tests and the UI test for the screens it touches.

## 10. Questions for you

1. Approve the single main-process save path (A1)? Which roles may add or edit clients?
2. Constitution details: option A (extend `permanent_file_entities`) or B (new table)?
3. Keep `entities.has_branches` as an automatic column (recommended) or remove it everywhere?
4. May finalised and closed engagements keep their original client name and auditor (D3)?
5. Start phase 1 with no database change, as recommended?
