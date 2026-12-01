# PAF security and permission matrix

Proposed (OD-04, OD-05, OD-15, OD-16). Existing accounts and roles only. Current weaknesses are in [baseline review](PAF_BASELINE_REVIEW.md#7-confirmed-defects).

## Scope rule

Every role except Admin acts only on clients with at least one assignment (as today). Engagement-specific actions also need assignment to that engagement, except Partner on a client assigned to them (OD-04). Admin sees all clients for administration; Admin has no professional capability without a grant.

## Matrix

Y = by role; G = only with a recorded grant; — = never.

| # | Action | Admin | Partner | Manager | Senior | Staff |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | View client records | Y | Y | Y | Y | Y |
| 2 | Create records | Y | Y | Y | Y | Y |
| 3 | Edit draft records | Y | Y | Y | Y | Y |
| 4 | Upload documents | Y | Y | Y | Y | Y |
| 5 | Verify documents | G | Y | Y | Y | — |
| 6 | Review records | G | Y | G | — | — |
| 7 | Approve records | G | Y | G | — | — |
| 8 | Reopen records | G | Y | G | — | — |
| 9 | Link evidence to engagements | G | Y | Y | Y | — |
| 10 | Access sensitive records | G | Y | G | G | G |
| 11 | Preview documents | Y | Y | Y | Y | Y |
| 12 | Export documents | G | Y | Y | Y | G |
| 13 | Manage legal holds | G | Y | G | — | — |
| 14 | Approve disposal (never own request) | G | Y | — | — | — |
| 15 | Configure Permanent File, grants | Y | Y | — | — | — |
| 16 | View audit events (own clients) | Y | Y | Y | — | — |
| 17 | Assemble / amend assembled file | G | Y | — | — | — |
| 18 | Backup and restore-to-folder | Y | — | — | — | — |

Sensitive actions on restricted items need row 10 in addition. Existing client master rule (Manager or above) is retained.

## Enforcement

One backend guard; renderer controls are convenience only; re-checked on every request so revocation is immediate; refusals audited; dashboard counts computed from the permitted set in SQL.

## Sensitive records

Classification restricted hides name, file name, keywords, counts in drill-downs and recent lists, preview, download and export from users without access. Whether a hidden item still counts in completeness percentages: OD-15 (recommended: count it, show "restricted" without detail). Contacts and shareholder personal details are sensitive by type. Categories suggested for restricted: identity documents, personal contacts, ownership, restricted legal papers, professional correspondence. Legacy documents start unclassified and appear on a classification worklist; until classified they behave as today.

## Session and Electron

| Control | Today | Proposed |
| --- | --- | --- |
| Context isolation, no Node in renderer | On | Keep; set `sandbox: true` explicitly |
| Sender check | Sender alive | Main frame and application URL |
| Session expiry | None | Idle timeout (default 30 minutes, firm setting) for PAF writes, sensitive reads, export, holds, disposal; password re-entry for disposal approval |
| Navigation and new windows (main window) | No handler seen | Deny external navigation |
| Content Security Policy | Not found | Add after compatibility test (application-wide, OD-16) |
| Paths | UUID keys validated | Keep; no path crosses IPC |
| Temporary files | None for PAF | Keep none: preview from memory |
| Logs | Console messages | No values of identifiers, contacts, keys or file names in PAF logs |

## Threats and residual risk

| Threat | Control | Residual |
| --- | --- | --- |
| Self-granted access (BD-01, BD-02) | OD-04 | Partner or Admin can still assign anyone; audited |
| Forged identity | Session identity only | Shared or weak passwords (minimum six characters) |
| Forged audit entries | Separate table, no renderer write | Someone controlling the Windows account can alter the file; hash chain detects, does not prevent |
| Cross-client IDs | Composite keys and guard | Defects; negative tests |
| Theft of computer or backup | Encryption | See design |
| Malware in the user session | Limited | Not addressed |
