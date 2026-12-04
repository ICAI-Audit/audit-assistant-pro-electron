# PAF open decisions

Status at 2 December 2026: owner decisions recorded below; see "Owner decisions of 2 December 2026". Before that all were open. **B** = blocking (named work cannot start), **N** = non-blocking (the recommendation applies unless changed at approval), **F** = optional future.

| ID | Class | Decision | Recommendation | Blocks |
| --- | --- | --- | --- | --- |
| OD-01 | B | Confirm the supplied 101-feature CSV as the approved selection (all rows map to the requirements) | Confirm; use `F101-` IDs | Scope sign-off |
| OD-02 | B | Encryption option and recovery design | Option B with recovery key; BitLocker advised | Step 2.4, release |
| OD-03 | B | No engagement finalisation exists | PAF assembly record, Partner action, protects PAF evidence only | A04, L07, M01, M02 |
| OD-04 | B | Application-wide change to stop self-granted client access (C-01), and Partner engagement rule | All three measures of C-01 | A05, M05, B09 |
| OD-05 | B | Review policy classes, grants, first grant for a sole practitioner, independence rules | Table in lifecycle document; Admin's first grant recorded with membership number; no self-review alternative for mandatory classes | L02–L04 |
| OD-06 | B | Carry-forward hook in engagement creation; which engagements are "new eligible" | One main-process call; all types; origin year not later than engagement year | I02 |
| OD-07 | N | Legacy links | All unresolved; single-version ones suggested for bulk confirmation | A03 |
| OD-08 | B | Backup covers the whole database and all files | Yes; Admin button; no scheduling | A09 |
| OD-09 | B | Requirement catalogue content per constitution, optional items in denominator, undetermined conditionals | Domain reviewer approves catalogue; exclude optional; show undetermined count | B02–B04, D01 |
| OD-10 | N | Partner dashboard for Admin | Assigned only for everyone | B09 |
| OD-11 | N | New category codes | None | — |
| OD-12 | N | PAN holder types beyond C, F, P, H, T; duplicate PAN exception approver | Warn only for others; approve-grant holder | C03 |
| OD-13 | N | Recording client changes made in Clients and Financial Statement Review screens | One recorder plus trigger fallback | C07 |
| OD-14 | N | 29 February rule; retention of never-relied documents | 1 March; approval needed, no minimum | M02, M04 |
| OD-15 | N | Legacy sensitivity and whether restricted items count in percentages | Unclassified behaves as today; count without detail | M06 |
| OD-16 | N | Idle timeout, sender check, sandbox, navigation block, CSP (application-wide) | 30 minutes for PAF sensitive actions; CSP after test | M10 |
| OD-17 | B | Domain confirmation of SA 230, SQC 1, NFRA circular periods and wording | Named reviewer | M01, M02 release |
| OD-18 | N | Change the existing test that requires future expiry rejection | Change only that assertion | A02 |
| OD-19 | N | Effective date of legacy versions in past-year views | Mark unknown, do not count | B02, B07 |
| OD-20 | Decided | Owner: "Yes, fix them" (1 December 2026). Fixed on `fix/engagement-client-access`, uncommitted | Self-registration role grant also closed on the owner's "Yes, close it" | — |
| OD-21 | N | State of the uncommitted merge on `ui-redesign` and branch base for implementation | Owner commits the merge; branch from the agreed `main` | Step 1.0 |
| OD-22 | N | Archive contains `.env` and a database file | Check contents; remove from future archives | — |

Future (not authorised): engagement-wide locking across modules; whole-database encryption if option B is chosen; external audit log; scheduled backups and reminders; LAN multi-computer use.

## Owner decisions of 2 December 2026

- **Approved as recommended:** the 101-feature scope (OD-01) and the recommendations for OD-03, 04, 06, 07, 08, 10, 11, 12, 13, 14, 15, 16, 18, 19 and 21.
- **OD-02 encryption and recovery: deferred.** Step 2.4 (encryption and recovery) does not start. No encryption migration, no key handling and no removal of plain originals. Policy 03 is unchanged.
- **OD-09 and OD-17 (domain reviewer): named reviewer not yet given.** The owner said someone else will review but did not name them. Retention (step 2.2), the requirement catalogue content and the M01/M02 release wording stay blocked until a name is recorded.
- **OD-05 (review policy classes and grants): not answered.** Step 2.1 stays blocked.
- **Implementation:** the owner answered "Yes, after approval" to starting implementation. This is the explicit approval Policy 06 requires, limited to the approved scope and to steps that are not blocked above. Encryption migration, removal of plain originals and any disposal each still need their own approval.
