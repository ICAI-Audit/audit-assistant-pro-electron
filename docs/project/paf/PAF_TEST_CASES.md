# PAF test cases

Planned; none is written or run. All use synthetic data and temporary profiles. Backend tests call the IPC handler directly; UI checks drive the built application. Format: ID — condition → expected.

## Migration and regression
- TC-MIG-01 existing database upgrades → success, integrity ok
- TC-MIG-02 IDs, numbers, references before/after → identical
- TC-MIG-03 every existing document → downloads with matching checksum
- TC-MIG-04 counts and digests of all five tables → unchanged
- TC-MIG-05 interruption after each statement group → restart completes; no partial state
- TC-MIG-06 legacy links → unresolved; none auto-linked; confirmation needs authorised user
- TC-MIG-07 rollback from backup → previous build opens, checksums match
- TC-REG-01 existing PAF tests, FSG, FSG UI, T-003, Vitest → pass (except the approved assertion change)

## Dates
- TC-DAT-01 expiry 2099-12-31 accepted · TC-DAT-02 future review or verification date refused · TC-DAT-03 2025-02-29 and 2026-04-31 refused, 2028-02-29 accepted · TC-DAT-04 non-expiring registration accepted without date · TC-DAT-05 31 March and 1 April unchanged in time zones UTC-12, IST, UTC+14; timestamp near midnight shows the right local date

## Evidence
- TC-EVD-01 link exact version · TC-EVD-02 other client's version refused at IPC and by foreign key · TC-EVD-03 new version leaves past references · TC-EVD-04 assembled file: replace, unlink, metadata change refused · TC-EVD-05 amendment keeps original, needs reason and reviewer · TC-EVD-06 altered file bytes detected

## Security
- TC-SEC-01 unassigned client refused for every action · TC-SEC-02 manipulated record, version, engagement IDs refused · TC-SEC-03 BD-01 and BD-02 scenarios refused · TC-SEC-04 path-like names and keys refused; no path in responses · TC-SEC-05 restricted item hidden from list, dashboard, recent, preview, export · TC-SEC-06 access and export recorded · TC-SEC-07 logged-out, inactive, expired session refused · TC-SEC-08 renderer-supplied user, role ignored; logs hold no sensitive value or key

## Audit
- TC-AUD-01 change records old and new · TC-AUD-02 real user on verify, review · TC-AUD-03 failed or rolled-back operation leaves no success event · TC-AUD-04 update and delete of events refused; renderer cannot insert; hash chain detects tampering

## Review
- TC-REV-01 submit → start → complete · TC-REV-02 query raise, respond, resolve, reopen · TC-REV-03 completion without extent or with open query refused · TC-REV-04 reopen needs reason and capability · TC-REV-05 preparer cannot approve mandatory item; Admin without grant cannot · TC-REV-06 administrative action needs no second user and is not labelled independent · TC-REV-07 legacy verified not reviewed; unauthorised approval refused

## Retention and disposal
- TC-RET-01 deadline = report + 60; undetermined without date · TC-RET-02 report date drives seven years; group date later wins; 29 February · TC-RET-03 hold blocks · TC-RET-04 premature, undetermined, referenced, unresolved refused · TC-RET-05 approval required, not self; re-check at execute catches new hold · TC-RET-06 several engagements: latest; reduction refused

## Backup and encryption
- TC-BKP-01 contains database, files, histories · TC-BKP-02 missing or altered file reported · TC-BKP-03 restore into empty folder keeps relationships and checksums · TC-BKP-04 live profile unchanged · TC-BKP-05 recovery on a fresh profile with recovery secret
- TC-ENC-01 no plain content at rest after setup · TC-ENC-02 tampered ciphertext refused · TC-ENC-03 rotation and recovery · TC-ENC-04 interrupted encryption resumes; originals intact

## Entity, registrations, checklists
- TC-ENT-01 fields by constitution (all eleven) · TC-ENT-02 no CIN for partnership, no LLPIN for proprietorship · TC-ENT-03 valid and invalid formats, GSTIN–PAN · TC-ENT-04 format valid never "verified" · TC-ENT-05 duplicate PAN/CIN; exception needs authority; no name leak · TC-ENT-06 locations and history · TC-ENT-07 classification · TC-ENT-08 contact restriction · TC-ENT-09 name and constitution history from all three writers
- TC-CON-01 checklist by constitution with obligation types · TC-CON-02 association and amendments retained
- TC-RGN-01 twelve types · TC-RGN-02 no invented expiry · TC-RGN-03 several GSTINs · TC-RGN-04 renewal keeps previous · TC-RGN-05 expired remain visible
- TC-RPT-01 report versions keep references · TC-REL-01 six types, limitation banner · TC-APT-01 period rules, joint and overlapping audit types
- TC-PRP-01 fields and default unverified · TC-PRP-02 deed linked to version; no title claim · TC-PRP-03 lease dates · TC-PRP-04 money exact; no accounting change

## Ownership
- TC-OWN-01 holdings and evidence · TC-OWN-02 percentage on date, per class, exact · TC-OWN-03 no inferred voting · TC-OWN-04 missing or inconsistent totals warn · TC-OWN-05 cessation keeps history · TC-OWN-06 partner terms · TC-OWN-07 ratio history; 1/3×3 complete; incomplete not approvable · TC-OWN-08 KMP · TC-OWN-09 year comparison by effective, not recorded, date

## Observations
- TC-OBS-01 register · TC-OBS-02 open, awaiting, under consideration carried; resolved, closed, withdrawn, cancelled, not applicable not · TC-OBS-03 responses preserved · TC-OBS-04 repeat initialisation no duplicate · TC-OBS-05 consideration defaults to not considered

## Dashboard
- TC-DSH-01 fields · TC-DSH-02 unverified and unreviewed count; verification or review alone changes nothing · TC-DSH-03 rejected without replacement fails · TC-DSH-04 versions count once · TC-DSH-05 missing, corrupted excluded and listed · TC-DSH-06 N/A excluded with reason · TC-DSH-07 none applicable "Not assessed"; 15/18 = 83.33 · TC-DSH-08 historical validity by context · TC-DSH-09 sections drill down · TC-DSH-10 band boundaries −1, 0, 7, 8, 30, 31, 60, 61, 90, 91 · TC-DSH-11 changes from audit events · TC-DSH-12 three year views differ correctly · TC-DSH-13 recent per user; revoked disappears · TC-DSH-14 each partner sees assigned only, shared shown to both · TC-DSH-15 totals disclose nothing else · TC-DSH-16 saved or forged ID after revocation refused
