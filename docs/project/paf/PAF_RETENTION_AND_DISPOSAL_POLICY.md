# PAF retention and disposal policy

Proposed; periods need the domain reviewer's confirmation against SQC 1, SA 230 and the NFRA circular (OD-17).

## Assembly (M01)

- Due date = auditor's report date + 60 calendar days. No report date: "Undetermined". The date is entered by a user (a value from the Audit Report module may be offered, never applied silently).
- Status: undetermined, open, due soon (≤14 days), overdue, assembled, assembled late.
- Assembly records the actual date and user. It is administrative and states that no new audit procedure is implied.
- A wrong report date after assembly is corrected only by a recorded amendment that can lengthen, never shorten, retention.

## Retention (M02)

- Base date per engagement = the later of report date and group auditor's report date.
- Retain until = base date + 7 years; 29 February maps to 1 March (the later date, OD-14).
- A version's obligation = the latest over all engagements that rely on it (any status, including superseded references), over approved extensions on the version, document, engagement or client, and over any longer period recorded with its legal basis.
- Any linked engagement without a report date: "Undetermined" — not disposable.
- Unresolved legacy link: counts as a possible reliance — not disposable.
- Never computed from upload, expiry, year end or client creation. The minimum cannot be reduced by any role.
- Documents never relied upon have no SA 230 obligation; they still need approval to dispose, and a firm may record a minimum period.

## Legal hold (M03)

Scope: client, engagement or listed documents; reason, date, authoriser, reference. Active until released by an authorised user with reason. Overrides everything.

## Disposal (M04, A10)

assess → request → review → approve → execute → event.

Blockers, checked at request, approval and again inside execution: active or retained evidence reference; unexpired or undetermined obligation; active hold; open review or query; unresolved legacy link; property, report or register row pointing to the version (needs a recorded decision); requester equals approver; no approved eligibility.

Execution: in one controlled step mark disposal in progress, remove the content file, confirm removal, set `disposed_at`, record checksum, reference, people, dates and reason. A failure leaves state "failed" and is retried; a missing file is never reported as successful disposal without the record. File names and contents are not copied into the disposal record. Version rows remain.

Nothing is disposed automatically. Archiving is not disposal. Older backups still contain disposed content until the firm's backup rotation removes them; the screen says so. Deletion by someone with file-system access cannot be prevented, only detected.
