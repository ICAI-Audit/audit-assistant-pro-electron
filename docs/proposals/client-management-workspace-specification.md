# Client Management workspace: specification for approval (version 2)

Status: **specification. Decision recorded 3 December 2026: Ownership & Management is built on the PAF tables (D10, section 17 item 7). The ten other decisions in section 17 are still open. No migration has been run for this brief.** Date: 3 December 2026.
This version supersedes [client-master-workspace-proposal.md](client-master-workspace-proposal.md) and adds **Ownership & Management** (Directors, Shareholders, KMP, Authorised Signatories and the constitution-specific registers). It was written after reading the source and the approved Permanent Audit File (PAF) documents in `docs/project/paf/`.

## 0. Summary and the one conflict that decides the design

1. **The registers you describe already have an approved design.** `docs/project/paf/PAF_DATABASE_DESIGN.md` defines directors, shareholders (with share classes and share capital), partners, KMP and the effective-dated history on top of the existing `permanent_file_people` table, with revisions, audit events and access grants. That design is **not yet in the application** (the DDL is "written for review"), and a separate worktree (`claude/paf-implementation-635a9b`) is implementing PAF in stages. Your instruction not to create parallel registers means **Client Management must read and write those same tables**, not new ones.
2. **Some of your requests collide with the approved PAF scope** (section 13): a beneficial-ownership register, committee registers, letters, and a new cross-module integration. They need a scope decision before they are built.
3. **Recommended order:** build the workspace and every section that needs no new storage first (phases 1 to 3). Build Ownership & Management **on the PAF tables when PAF Package E lands**, or, if you want it sooner, as an interim screen on the existing `permanent_file_people` API with no migration. Section 12 lists the decisions.

## 1. Existing functionality inventory

| Area | What exists today | Where |
|---|---|---|
| Client master | Name, constitution (11 options), Category, PAN, CIN or LLPIN, address, state, PIN, address type, contact, notes, Tally flags | `clients`; `src/components/clients/ClientFormDialog.tsx` |
| Identity rules (T-116) | PAN, CIN, LLPIN formats; required-ness by constitution; duplicate-PAN lookup | `src/shared/clientIdentity.ts`, `ClientIdentityFields.tsx` |
| Server-side client rules | Manager-or-above; PAN-versus-constitution check (C, F, P, H, T); CIN only for companies, LLPIN only for LLPs; GSTIN reconciliation when the PAN changes; PIN format | `saveClientMaster()` in `electron/permanent-file/entities.cjs` |
| GST | Many GSTINs per client, PAN-inside-GSTIN check, number of registrations | `client_gstins`; `GstRegistrations.tsx`; GST tools and Tax Audit read it |
| Duplicates | Possible-duplicate warning by name, PAN, CIN | `DuplicateClientWarning`, `src/lib/clientDuplicates.ts` |
| Tally | Allow flag, company name, read-only prefill with "from Tally" marks | `TallyClientPrefill.tsx`, `src/lib/clientTally.ts` |
| Bulk import | Bulk client import dialog | `BulkClientImportDialog`, Admin Settings > Clients |
| Auditee (Financial Statement Review) | Constitution display and code, nature of business (follows Category), has branches, branches, auditor, financial periods, locks, signing authorities (name, DIN, designation) | `entities`, `fsg_branches`, `auditors`, `entity_periods`, `signatories`; `Master/` screens |
| Permanent File entity | Trade name, incorporation date and place, TAN, branch addresses (text), group details, audit partner, key personnel; dated records of kind director, kmp, partner, shareholder, beneficial_owner, related_party, group_company, committee, authorized_signatory; year-end comparison | `permanent_file_entities`, `permanent_file_people`, `electron/permanent-file/*`, `src/modules/permanent-file/*` |
| PF documents | Categories PF-01 to PF-15, versions, SHA-256, verification status, engagement links | `permanent_file_documents`, `_versions`, `_engagements` |
| Auditor-side people | The firm's own partners (with compliance details), Global Auditor list firms and signatories | `partners`, `auditor_firms`, `global_signatories` |
| Safeguards | Client access check on every PF call; effective-record overlap check; past-or-today date rule; closed engagements | `canAccessPermanentFile`, `compareYearEnds`, `engagements.closed_at`, `entity_periods.is_final` |

Not present: a person master shared across roles and clients, share classes and share capital, appointment documents on registers, signing purposes, role-gated lock/unlock, auditor and client-name snapshots at finalisation.

