# PAF document and record lifecycle

Proposed. Six independent facts are held for a document version; none implies another.

| Fact | Values |
| --- | --- |
| Availability | available, missing, corrupted, unreadable, disposed |
| Verification | unverified, verified, rejected |
| Professional review | draft, submitted, in progress, changes requested, reviewed, reopened (none = never submitted) |
| Validity | valid, expiring, expired, non-expiring, not recorded |
| Engagement acceptance | not linked, relied upon, superseded by amendment, unlinked before assembly |
| Retention | undetermined, retained until date, held, eligible for assessment |

## Verification

unverified → verified or rejected; a change of outcome needs a reason and writes a new verification row. Legacy values are kept; legacy "verified" shows "verifier not recorded" and is never a review.

## Review

```text
draft -> submitted -> in_progress -> reviewed -> reopened -> submitted
                          |-> changes_requested -> submitted (resubmitted)
```

- Submit: preparer or editor. Start, request changes, complete: holder of review capability. Reopen: capability and reason.
- Completion needs date (not future), extent, conclusion, approval status, no unresolved query.
- A review is of one version or one revision. A later change creates a new revision in draft; the earlier review stays attached to the earlier revision.
- Queries: open → answered → resolved; resolved → reopened. Messages are never edited.

## Policy classes (Policy 02)

| Record | Proposed class (OD-05) |
| --- | --- |
| Disposal approval, legal hold release, amendment after assembly, duplicate PAN exception | Independent review mandatory |
| Constitutional documents, ownership, ratio sets, audit reports, observations | Review under firm policy (independent by default) |
| Registrations, appointments, properties, relationships, entity identity | Administrative verification only |
| Contacts, locations, classification | No separate review |

These are firm-policy proposals; none is claimed as a requirement of a Standard until the domain reviewer confirms. "Preparer" means every user who created or edited the revision, or uploaded the version. Administrators gain nothing by role. Where no eligible reviewer exists the item stays "awaiting independent reviewer"; nothing is auto-approved. A sole practitioner may complete administrative verification, shown as "Self-completed — not independent review". Any self-review alternative for mandatory classes needs documented professional approval before it is built (OD-05).

## Evidence and assembly

Link (exact version or revision) → changeable with reason while unassembled → assembly: frozen → amendments only: new row with reason, previous reference, new reference, person, date, reviewer and review date; the original stays active or is marked superseded by the amendment record, never edited (the amendment holds `supersedes_id`; the original row is not updated).

## Version

created → current → superseded (a newer version exists) → possibly disposed (content removed, record and checksum retained).
