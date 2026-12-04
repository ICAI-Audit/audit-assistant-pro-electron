# PAF business requirements

## Purpose

Keep one controlled standing file per client, usable across engagements, in which it is always possible to answer: what do we hold, is it current, who checked it, what did a given year's audit rely on, and may it be destroyed.

## Users

| User | Needs |
| --- | --- |
| Staff, Senior | Capture records, upload documents, answer queries |
| Manager | Verify, review where granted, monitor missing and expiring items |
| Partner | Assigned-client overview, review, approval, finalisation, holds, disposal |
| Admin | Accounts, grants, configuration, backup and restore; no professional approval without a grant |

## Requirements

| ID | Business requirement | Packages | Success measure |
| --- | --- | --- | --- |
| BR-01 | Nothing already recorded is lost, renumbered or silently reinterpreted | A | Counts, IDs and file checksums equal before and after upgrade |
| BR-02 | Evidence relied on by a year's audit is fixed to an exact version | A, L | A later upload changes no past reference |
| BR-03 | Only authorised people see or change a client's file | A, M | Negative tests pass at the IPC boundary |
| BR-04 | Every material act names the real user, time and reason | A, L | Complete audit events; none for failed operations |
| BR-05 | Review is distinguishable from verification and data entry | L | No legacy "verified" shown as reviewed |
| BR-06 | Standing facts are historical, not overwritten | C, E, F, J, K | Any past date can be viewed |
| BR-07 | The firm sees gaps and expiries at a glance, without implying compliance | B | Indicators follow Policy 01 and carry its tooltip |
| BR-08 | Open observations reach the next engagement once | I | No duplicate; no automatic conclusion |
| BR-09 | The file is retained, held and disposed of under control | M | Premature or held disposal impossible through the application |
| BR-10 | The file survives loss of the computer | A, M | Restore into an isolated location verified, including keys |

## Constraints

Offline single-computer application; existing design system, accounts and clients; no external verification of identifiers; no excluded module; synthetic test data only; no claim of certification, portal acceptance or legal title.