## 2. Proposed screen structure

Fixed header, fixed left navigation (240 px), one scrolling content area, fixed footer. Modal 1100 to 1200 px wide, up to 90% of the height, full-screen on mobile (navigation becomes a drop-down). Maximum two columns, 40 to 44 px fields, 16 px between fields, 24 px between groups, theme tokens only (light and dark). Header: initials, "Add Client" or "Edit Client", name and constitution, status. Footer: required-fields note or "Unsaved changes", Cancel, Save changes.

| Group | Section | Content |
|---|---|---|
| Client master | **General details** | Legal name, constitution, Category / Nature of Business, trade name, **PAN, CIN or LLPIN** (shown by constitution), PAN-versus-constitution validation |
| | **Statutory registrations** | GST status and GSTINs (shown only when registered), TAN, Udyam and other registrations |
| | **Locations & branches** | Registered office, head office, branches (structured rows are phase 2) |
| | **Contacts** | Primary contact (person, email, phone) |
| | **Ownership & Management** | Register cards (below). Optional: a basic client can be saved without any record here |
| Audit administration | **Auditor assignment** | Firm and partner, with the pencil edits already built |
| | **Financial periods** | Read-only list; Lock and Unlock moved out of ordinary editing |
| Additional settings | **Tally integration** | Status, mapped company, test connection, import preview |
| | **Internal notes** | Free text |

**Ownership & Management** opens as a list of register cards, only those that apply to the constitution (section 3). Each card opens a **compact tabular register** with an **As on date** selector and a financial-year selector, and a **contextual add / edit panel** on the right for one record. Historical rows are shown in the table, greyed, and never removed.

Behaviour that applies to the whole workspace (kept from phase 1): one form state held above the sections, every section stays mounted, error counts on navigation items, the first section with an error opens on a failed Save, a styled discard confirmation, Save disabled until something changed.

## 3. Constitution-wise applicability matrix

All existing constitution values are kept. Company, Private Limited and Unlisted Public follow the **Company** column.

| Register | Company (incl. Private, Unlisted Public) | LLP | Partnership | Proprietorship | HUF | Trust | Society, Cooperative, AOP |
|---|---|---|---|---|---|---|---|
| Directors | Yes | | | | | | |
| Shareholders | Yes | | | | | | |
| KMP | Yes (as applicable) | | | | | | |
| Designated Partners | | Yes | | | | | |
| Partners | | Yes | Yes | | | | **Decision D8** (AOP: members) |
| Proprietor | | | | Yes | | | |
| Karta | | | | | Yes | | |
| Members / Coparceners | | | | | Yes | | |
| Trustees | | | | | | Yes | |
| Authorised signatories | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Constitution identifier | CIN | LLPIN | Firm registration | Proprietor details | Karta details | Trust registration | Registration details |

Status of each against the approved PAF scope: **in scope (approved):** Directors, Shareholders, KMP, Partners, Authorised signatories (existing kind). **Proposed extensions needing scope confirmation:** Designated Partners, Proprietor, Karta, Members / Coparceners, Trustees. **Excluded by the approved PAF scope:** committee register (relevant to societies and cooperatives), beneficial-ownership register. Statutory minimums (for example at least two directors of a private company) are shown as warnings, never as blocks.

## 4. Existing-to-proposed field mapping

| Proposed field | Source today | Change |
|---|---|---|
| Legal name, constitution, PAN, CIN or LLPIN, address, state, PIN, address type, Category, contact, notes, Tally flags | `clients` | None |
| Trade name, incorporation date and place, TAN | `permanent_file_entities` | None; shown in General details and Statutory registrations |
| GSTINs | `client_gstins` | State derived from the first two digits; a status column is optional (D3) |
| GST status (Registered, Not registered, Not applicable) | none | One column (D3) |
| Udyam, other registrations | none (PAF design: `paf_registrations`) | Use the PAF table when it lands |
| Branch records | `fsg_branches` (names), `entities.has_branches`, `permanent_file_entities.branches_json` | Three copies today; one authoritative list needed (D5) |
| Director name, DIN, designation, appointment, cessation, status | `permanent_file_people` kind `director` (`attributes_json`) and PAF `paf_director_detail` | Use the PAF detail table |
| Director category, email, mobile, PAN | in `attributes_json` today | Normalised by the person model (section 6) |
| Shareholder, shares, class, voting | `permanent_file_people` kind `shareholder` and PAF `paf_shareholding_detail`, `paf_share_classes`, `paf_share_capital` | Use the PAF tables |
| Face value, folio / DP / client ID, promoter classification | none | Face value on the share class; the rest in role attributes (D6) |
| KMP | kind `kmp` and `paf_kmp_detail` | Use the PAF table; membership number and DIN in attributes |
| Authorised signatory | kind `authorized_signatory`; separately the FSR `signatories` (Signing authorities) | Two lists today: needs a decision (D7) |
| Signing purpose, authority scope, reference, authorisation date, expiry, primary by purpose, status | none | New attributes on the signatory record (D7) |
| Partners, ratios | kind `partner`, `paf_partner_detail`, `paf_ratio_sets` | Use the PAF tables |
| Designated partner, proprietor, Karta, coparcener, trustee | none | Extensions: new kinds on `permanent_file_people` (D8) |
| Supporting document | `attributes_json.documentVersionId` (checked to belong to the client) | None |

