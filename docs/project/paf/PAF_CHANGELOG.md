# PAF changelog

## 1 December 2026 — specification package, draft 1

- Added 20 PAF specification documents and the [approval report](PAF_APPROVAL_REPORT.md).
- Recorded 16 baseline findings (BD-01 to BD-16) and 22 open decisions.
- Received the owner's 101-feature CSV and mapped every row to the requirements (crosswalk in the matrix).
- After the owner's instruction, BD-01 and BD-02 were fixed on a separate branch (not part of this folder).
- By the specification work, no application code, schema, database, test or Git history changed. Not approved.

## 2 December 2026 — implementation started

- Owner approved the package and implementation of steps 1.0 to 1.5 (decisions in [open decisions](PAF_OPEN_DECISIONS.md)). Progress is recorded in [current status](../CURRENT_STATUS.md) and the [handoff](../SESSION_HANDOFF.md), task T-114.
- Step 1.1: guard and grants built; the matrix rows `link` and export are only partly enforced until steps 1.5 and 2.3 (see handoff).
- Step 1.2: BD-04 not built (needs existing assertions changed; owner decision). Step 1.3: migration 001 holds ledger and grants; audit events and revisions are migration 002, evidence and legacy links 003.
- Step 1.4: migration 002 (audit events, revisions). Reason of 10 or more characters and `expectedRowVersion` stay open until the screens carry them.
- Step 1.5: migration 003 (evidence, legacy links, assembly, amendment reviews, version triggers). The assembly due date is left uncalculated until the domain reviewer confirms the period (OD-17).
