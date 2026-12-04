# PAF development roadmap

Proposed. Starts only after written approval. Each step is a separate reviewable change with its tests, records and handoff; a phase does not start while an earlier defect could harm evidence or data.

| Step | Content | Entry gate | Exit |
| --- | --- | --- | --- |
| 0 | Discovery and specifications | — | Approval (this package) |
| 1.0 | Settle the pending merge; create `paf/implementation` branch; source tag and database backup procedure | Approval | clean baseline, tests rerun |
| 1.1 | Access fix (BD-01, BD-02) and PAF guard, grants | OD-04 | TC-SEC |
| 1.2 | Dates and constitution fixes (BD-03, 04, 10, 11) | OD-18 | TC-DAT |
| 1.3 | Migration runner, backup manifest | OD-08 | TC-MIG, TC-BKP-01..04 |
| 1.4 | Audit events, revisions | — | TC-AUD |
| 1.5 | Version evidence, legacy reconciliation, assembly protection | OD-03, OD-07 | TC-EVD |
| 2.1 | Verification, review, queries, maker-checker | OD-05 | TC-REV |
| 2.2 | Retention, holds, disposal | OD-14, OD-17 | TC-RET |
| 2.3 | Sensitive access, session controls, secure preview and export | OD-15, OD-16 | TC-SEC |
| 2.4 | Encryption and recovery | OD-02 approval; migration separately approved | TC-ENC, TC-BKP-05 |
| 3.1–3.9 | Entity; constitutional; ownership; registrations; reports; relationships; observations (OD-06); appointments; properties | OD-09, 11–13, 19 | register tests |
| 4 | Dashboard, completeness, partner view | OD-09, OD-10 | TC-DSH |
| 5 | Regression, security, migration, restore, UI, traceability, limitations, release notes, owner UAT | all | [definition of done](PAF_DEFINITION_OF_DONE.md) |

Recommended first action regardless of the wider approval: step 1.1, because BD-01 and BD-02 exist in the current application.
