# PAF IPC specifications

Proposed. The single channel `permanent-file:request` and its response shape `{ success: true, data } | { success: false, error }` are retained; new work adds actions. No new channel is exposed to the renderer.

## Contract applying to every action

1. **Request**: plain object `{ action, clientId?, ... }`; unknown fields, wrong types and over-long text are refused by a per-action validator.
2. **Authentication**: user from the main-process session only; account active; session not idle-expired (OD-16); sender is the application's main frame.
3. **Authorisation**: central guard `require(context, capability, clientId)`; client assignment (or Admin where stated); referenced record, version and engagement must belong to that client; restricted items need sensitive access. Refusals use one message ("Not found or not permitted") and are audited as denied.
4. **Input**: dates, identifiers and enumerations per functional specification; parameterised SQL; no path, user ID, role or timestamp accepted from the renderer.
5. **Transaction**: reads in one deferred transaction; writes in `BEGIN IMMEDIATE` with the revision and audit event; `expectedRowVersion` on updates.
6. **Audit**: as the last column; failure to write the event rolls back the change.
7. **Errors**: plain sentence; optional `code` (`DENIED`, `INVALID`, `CONFLICT`, `LOCKED`, `NOT_FOUND`, `INTEGRITY`); internal paths and SQL never returned (today raw error text is returned, `ipc.cjs:133`).
8. **Compatibility**: existing actions keep their request fields and response fields. `updateMetadata.engagementIds` is accepted only when equal to the current legacy set; changes go through `linkEvidence`, with an explanatory error. The renderer is updated in the same release.
9. **Tests**: each action has allow, deny-unassigned, deny-capability, cross-client ID, invalid input and audit tests.

## Existing actions

| Action | Request | Response | Capability | Change | Audit | Tests |
| --- | --- | --- | --- | --- | --- | --- |
| list | clientId | client, documents, categories, engagements, storageWarning | view | filter restricted; add sensitivity, states | — | TC-SEC |
| upload | clientId, documentId?, category?, name?, fileName, bytes, engagementIds | documentId, versionId, reference | upload (+ link) | type check by content; effectiveFrom, sensitivity; links create version evidence | document or version created, linked | TC-EVD, TC-SEC |
| download | clientId, versionId, purpose `preview`/`export` | fileName, bytes | preview / export | sensitivity; decrypt in memory | accessed / exported | TC-SEC |
| updateMetadata | as today + reason | updated | edit; verify for status | actor, locks, date rules | amended, verified, rejected | TC-DAT, TC-AUD |
| history, entity, compareHistory | as today | as today (+ new fields) | view | restricted filtering | — | TC-OWN |
| saveClientMaster | master + reason, effectiveDate | updated | edit (Manager+) | eleven constitutions; entity changes | amended | TC-ENT |
| saveEntity | details + reason | updated | edit | revision | amended | TC-ENT |
| addHistory, endHistory | as today + reason, detail | historyId / ended | create / edit | detail tables, actor, future dates | created / amended | TC-OWN |

## New actions

| Action | Main request fields | Response | Capability | Transaction and validation notes | Audit | Tests |
| --- | --- | --- | --- | --- | --- | --- |
| dashboard.client | clientId, financialYear, view | completeness, sections, missing, expiries, changes, recent | view | read only | — | TC-DSH |
| dashboard.portfolio | financialYear | assigned clients rows | view (partner) | SQL restricted to assignments; no clientId input | — | TC-DSH-14..16 |
| recent.list | clientId? | items | view | re-authorised | — | TC-DSH-13 |
| requirement.list / setApplicability / linkDocument | code, year, applicability, reason, documentId | rows | view / edit | N/A needs reason | amended | TC-CON |
| record.list / get / save / setStatus | recordType, id?, data, reason, expectedRowVersion | row(s), revisionNo | view / create / edit | one validator per type: location, contact, shareClass, shareCapital, ratioSet, registration, auditReport, relationship, appointment, property, propertyDocument, lease, valuation | created / amended | per register |
| registration.renew | registrationId, validFrom, validUntil, renewedOn, versionId | periodId | edit | appends only | renewed | TC-RGN-04 |
| ownership.asOf / compareYears | date(s) | class-wise result with warnings | view + sensitive | integer arithmetic | — | TC-OWN |
| identifier.requestException / approve | value, reason | id | create / approve | requester differs from approver where an eligible other exists | exception | TC-ENT-05 |
| observation.save / respond / setStatus / considerForEngagement | ids, text, status, reason | row | create / edit | responses append-only | amended | TC-OBS |
| evidence.link / unlink / amend / list | engagementId, versionId or revisionId, reason | evidence rows | link | refused after assembly except amend (reason, adds row) | linked, unlinked, amended | TC-EVD |
| evidence.legacy.list / resolve | engagementId, documentId, versionId?, outcome, reason | rows | link (Manager+) | never automatic | reconciled | TC-MIG-06 |
| assembly.get / setReportDate / assemble / reviewAmendment | engagementId, dates | record, deadline | approve (Partner) | deadline undetermined without report date | recorded, assembled | TC-RET-01 |
| verification.record | versionId, outcome, verifiedOn, reason | row | verify | no future date | verified / rejected | TC-REV |
| review.submit / start / requestChanges / complete / reopen | target, extent, conclusion, comments | review | create / review / reopen | state machine; author cannot complete independent review; no open queries | each | TC-REV |
| query.raise / respond / resolve / reopen | reviewId, body | query | review / edit | append-only messages | each | TC-REV-02 |
| retention.status | documentId | obligations, holds, eligibility | view | computed | — | TC-RET |
| retention.extend | scope, date, reason | row | approve | only later than computed | extended | TC-RET-06 |
| hold.impose / release / list | scope, reason, ref | hold | legal_hold | release needs reason | each | TC-RET-03 |
| disposal.assess / request / review / approve / reject / execute | versionIds, reason | disposal | dispose / approve | re-check inside execute | each | TC-RET-04..05 |
| audit.list | filters, page | events | audit view | sensitive events need sensitive access | — | TC-AUD-04 |
| grant.list / give / revoke | userId, capability, clientId?, basis | grants | configure | no self-grant except recorded first setup (OD-05) | granted, revoked | TC-SEC |
| config.reviewPolicy / requirementCatalogue | values, approval | rows | configure + approve | | amended | TC-CON |
| classify.document | documentId, sensitivity, reason | row | sensitive | | classified | TC-SEC-05 |
| backup.create / verify / restoreToFolder | none (folder chosen in main-process dialog) | manifest report | configure (Admin) | never writes to the live profile | backup, verified | TC-BKP |