## 5. Component reuse plan

Reused as they are: `ProfileFormShell` (workspace), `ClientIdentityFields` and its rules, `ClientCategoryPicker`, `GstRegistrations`, `AddressTypeToggle`, `StateSelect`, `TallyClientPrefill`, `DuplicateClientWarning`, `ConfirmDialog`, `FirmPartnerPicker`, `BranchMaster`, the Permanent File components `History.tsx`, `Entity.tsx`, `UploadDocumentDialog.tsx`, `format.ts` (labels, tones), and the shared `Table`, `Dialog`, `Select`, `Popover` and theme tokens.
New: `OwnershipSection` (cards and the As on date control), one compact `RegisterTable` used by all registers, one `RecordPanel` (add / edit one record), a `PersonPicker` (select, add, link), and the person-duplicate helper (section 6). The Permanent File Entity screen and the workspace should both render these, not copies.

## 6. Person and entity relationship model

**What exists:** `permanent_file_people.subject_id` is a stable id for one person or entity **within a client**. The same `subject_id` under two kinds (for example a director who is also a KMP) is already one person with two roles. Identity details (name, PAN, DIN, contact) sit inside each record's `attributes_json`, mixed with role details.

**Recommended model (client-scoped, no cross-client person master):**
- **Person (identity):** one per client. Individual or non-individual. Name, PAN or CIN, DIN, email, mobile, and an optional link to another **client record** when the person is itself a client (a corporate shareholder).
- **Role record (effective-dated):** the existing `permanent_file_people` row, pointing to the person. Role details go in the PAF detail tables.
- One person holds any number of roles. Changing a role never edits the identity of another role.
- **Duplicate control:** an exact PAN, DIN or CIN match **within the client** blocks a second person (offer to reuse). A match in another client the user can access produces a suggestion only. A name match is never used to merge or link.

**Why not a global Person Master:** client access in VERA is per client. A global person table would show a person's PAN or contact to a user who has no access to that person's other clients. If you still want one, **D4** describes the controls it would need (identity-only fields, access check on every read, link by consent).

Proposed ERD (the PAF tables are named as in `PAF_DATABASE_DESIGN.md`; \* marks what is new in this specification):

```mermaid
erDiagram
  clients ||--o{ client_persons : has
  clients ||--o{ permanent_file_people : "role records"
  client_persons ||--o{ permanent_file_people : "holds roles"
  client_persons }o--o| clients : "is itself a client"
  permanent_file_people ||--o| paf_director_detail : detail
  permanent_file_people ||--o| paf_shareholding_detail : detail
  permanent_file_people ||--o| paf_kmp_detail : detail
  permanent_file_people ||--o| paf_partner_detail : detail
  permanent_file_people ||--o| signatory_authority : "authority*"
  paf_share_classes ||--o{ paf_shareholding_detail : class
  paf_share_classes ||--o{ paf_share_capital : outstanding
  permanent_file_people }o--o| permanent_file_versions : "supporting document"
  clients ||--o{ client_gstins : has
  clients ||--|| permanent_file_entities : profile
  entity_periods }o--|| clients : "via entities"
```
`client_persons` and `signatory_authority` are new (section 10, D2 and D7). Everything else exists or is already in the approved PAF design.

## 7. Registers: fields, validation and history

