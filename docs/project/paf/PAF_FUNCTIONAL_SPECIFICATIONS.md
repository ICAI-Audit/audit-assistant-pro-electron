# PAF functional specifications

Proposed. Lifecycles are in [document lifecycle](PAF_DOCUMENT_LIFECYCLE.md); retention in [retention policy](PAF_RETENTION_AND_DISPOSAL_POLICY.md).

## 1. Dates

Business dates are `YYYY-MM-DD` text, validated as real calendar dates and compared as text; never converted through a time zone. "Today" is the computer's local date. System events are UTC ISO-8601 with `Z`.

| Field | Past | Today | Future |
| --- | --- | --- | --- |
| Review completion, verification date, document review date | Yes | Yes | No |
| Expiry, validity end, lease expiry | Yes | Yes | Yes |
| Valid from, appointment, admission, effective from | Yes | Yes | Yes (shown "Planned") |
| Cessation, retirement, effective until | Yes | Yes | Yes if scheduled; must be after start |
| Registration date, incorporation date, report date, valuation date, final assembly date, event dates | Yes | Yes | No |

Other rules: end after start; assembly date not before report date; review commencement not after completion.

## 2. Identifiers

Format only; status is "format valid", never "verified". Stored upper case, trimmed.

| Identifier | Format |
| --- | --- |
| PAN | `AAAAA9999A`; fourth letter checked against constitution only for holder types with an approved mapping (C, F, P, H, T as today; C covers both new company constitutions) |
| TAN | `AAAA99999A` |
| CIN | `[LU]99999AA9999AAA999999` |
| LLPIN | `AAA-9999` |
| LEI | 20 characters, ISO 17442 check digits (mod 97-10) |
| GSTIN | existing shared validator (PR #108); characters 3–12 equal client PAN, otherwise listed for reconciliation |
| DIN | 8 digits |
| Udyam | `UDYAM-AA-99-9999999` |

Existing values that fail validation stay as stored, are flagged, and block saving only when that field is edited. Duplicate PAN or CIN/LLPIN across clients warns in the existing client form (T-105, retained). In PAF, saving a duplicate PAN needs an exception: reason (for example proprietorship trade names), approver with the approve grant, date; duplicate CIN has no exception. Duplicate results never name a client the user cannot access.

Constitution fields: CIN for company constitutions (all three values); LLPIN for LLP; neither for others. All eleven stored constitutions are supported.

## 3. Ownership

- Share class: name, type (equity, preference, other), votes per share as a fraction or "not recorded", restrictions text, supporting version.
- Capital: issued and outstanding shares per class, effective-dated.
- Holding: holder, class, whole number of shares, from, to (exclusive), evidence.
- Percentage on date D per class = holder shares ÷ outstanding shares of that class on D × 100, computed with integer arithmetic, shown to 4 decimals, half-up; never stored as the source. No outstanding figure: "Incomplete data". Holdings above outstanding: "Inconsistent data", no percentage. No cross-class or voting aggregate.
- Voting shown only from recorded entitlement.
- Year comparison uses effective dates at the two year ends: previous, current, change in shares, change in percentage, new, ceased; per class.
- Partners: admission, retirement, agreed capital contribution (money), remuneration, interest on capital, other clauses, deed version. No closing balances.
- Ratio set: effective from, profit and loss shares as integer numerator/denominator per partner. State draft or complete. Complete requires profit shares and loss shares each to total exactly 1 over partners active on that date (minors admitted to benefits may have nil loss share). A draft is labelled "Incomplete" and cannot be approved. A new set closes the previous one; nothing is edited in place after approval.
- Legacy history rows stay visible as "details not captured"; an authorised user may add detail, which creates a revision.

## 4. Registrations

Types: GST, PAN, TAN, MCA company, LLP, Udyam, IEC, EPFO, ESIC, Factory, FSSAI, Trade licence. Status: active, applied, suspended, cancelled, surrendered, expired (derived), unknown. "Does not expire" is explicit and distinct from "expiry not recorded". Renewal appends a period; the previous one is immutable. GST rows reference `client_gstins`; no second GSTIN master.

## 5. Other registers

- Audit reports: type (statutory, tax), financial year, assessment year (tax), period, report date, auditor, engagement (optional), **exact version** (required), review state. A new report version is a new row linked to the one it replaces.
- Relationships: six approved types; name or existing client reference; identifier; description; evidence; active flag. Screen heading states it is a limited reference register, not an SA 550 assessment or a complete related-party list.
- Observations: see section 7.
- Appointments: auditor or firm, FRN, membership number, audit type, appointment date, period start and end, tenure, joint flag, remarks, document. End ≥ start. Overlap of the same auditor and audit type is refused; other overlaps allowed.
- Properties: as in K01–K05. Ownership: owned, jointly owned, leasehold, other, not yet verified (default). Area as decimal text with unit. Valuation in integer minor units with currency, labelled "Reported valuation — not the carrying amount". No wording asserts valid title.

## 6. Dashboard

**Documentation Completeness** = satisfied applicable requirements ÷ applicable requirements × 100, two decimals; none applicable → "Not assessed". Tooltip (exact text): "Calculated based on the availability of applicable documents. This percentage does not represent verification, professional review, audit completion or compliance with Standards on Auditing."

- Applicable: mandatory, plus conditional marked applicable. Optional items are listed but excluded (OD-09). Undetermined conditional items are excluded and counted beside the figure as "applicability not determined".
- Not applicable needs a reason and user.
- A requirement is satisfied when a linked document has at least one version that is (a) effective on the context date, (b) not rejected, (c) present with matching size and SHA-256, (d) not disposed, and (e) for "current validity" requirements, not expired on the context date. If the newest effective version is rejected, an older one counts only if it is itself effective and not superseded by an accepted replacement rule: it counts if its effective period still covers the date.
- Context date: financial year end for past years; today for the current year. Effectiveness uses the version's effective date; when unknown (all legacy rows) the upload date is used only for the current year and the item is marked "date unknown" for past years and not counted (OD-19).
- Independent indicators per item: availability, verification, review, validity, engagement acceptance.
- Policy example: 20 items, 2 not applicable, 15 available, 2 missing, 1 rejected → 83.33%.
- Expiry bands, exclusive: expired (before today); 0–7; 8–30; 31–60; 61–90 days. The expiry date itself is still valid. Superseded versions are ignored.
- Significant changes: audit events for the nine listed subjects, latest first, filtered by permission.
- Year view tabs: effective at year end; relied upon by the engagement; latest.
- Recent documents: per user, last 20, re-authorised at read time.
- Partner dashboard: assigned clients only, filtered in SQL; the seven allowed columns; no pending-review indicator. Restricted documents contribute to a client's counts only for users who may know they exist (OD-15).

## 7. Observations and carry-forward

Statuses: open (includes "unresolved"), awaiting management response, under consideration, resolved, closed, withdrawn, cancelled, not applicable. First three are eligible. Closing statuses need reason and user. On creation of an engagement, every eligible observation of that client whose origin year is not later than the new engagement's year gets one association (unique on observation and engagement), marked carried forward, with current consideration "not yet considered". The observation keeps its identity and history. Nothing copies a conclusion. A missed hook is repaired by the same idempotent routine when the engagement's list is opened.

## 8. Audit, permissions, errors

Every change and the events listed in L06 write one audit event in the same transaction; failures write nothing as success (security denials are logged separately with result "denied"). Material changes require a reason of at least 10 characters. Concurrent edits are refused using a revision number ("Changed by another user; reload"). Errors are plain sentences without paths or SQL.
