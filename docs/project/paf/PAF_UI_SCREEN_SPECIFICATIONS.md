# PAF screen specifications

Proposed. One route (`/permanent-file`, existing guard) with a section list inside the page; existing components (`SectionCard`, `DataTable`, `Modal`, `Field`, `Badge`, `EmptyState`, `Skeleton`). A new portfolio view is a first-page toggle, not a new workspace. No page-level global search.

## Layout

```text
Breadcrumb · Permanent File · [Client | My assigned clients]   Financial year [v]
+--------------------+--------------------------------------------------+
| 1 Overview         |  Documentation Completeness 83.33% (i)  15 of 18 |
| 2 Entity and KYC   |  Missing 2 | Expired 1 | ≤7: 0 | ≤30: 2 | ...     |
| 3 Constitutional   |  Section completion (click opens section)        |
| ...                |  Recent significant changes · Recent documents   |
| 12 Review/security |                                                  |
+--------------------+--------------------------------------------------+
```

## Common behaviour

- Each list: search box, status filter, sort; rows open a detail panel with Details, Evidence, Review, History tabs.
- Create and edit in a modal; unsaved-change warning; reason field appears when a material field changes.
- Review: state badge and actions allowed to this user; verification badge separate.
- Empty state states what the register holds and offers Add if permitted. Error state shows the message and Retry. Loading uses skeletons.
- Permission: controls hidden or disabled with a stated reason; backend decides.
- History: "As at" date; planned and ended rows labelled; historical views are read-only and headed "Information effective at <date>", "Relied upon by <engagement>" or "Latest".
- Messages: "Enter <field>.", "Enter a valid date.", "<Field> cannot be in the future.", "<End> must be after <start>.", "Format of <identifier> is not valid.", "Changed by another user; reload.", "Locked: this file is assembled. Add an amendment."
- Keyboard operable, labelled fields, text with colour for status; 1280×720 without page-level horizontal scroll.

## Screens

R = required; O = optional; (c) = conditional.

| # Screen (navigation) | Purpose | Fields (R/O; defaults) | Table columns | Conditional visibility and permissions |
| --- | --- | --- | --- | --- |
| 1 Overview | Gaps, expiries, changes | year (current), view (latest) | section, satisfied/applicable, %; missing items | restricted items per permission |
| 1a My assigned clients | Partner portfolio | year | client, constitution, completeness, missing, expiring, last significant change | Partner and others with assignments; assigned only |
| 2 Entity and KYC | Identity, locations, classification, contacts, history | legal name R, constitution R, PAN O, TAN O, CIN (c), LLPIN (c), LEI O, trade name O, formation date O, reference O; location type R, address R, other parts O, country default India; industry O, nature, description, MSME, Udyam, listed, regulated (default not recorded), regulator (c); contact name R | locations; contacts; changes: field, old, new, effective, recorded, by, evidence, review | master edit Manager+; contacts need sensitive access |
| 3 Constitutional documents | Checklist | applicability (default undetermined for conditional), reason (c), document | requirement, obligation, availability, verification, review, validity | by constitution; unapproved catalogue banner |
| 4 Ownership and management | Shareholders, classes, voting, directors, partners, ratios, KMP, year comparison | holder name R, type R, class R, shares R, from R, to O; class name R, type R, votes O; director name R, DIN O, designation R, appointed R, ceased O; partner name R, admitted R, retired O, capital O, terms O; ratios as fraction or percent converted exactly | as-at holdings with % and warnings; comparison: previous, current, change, change %, new/ceased | tabs by constitution; legacy rows labelled; sensitive |
| 5 Registrations and licences | Twelve types, GSTINs, renewals | type R, number R, name O, authority O, registered O, valid from O, non-expiring or valid until, status default unknown, document O, last verified O | type, number, state, validity, status, expiry band, review | GST: state, address, certificate; PAN mismatch warning |
| 6 Historical audit reports | Report register | type R, FY R, AY (c tax), period O, report date O, auditor O, engagement O, exact version R | type, FY, date, auditor, version, review | — |
| 7 Group and related parties | Limited reference register | name R, type R, identifier O, description O, evidence O, active default yes | name, type, identifier, status, review | permanent banner: not an SA 550 assessment or complete population |
| 8 Continuing observations | Register and carry-forward | title R, description R, status default open, response O, source engagement O, closing reason (c) | title, status, origin, carried to, current consideration, latest response | "Carried forward" badge |
| 9 Auditor appointments | History | auditor R, audit type R, appointment date O, period start O, end O, FRN, membership, tenure, joint, remarks, document | auditor, type, period, joint | — |
| 10 Properties and title | Property, deeds, lease, valuation | description R, type R, ownership default not yet verified, others O; deed fields; lessor/lessee/dates (c leasehold); valuation date, valuer, amount, currency default INR, purpose, version R | property, ownership, deed, lease expiry, latest reported valuation | caution text on title and valuation |
| 11 Existing documents | Current screen retained (upload, versions, preview, download) | as today + effective date O, sensitivity default unclassified | as today + verification, review, expiry | restricted rows per permission; links moved to Evidence tab |
| 12 Review and security | Review queue, queries, evidence reconciliation, assembly, retention, holds, disposal, audit events, grants, policy, backup | per action | per list | tab shown only with a matching capability |