**Directors.** Name (person), DIN (8 digits), PAN, designation, category (Executive, Non-executive, Independent), appointment, cessation, email, mobile, status (Active, Ceased), documents. Rules: DIN 8 digits and unique in the client; appointment not in the future; cessation after appointment; no overlapping records for the same person and role; a cessation closes the record and keeps it. A signatory flag is **derived** from the signatory register, not typed.

**Shareholders.** Individual, Corporate or Other; PAN or CIN by type; folio / DP / client ID; class; number of shares; face value (on the class); effective date; promoter classification. **Percentages are calculated, never typed:** shareholding % = shares ÷ outstanding shares of that class **as on the effective date** (`paf_share_capital`); voting % uses the class's voting ratio (`votes_num / votes_den`). Rules: shares are whole numbers at or above 0; the total held for a class on a date cannot exceed shares outstanding (block); a total below 100% is a warning (unissued or unlisted holders); effective dates must not overlap for the same holder and class. Shows a **shareholding pattern as on a date** and **year-end comparisons** (reusing `compareYearEnds`). A corporate holder can link to a client record.

**KMP.** Designation (Managing Director, Whole-time Director, CEO, CFO, Company Secretary, Manager, other), name, PAN, DIN where applicable, membership number where applicable, appointment, cessation, status. An existing director is **picked from the person list**, so no duplicate is created.

**Authorised signatories.** Person, designation, nature and scope of authority (multiple), effective from, valid until, authorisation reference and date, supporting document, **primary signatory per purpose**, status (Active, Expired, Revoked). Rules: valid until after effective from; only one primary per purpose on a date; Expired is calculated from the date, Revoked is an explicit action with a reason; a record is never deleted.
**Use in documents.** A document screen can offer only the signatories whose authority covers the purpose on the **document date**, and warn when one is chosen outside it. This is advisory: **general authorisation never overrides a statutory signing requirement** (for example who must sign financial statements or the audit report), and the statutory rule stays the user's responsibility. Wiring this into engagement letters, management representation letters and statutory documents is a cross-module change (D9).

**Other registers (extensions, only if confirmed).** Partners and Designated Partners (profit-sharing ratios use `paf_ratio_sets`); Proprietor (exactly one active); Karta (exactly one active) and HUF members; Trustees. Same history rules.

## 8. Historical data and engagement protection

- **Effective-dated, never overwritten.** An edit that changes a role ends the old record and starts a new one; a correction keeps a revision (PAF `paf_record_revisions`). Nothing is deleted.
- **As on date and financial year.** Every register has an As on date control and a financial-year view, resolved by effective dates.
- **Finalised engagements are frozen.** At finalisation (`entity_periods.is_final` or a closed engagement) the registers as on the period end, the client name, the constitution and the auditor are **snapshotted** (PAF `paf_engagement_assembly` and `paf_engagement_evidence`). Later changes to the master do not alter what a finalised engagement shows.
- **Today's gap:** a client name change rewrites `engagements.client_name` on closed and finalised engagements, and the auditor is read live. Both change under this specification (D1).
- **Locking.** Locking and unlocking a period moves to an administrative panel with a role check and an audit-trail entry.

## 9. Permanent Audit File integration

The authoritative data is the PAF set: `permanent_file_entities`, `permanent_file_people` and the PAF detail tables. Client Management and the Permanent File screens read and write the **same rows**; neither keeps a copy. Branch addresses in `branches_json` become a view of the one branch list. Approved PAF features, the exclusions and PF-01 to PF-15 are untouched. Engagement-specific historical versions are served by the as-on-date rules above. Because PAF is being built in another worktree, any new table or migration must be agreed with that work first to avoid duplicated migration numbers.

## 10. Database and API dependency analysis, migrations

Nothing below is applied. Each item needs your approval.

