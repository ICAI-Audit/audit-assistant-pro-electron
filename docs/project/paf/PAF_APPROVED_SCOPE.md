# PAF approved scope

Source: the owner's "Master Development Instruction" and "Mandatory Policy Amendment" given in conversation on 1 December 2026. The amendment prevails where they differ. Task ID: not yet allocated.

## The 101 features (OD-01, confirmation pending)

Both documents state **101 selected features in 13 functional areas** but do not list them. The owner then supplied `PAF_TRACEABILITY.csv` (1 December 2026) with 101 unique rows in 13 areas. All 101 map to the 72 requirement rows read from the documents; see the [crosswalk](PAF_REQUIREMENT_TRACEABILITY_MATRIX.md#crosswalk-from-the-101-feature-list). The only requirement without a feature is C08, a constraint. The owner is asked to confirm this list as the approved selection. Its IDs are written `F101-…` because several letters carry different meanings from the requirement IDs.

| Package | Area | Requirement rows |
| --- | --- | --- |
| A | Core architecture | 10 |
| B | Dashboard | 9 |
| C | Entity master and KYC | 8 |
| D | Constitutional documents | 3 |
| E | Ownership and management | 8 |
| F | Registrations and licences | 5 |
| G | Historical audit reports | 2 |
| H | Group and related parties | 1 |
| I | Continuing observations | 3 |
| J | Auditor appointments | 1 |
| K | Properties and title documents | 5 |
| L | Review, approval and audit trail | 7 |
| M | Retention, confidentiality and security | 10 |
| | **Total** | **72** |

## Binding policies

| Policy | Decision | Status |
| --- | --- | --- |
| 01 | Completeness counts available documents, whatever their verification or review | Approved |
| 02 | Independent review only where professional requirements or firm policy require it | Approved; classification table proposed (OD-05) |
| 03 | Encryption required; design needs separate approval | Approved requirement; design proposed (OD-02) |
| 04 | Carry forward open and unresolved observations only | Approved |
| 05 | Partner dashboard shows assigned clients only | Approved |
| 06 | Specifications approved before any implementation | Approved |

## Excluded (must not be built)

SA 315 business questionnaire; agreements and contracts register; banking and borrowings register; loan schedules; accounting policy register; internal control questionnaires and RCM; historical financial analytics; applicability engine; litigation register; industry templates; client acceptance and independence module; continuing risk assessment; IT register; governance register; expert and service organisation register; correspondence module; annual review wizard; advanced document management; client request portal; new reporting or peer review export engine; new cross-module integration suite; AI, OCR, extraction; MCA and GST imports; custom fields and templates; upload size setting; storage optimisation; renewal reminders. Also excluded within packages: pending-review dashboard indicator, favourites, beneficial ownership register, ownership diagram, committee register, automated related-party detection, ownership percentages in group register, partner capital ledger, encumbrance, mortgage, insurance, fixed asset and CARO integration, auditor rotation, ADT-1, letters, fees.

Existing functionality in excluded areas is preserved, including the `beneficial_owner`, `committee`, `authorized_signatory` and `related_party` history kinds and all PF-01 to PF-15 documents.

## Category codes

PF-01 to PF-15 are unchanged. **No new category code is proposed**: registrations map to PF-07, audit reports to PF-10 (historical financial statements and reports) or PF-11 (tax audit reports), property documents to PF-02 or PF-05 as chosen by the user, observations to PF-15. If the owner prefers dedicated codes for audit reports, appointments and properties, PF-16 to PF-18 are reserved for decision (OD-11).
