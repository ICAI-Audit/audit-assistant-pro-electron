# PAF requirement traceability matrix

Classification (planned): **Retain**, **Correct**, **Enhance**, **New**, **Blocked**, **Approval** (needs a user decision first). Implementation and verification status for every row at 1 December 2026: **not started / not verified**. Decisions are in [open decisions](PAF_OPEN_DECISIONS.md); tests in [test cases](PAF_TEST_CASES.md); tables in [database design](PAF_DATABASE_DESIGN.md). The 101-feature count is unreconciled (OD-01).

File keys: `ipc`, `doc`, `rec`, `ent`, `auth`, `mig`, `dom` = `electron/permanent-file/{ipc,documents,records,entities,authorization,migration,domain}.cjs`; `ui` = `src/pages/PermanentFile.tsx` and `src/modules/permanent-file`; `main` = `electron/main.cjs`; `sqa` = `electron/sqlite-authorization.cjs`.

| ID | Feature | Existing | Class | Source | Change and database | Dependency | Standard | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A01 | Keep PF-01–15, IDs, references, paths | Present | Retain | dom, mig | Additive migration only | — | SA 230 | TC-MIG-02..04 |
| A02 | Date validation | Defective | Correct | ipc, rec, ent, ui | Per-field rules | BD-03/04; existing test change | SA 230 | TC-DAT-01..05 |
| A03 | Version-specific evidence | Document level only | New | ipc, doc | `paf_engagement_evidence`, `paf_legacy_links` | OD-07 | SA 230, SA 500 | TC-EVD-01..04 |
| A04 | Finalised protection | No mechanism | Approval | new | `paf_engagement_assembly`, triggers | **OD-03** | SA 230, SQC 1 | TC-EVD-04..05 |
| A05 | Action permissions | Client access only | Enhance | auth, ipc | `paf_user_grants` | **OD-04** (BD-01/02) | SQC 1, Code of Ethics | TC-SEC-01..08 |
| A06 | Accountability | Partial | Enhance | all backend | actor columns | A07 | SA 230, SA 220 | TC-AUD-02 |
| A07 | Append-only audit trail | None for PF | New | new | `paf_audit_events` | BD-09 | SA 230 | TC-AUD-01..04 |
| A08 | Safe migration | One-off upgrade | Enhance | mig, main | `paf_schema_migrations` | No existing framework | — | TC-MIG-01..07 |
| A09 | Backup and restore | DB-only pre-upgrade | New | main, new | backup service, manifest | **OD-08** whole-database scope | SA 230 (retention) | TC-BKP-01..05 |
| A10 | Deletion protection | FK RESTRICT; no delete action | Enhance | mig | triggers, guards | A03, M02–M04 | SA 230 | TC-RET-03..05 |
| B01 | Client dashboard | None | New | ui, ipc | queries | B02 | — | TC-DSH-01 |
| B02 | Completeness | None | New | new | requirement tables | Policy 01; OD-09 | — | TC-DSH-02..08 |
| B03 | Section completion | None | New | ui | queries | B02 | — | TC-DSH-09 |
| B04 | Missing documents | None | New | ui | queries | D01 | — | TC-DSH-05 |
| B05 | Expiry alerts | Date stored | New | ipc, ui | queries | A02 | — | TC-DSH-10 |
| B06 | Significant changes | None | New | ipc | reads audit events | A07, C07 | SA 315 context | TC-DSH-11 |
| B07 | Financial year view | Year-end compare only | New | ipc, ui | effective-date queries | revisions | SA 230, SA 510 | TC-DSH-12 |
| B08 | Recent documents | None | New | ipc | `paf_recent_access` | M05 | — | TC-DSH-13 |
| B09 | Partner dashboard | None | New | ipc, ui | assigned-client query | Policy 05; OD-10 | SA 220 | TC-DSH-14..16 |
| C01 | Entity identity | Partial | Enhance | ent | `paf_entity_profile`; reuse `clients` | C07 | SA 210 | TC-ENT-01 |
| C02 | Constitution fields | Partial, defective | Correct | ent, ui | rules table in code | BD-10 | Companies Act, LLP Act | TC-ENT-01..02 |
| C03 | Identifier validation | PAN, CIN, LLPIN partial | Enhance | ent | `paf_identifier_exceptions` | OD-12 | — | TC-ENT-03..05 |
| C04 | Locations | Branch strings | Enhance | ent | `paf_locations` | legacy rows unparsed | SA 315 context | TC-ENT-06 |
| C05 | Classification | Client category | Enhance | ent | profile columns | reuse `clients.industry` | SA 250 | TC-ENT-07 |
| C06 | Contacts | Single client contact | New | ent | `paf_contacts` | M06 | DPDP | TC-ENT-08 |
| C07 | Entity history | None | New | ent, main, FSG | `paf_entity_changes` | **OD-13** (other writers) | SA 230 | TC-ENT-09 |
| C08 | Integration boundary | Uses client ID | Retain | — | none | no AS field | — | TC-REG-01 |
| D01 | Checklists | None | New | new | `paf_requirements`, client rows | **OD-09** content approval | Entity law | TC-CON-01 |
| D02 | Association | Upload and versions | Enhance | doc | `paf_requirement_documents` | B02 | SA 500 | TC-CON-02 |
| D03 | Name/constitution history | None | New | ent | `paf_entity_changes` | C07 | SA 210 | TC-ENT-09 |
| E01 | Shareholders | Generic history | Enhance | rec | `paf_shareholding_detail` | revisions | Companies Act s.88 | TC-OWN-01 |
| E02 | Ownership % | None | New | new | `paf_share_classes`, `paf_share_capital` | decimal rules | — | TC-OWN-02..04 |
| E03 | Voting rights | None | New | new | class columns | evidence link | Companies Act s.47 | TC-OWN-03 |
| E04 | Directors | Generic history | Enhance | rec | `paf_director_detail` | A02 | Companies Act s.170 | TC-OWN-05 |
| E05 | Partners | Generic history | Enhance | rec | `paf_partner_detail` | — | Partnership Act, LLP Act | TC-OWN-06 |
| E06 | Ratio history | None | New | new | `paf_ratio_sets`, `paf_ratio_lines` | exact fractions | SA 510 | TC-OWN-07 |
| E07 | KMP | Generic history | Enhance | rec | `paf_kmp_detail` | — | Companies Act s.203 | TC-OWN-08 |
| E08 | Historical views | Year-end compare | Enhance | rec, dom | queries | E02 | SA 510 | TC-OWN-09 |
| F01 | Twelve types | Documents only | New | new | `paf_registrations` | — | SA 250 | TC-RGN-01 |
| F02 | Fields | None | New | new | same | A03 | — | TC-RGN-01..02 |
| F03 | Multiple GSTINs | `client_gstins` | Enhance | ent | link to `client_gstins` | reuse master | CGST Act | TC-RGN-03 |
| F04 | Renewals | None | New | new | `paf_registration_periods` | revisions | — | TC-RGN-04 |
| F05 | Expiry display | None | New | ui | queries | B05 | — | TC-RGN-05 |
| G01 | Previous audit reports | Documents only | New | new | `paf_audit_reports` | A03 | SA 510 | TC-RPT-01 |
| G02 | Tax audit reports | Documents only | New | new | same | A03 | Income-tax law | TC-RPT-01 |
| H01 | Relationship register | Generic history | New | rec | `paf_relationships` | label as limited | SA 550 (partial) | TC-REL-01 |
| I00 | Observation register | None | New | new | `paf_observations`, responses | A07 | SA 265 context | TC-OBS-01 |
| I01 | Management response | None | New | new | append-only responses | — | SA 265 | TC-OBS-03 |
| I02 | Carry-forward | None | Approval | new, main | `paf_observation_engagements` | **OD-06** | SA 230, SA 510 | TC-OBS-02,04,05 |
| J01 | Appointment history | Appointment module separate | New | new | `paf_auditor_appointments` | no link to module | Companies Act s.139 | TC-APT-01 |
| K01 | Land and building | None | New | new | `paf_properties` | — | SA 500 | TC-PRP-01 |
| K02 | Ownership status | None | New | new | enum | no title conclusion | SA 500 | TC-PRP-01 |
| K03 | Title deeds | None | New | new | `paf_property_documents` | A03 | SA 500 | TC-PRP-02 |
| K04 | Leasehold | None | New | new | `paf_property_leases` | — | — | TC-PRP-03 |
| K05 | Valuations | None | New | new | `paf_property_valuations` | integer money | SA 500 | TC-PRP-04 |
| L01 | Two state models | Verification only | Enhance | ipc | `paf_verifications`, `paf_reviews` | legacy kept | SA 230 | TC-REV-07 |
| L02 | Workflow | None | New | new | state machine | OD-05 | SA 220 | TC-REV-01..04 |
| L03 | Review details | Date only | New | new | review columns | A06 | SA 220, SA 230 para 9 | TC-REV-03 |
| L04 | Maker-checker | None | New | new | author set check | **OD-05**, Policy 02 | SA 220, SQC 1 | TC-REV-05..06 |
| L05 | Queries | None | New | new | `paf_review_queries`, messages | — | SA 220 | TC-REV-02 |
| L06 | Event coverage | None | New | all | audit events in same transaction | A07 | SA 230 | TC-AUD-01..03 |
| L07 | Post-finalisation | None | New | new | amendment records | OD-03 | SA 230 paras 13, 16 | TC-EVD-05 |
| M01 | 60-day assembly | None | New | new | assembly record | OD-03 | SA 230, SQC 1 | TC-RET-01 |
| M02 | Retention | None | New | new | obligations | OD-14 | SQC 1 | TC-RET-02,06 |
| M03 | Legal hold | None | New | new | holds | A05 | SQC 1 | TC-RET-03 |
| M04 | Disposal | None | New | new | requests, tombstone | OD-14 | SA 230 | TC-RET-04..05 |
| M05 | Client restrictions | Partial | Correct | auth, all | central guard | **OD-04** | Code of Ethics | TC-SEC-01..04 |
| M06 | Sensitive records | None | New | new | classification, grants | OD-15 | Confidentiality; DPDP | TC-SEC-05 |
| M07 | Encryption | None | Approval | new | see design | **OD-02** | Confidentiality; DPDP | TC-ENC-01..04 |
| M08 | Secure preview/export | Partial | Enhance | doc, ipc, ui | access events | M06, M07 | — | TC-SEC-04,06 |
| M09 | Backup integrity | SHA-256 | Enhance | doc | integrity table, manifest | A09 | — | TC-BKP-02..04 |
| M10 | Session security | One session, no expiry | Enhance | main | validity check, sender check | **OD-16** | — | TC-SEC-07..08 |