| # | Change | Needed for | Overlaps PAF design? |
|---|---|---|---|
| D1 | Stop rewriting `client_name` on closed or finalised engagements; snapshot client name, constitution, auditor and registers at finalisation | Historical protection | Yes: `paf_engagement_assembly` |
| D2 | `client_persons` (identity), `person_id` on role records | Person model | New; the PAF design keys people by `subject_id` only |
| D3 | `clients.gst_status`; optional GSTIN status | GST status | No |
| D4 | Global person master (not recommended) | Cross-client person | New |
| D5 | One branch list; trigger sets `entities.has_branches` from it | Remove the checkbox | No |
| D6 | Role attributes: promoter class, folio / DP, director category (JSON, no table) | Registers | No |
| D7 | `signatory_authority` (purposes, scope, reference, dates, primary, status); merge or link with FSR `signatories` | Signatories | Extends `authorized_signatory` |
| D8 | New kinds: designated partner, proprietor, karta, coparcener, trustee (relax the CHECK) | Extensions | Extends `permanent_file_people` |
| D9 | Signatory selection in reports, letters, financial statements | Document use | Conflicts with "letters" and "cross-module" exclusions |
| D10 | Share classes and capital, detail tables, revisions, audit events, grants | Registers | **Is** the PAF design |
| A1 | One main-process save path for the client master | Same rules everywhere | No |
| A2 | Lock / unlock role check and audit entry | Periods | No |
| A3 | Register APIs: list as on a date, add, end, correct, link person, export | Registers | PAF IPC design |

**Already in the working copy (uncommitted, from earlier in this session):** `clients.address_type` (migration 6) and two triggers keeping the auditee business type in step with Category, plus a one-time backfill. Say if you want them set aside.

## 11. Validation rules (consolidated)

Kept as they are: PAN, CIN, LLPIN formats (`clientIdentity.ts`); PAN-versus-constitution check, CIN only for companies, LLPIN only for LLPs, PIN format, GSTIN reconciliation on a PAN change (`saveClientMaster`); PAN-inside-GSTIN check; possible-duplicate warning; past-or-today and effective-date overlap rules.
Added: DIN 8 digits and unique in the client; one person per exact PAN, DIN or CIN in a client; shareholding within shares outstanding; calculated percentages only; primary signatory unique per purpose and date; valid-until after effective-from; statutory minimums as warnings; every section reports its errors on the navigation item and the first failing section opens.

## 12. Permission matrix

Roles in the application: admin, partner, manager, senior, staff. Client access is per client (assigned engagement or admin). PAF adds sensitive-data grants (`paf_user_grants`, proposed).

| Action | Admin | Partner | Manager | Senior | Staff |
|---|---|---|---|---|---|
| View client master | Yes | Assigned | Assigned | Assigned | Assigned |
| Edit client master, add client | Yes | Yes | Yes | No | No |
| View registers (non-sensitive) | Yes | Assigned | Assigned | Assigned | Assigned |
| View sensitive person data (PAN, DIN, contact) | Yes | Grant | Grant | No | No |
| Add or edit a register record | Yes | Yes | Yes | Draft only (D10) | No |
| End or correct a record (reason required) | Yes | Yes | Yes | No | No |
| Approve a register change (maker-checker) | Optional (D11) | Optional | No | No | No |
| Lock or unlock a period | Yes | Yes | Role check (A2) | No | No |
| Change the client auditor | Yes | Yes | No | No | No |

Maker-checker is **not required by the approved PAF policy** (independent review only where professional rules or firm policy require it), so it is off unless you want it (D11).

## 13. Scope conflicts with the approved PAF scope

| Your request | Approved PAF scope | Effect |
|---|---|---|
| Beneficial ownership details on shareholders | "Beneficial ownership register" is excluded; the kind `beneficial_owner` is preserved | A free-text note is possible; a register is not, without a scope change |
| Trustees, society and cooperative governing bodies | "Committee register" excluded; the kind `committee` preserved | Trustees are an extension; society and cooperative bodies need a decision |
| Signatory selection in engagement letters, management representation letters, statutory documents | "Letters" and "new cross-module integration suite" excluded | Limit to the Financial Statements and report screens, or change scope (D9) |
| Ownership percentages | Excluded only "in group register" | Shareholder percentages are allowed |
| Maker-checker | Policy 02 (independent review only where required) | Off by default (D11) |
| Directors, shareholders, KMP, partners, signatories | Package E, in scope | Use PAF tables |

## 14. Regression and acceptance tests

1. Add Client with only name, constitution, Category and PAN saves; no ownership record is demanded.
2. A PAN that does not match the constitution is refused at the server and shown on General details.
3. Switching constitution Company to LLP swaps CIN for LLPIN and the Directors, Shareholders and KMP cards for Designated Partners and Partners; no data is lost.
4. Edits in one section survive moving through all sections; closing with edits asks for confirmation; Save is off until a change.
5. A bad PIN, email or PAN puts a count on its section and opens it.
6. GST: Not registered hides GSTIN entry; a GSTIN whose PAN differs is refused; removing the last GSTIN is allowed only when the status says so.
7. Directors: add, cease, re-appoint; overlapping dates are refused; history rows stay; As on date shows the right set.
8. A person who is a director and a KMP is one person with two roles; an exact PAN match offers reuse; a name match never links.
9. Shareholders: total above shares outstanding is refused; percentages recalculate when the denominator changes; year-end comparison matches `compareYearEnds`.
10. Signatories: two primaries for one purpose on one date are refused; Expired appears on the date; Revoked needs a reason; selecting one outside its authority on a document warns.
11. Finalise a period, then change the client name, auditor and a director: the finalised engagement is unchanged.
12. Lock and unlock need the permitted role and write an audit entry.
13. A user without client access sees nothing; a user without the sensitive grant sees masked PAN, DIN and contact.
14. Permanent File and the workspace show the same director, shareholder, KMP and signatory rows after an edit in either.
15. Edit Auditee saves Branches, Auditor and Category and the auditee follows the client.
16. Light and dark themes, tablet and mobile widths; no clipped labels.
17. The existing scripts `client-identity-ui-checks`, `test-client-fields-ui`, `test-client-tally-ui`, `test-fsg-ui`, `test:fsg` and the Permanent File tests pass or are updated.

## 15. Delta from what is already built (phase 1)

Built and uncommitted: the workspace shell, navigation, single form state, unsaved-changes guard, error counts, and sections General details, Statutory registrations, Locations & branches, Contacts, Auditor assignment, Financial periods, Tally integration, Internal notes. Changes this specification asks for: **move PAN, CIN and LLPIN into General details**; add the **Ownership & Management** section (empty cards until phase 4); keep GST, TAN, Udyam under Statutory registrations.

## 16. Phases (after approval)

1. **Shell and sections that need no storage** (largely built): move identification into General details; Locations; Contacts; Notes. No database change.
2. **Statutory registrations and General details completion** (D3), single save path (A1), historical protection (D1, A2), Tally section.
3. ~~Ownership & Management, interim~~ **Not built (decision D10).** On 3 December 2026 the owner asked to see the section, so the **Ownership & management** item now exists as a **read-only overview**: the registers that apply to the constitution, each showing the number of current Permanent File records of its kind (none for kinds that have no storage yet). On the same day the owner asked for Add to work, so each card whose kind already has storage (directors, shareholders, KMP, partners, authorised signatories) now opens a **basic register on the existing Permanent File records** (name, details, effective from; End closes a record and keeps it; no migration). The richer fields and the registers with no storage (designated partners, proprietor, Karta, coparceners, trustees) are still built on the PAF tables at step 3.3.
4. **Ownership & Management on the PAF tables** (D2, D6, D7, D10) once PAF Package E is available; extensions only after D8.
5. **Document use of signatories** (D9), only if scope is changed.
Each phase ends with a type check, FSR lint, scoped unit tests and the UI scripts for the screens it touches.

## 17. Decisions (all answered 3 December 2026)

| # | Decision | Answer |
|---|---|---|
| 1 | D1 finalised engagements keep client name, auditor and register snapshot | **Yes.** Client-name protection is built; the auditor and register snapshot come with PAF assembly |
| 2 | D2 / D4 person model | **Client-scoped persons**, no global person master |
| 3 | D5 branches | **One branch list; has-branches follows it.** Built: triggers and one-time backfill; the checkbox is removed |
| 4 | D7 Signing authorities and signatory register | **Keep both, linked by person**; merge at PAF step 3.3 |
| 5 | D8 extensions | **Confirmed:** Designated Partners, Proprietor, Karta, Coparceners, Trustees. **No register for now:** Society, Cooperative, AOP |
| 6 | D9 signatory selection in documents | **Financial statements and report screens only**; letters and statutory documents need a scope change |
| 7 | D10 sequencing | **On the PAF tables** (PAF step 3.3) |
| 8 | D11 maker-checker | **Off by default**, switchable per PAF policy 02 |
| 9 | A1 save path and roles | **One main-process save** (`clients:save`). Admin, partner and manager add and edit; senior and staff view only. Built. Note: the generic table authoriser already allowed only manager or above to write `clients`, so no role loses access |
| 10 | Migration 6 and the two Category / business-type triggers | **Keep**, commit with this work |

Built for these decisions: items 1 (name protection), 3, 9 and 10. Items 2, 4, 5, 6, 7 and 8 take effect when Ownership & Management is built (PAF step 3.3).