Totals: 72 rows. Retain 2; Correct 3; Enhance 19; New 45; Approval 3; Blocked 0 (blocking decisions gate several rows).

## Crosswalk from the 101-feature list

Source: `PAF_TRACEABILITY.csv`, supplied by the owner on 1 December 2026 (SHA-256 `0f8aa78963105d73ae154a96d05b1f0a0243b05eb7f00e64edf9ee67b3ebe0a3`); awaiting confirmation as the approved selection (OD-01). Its IDs reuse letters with different meanings (for example its C04 is multiple GSTINs, requirement C04 is locations), so they are written here with the prefix `F101-`. Each feature inherits the class, change, dependencies and tests of the rows it maps to. Only requirement C08 (integration boundary, a constraint) has no feature.

| Feature ID | Area | Feature | Requirement rows |
| --- | --- | --- | --- |
| F101-A01 | Core architecture | Retain PF-01 to PF-15 references | A01 |
| F101-A02 | Core architecture | Correct future expiry validation | A02 |
| F101-A03 | Core architecture | Link exact document versions | A03 |
| F101-A04 | Core architecture | Protect finalised engagements | A04 |
| F101-A05 | Core architecture | Role-based permissions | A05 |
| F101-A06 | Core architecture | Preparer verifier reviewer identities | A06 |
| F101-A07 | Core architecture | Before/after audit trail | A07 |
| F101-A08 | Core architecture | Lossless migration | A08 |
| F101-A09 | Core architecture | Backup and restoration | A09 |
| F101-A10 | Core architecture | Prevent unauthorised deletion | A10 |
| F101-B01 | Dashboard | Client dashboard | B01 |
| F101-B02 | Dashboard | Overall completeness | B02 |
| F101-B03 | Dashboard | Section completeness | B03 |
| F101-B04 | Dashboard | Missing documents | B04 |
| F101-B05 | Dashboard | Upcoming expiry alerts | B05 |
| F101-B06 | Dashboard | Recent significant changes | B06 |
| F101-B07 | Dashboard | Financial year selector | B07 |
| F101-B08 | Dashboard | Recently opened documents | B08 |
| F101-B09 | Dashboard | Partner consolidated assigned-client dashboard | B09 |
| F101-C01 | Entity and KYC | Legal trade former names | C01, C07, D03 |
| F101-C02 | Entity and KYC | Constitution-specific profile | C02 |
| F101-C03 | Entity and KYC | PAN TAN CIN LLPIN LEI | C01, C03 |
| F101-C04 | Entity and KYC | Multiple GSTINs | F03 |
| F101-C05 | Entity and KYC | Offices branches factories warehouses | C04 |
| F101-C06 | Entity and KYC | Industry and business nature | C05 |
| F101-C07 | Entity and KYC | MSME Udyam | C05, F01 |
| F101-C08 | Entity and KYC | Contacts and authorised representatives | C06 |
| F101-C09 | Entity and KYC | Listed unlisted regulated status | C05 |
| F101-C10 | Entity and KYC | Historical entity changes | C07 |
| F101-C11 | Entity and KYC | Duplicate PAN CIN detection | C03 |
| F101-D01 | Constitutional documents | Constitution checklist | D01 |
| F101-D02 | Constitutional documents | Incorporation certificate | D01, D02 |
| F101-D03 | Constitutional documents | MOA AOA amendments | D01, D02 |
| F101-D04 | Constitutional documents | Partnership deeds | D01, D02 |
| F101-D05 | Constitutional documents | LLP agreements | D01, D02 |
| F101-D06 | Constitutional documents | Trust deeds society registration | D01, D02 |
| F101-D07 | Constitutional documents | HUF proprietorship evidence | D01, D02 |
| F101-D08 | Constitutional documents | Name constitution history | D03 |
| F101-E01 | Ownership | Shareholder register | E01 |
| F101-E02 | Ownership | Shareholding percentage | E02 |
| F101-E03 | Ownership | Share class voting rights | E03 |
| F101-E04 | Ownership | Director DIN register | E04 |
| F101-E05 | Ownership | Director appointment cessation history | E04 |
| F101-E06 | Ownership | Partner capital contribution | E05 |
| F101-E07 | Ownership | Profit loss ratio history | E06 |
| F101-E08 | Ownership | Partner remuneration interest clauses | E05 |
| F101-E09 | Ownership | KMP register | E07 |
| F101-E10 | Ownership | Shareholding as of date | E08 |
| F101-E11 | Ownership | Financial year ownership comparison | E08 |
| F101-F01 | Registrations | GST | F01, F02, F03 |
| F101-F02 | Registrations | PAN TAN | F01, F02 |
| F101-F03 | Registrations | MCA LLP | F01, F02 |
| F101-F04 | Registrations | MSME Udyam | F01, F02 |
| F101-F05 | Registrations | IEC | F01, F02 |
| F101-F06 | Registrations | EPFO ESIC | F01, F02 |
| F101-F07 | Registrations | Factory licence | F01, F02 |
| F101-F08 | Registrations | FSSAI | F01, F02 |
| F101-F09 | Registrations | Trade licence | F01, F02 |
| F101-F10 | Registrations | Validity renewal history | F02, F04, F05 |
| F101-G01 | Historical reports | Previous audit reports | G01 |
| F101-G02 | Historical reports | Historical tax audit reports | G02 |
| F101-H01 | Relationships | Holding subsidiary | H01 |
| F101-H02 | Relationships | Associate joint venture | H01 |
| F101-H03 | Relationships | Common control | H01 |
| F101-H04 | Relationships | KMP relationships | H01 |
| F101-I01 | Observations | Permanent observations | I00 |
| F101-I02 | Observations | Management response | I01 |
| F101-I03 | Observations | Automatic open unresolved carry-forward | I02 |
| F101-J01 | Appointments | Auditor appointment history | J01 |
| F101-J02 | Appointments | Appointment period tenure | J01 |
| F101-K01 | Property | Land building register | K01 |
| F101-K02 | Property | Property ownership | K02 |
| F101-K03 | Property | Registered title deeds | K03 |
| F101-K04 | Property | Leasehold properties | K04 |
| F101-K05 | Property | Valuation reports | K05 |
| F101-L01 | Review | Formal review workflow | L02 |
| F101-L02 | Review | Separate verification review status | L01 |
| F101-L03 | Review | Reviewer identity date extent | L03, A06 |
| F101-L04 | Review | Review queries resolution | L05 |
| F101-L05 | Review | Maker checker where required | L04 |
| F101-L06 | Review | Material amendment reason | A07 |
| F101-L07 | Review | Append-only audit events | A07 |
| F101-L08 | Review | Version creation replacement events | L06 |
| F101-L09 | Review | Link change events | L06 |
| F101-L10 | Review | Review reversal reopening events | L06 |
| F101-L11 | Review | Access export events | L06, M08 |
| F101-L12 | Review | Post-finalisation amendments | L07 |
| F101-L13 | Review | Review approval permissions | A05 |
| F101-M01 | Security | 60-day assembly tracking | M01 |
| F101-M02 | Security | Seven-year retention | M02 |
| F101-M03 | Security | Longer retention | M02 |
| F101-M04 | Security | Legal hold | M03 |
| F101-M05 | Security | Prevent premature deletion | A10 |
| F101-M06 | Security | Approved disposal | M04 |
| F101-M07 | Security | Client restrictions | M05 |
| F101-M08 | Security | Sensitive document restrictions | M06 |
| F101-M09 | Security | Encryption | M07 |
| F101-M10 | Security | Secure preview export | M08 |
| F101-M11 | Security | Backup integrity | M09, A09 |
| F101-M12 | Security | Recovery testing | A09, M09 |
| F101-M13 | Security | Session security | M10 |
