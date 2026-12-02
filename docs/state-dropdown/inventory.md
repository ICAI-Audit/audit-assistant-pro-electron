# State field inventory (T-115)

Read from `HEAD` (727bcfd), 1 December 2026: renderer, forms, dialogs, grids, templates, import/export and schemas, searching (case-insensitive) state, stateName, state_code, stateCode, place of supply, billing/shipping/registered state, address, addr, region, "State of", GST state and jurisdiction. React/UI `state` variables and PDF Tools editor state are workflow variables and are skipped as a group.

## Stored geographic State inputs

| Screen | File:line | Label | Input before | Saved as | Decision |
| --- | --- | --- | --- | --- | --- |
| Client Master: Add / Edit (also Admin Settings > Clients) | `src/components/clients/ClientFormDialog.tsx:324` | State | select (names with GST codes) | `clients.state` | CONVERT |
| Add New Client (from Assignments / Create Engagement) | `src/components/engagements/CreateClientDialog.tsx:230` | State | select | `clients.state` | CONVERT |
| Permanent File > Entity > Client master | `src/modules/permanent-file/Entity.tsx:205` | State | text | `clients.state` | CONVERT |
| Tax Audit (Form 3CD) clause 2 | field `src/data/taxAudit3CDFieldSchemas.ts:1224`, drawn by `StructuredClauseFields.tsx` | State | text | clause `response_json.structured.state` | CONVERT |
| Tax Audit Form No. 26, Part C address | field `C.a6` `src/data/taxAuditForm26Definition.ts:708`, drawn by `Form26Field.tsx` | State | text | Form 26 answer `C.a6` | CONVERT (text box kept when Country/Region `C.a1` names another country, and when read-only) |
| Financial Statement Review > ITR details tables that carry State and Country | `src/modules/fsg/utils/itrDetailsBlocks.js:92`, drawn by `ITR/ITRDetailsTable.jsx` | State | text in table cell | ITR details row `state` | CONVERT (text kept when the row's Country names another country) |
| Excel client import | `src/utils/excelTemplates.ts:147`, `BulkClientImportDialog.tsx:67` | State column | file | `clients.state` | CONVERT (normalise; unmatched listed as a warning) |

## Skipped

| Where | File:line | Why |
| --- | --- | --- |
| Form 3CA / 3CB, Tax Audit and letter address lines | `Form3CA.tsx:83`, `Form3CB.tsx:152`, `TaxAudit.tsx:232`, `useTaxAudit.ts:228,232`, `engagementLetterEngine.ts:402`, `Entity.tsx:123` | Read the saved string into outputs; no input |
| GSTZen GSTIN card | `src/pages/GstzenIntegration.tsx:262` | Display of a value received from the service |
| CAAT Tools GST state-code map | `public/caat/caat-tools.html:660` | Reporting labels for GSTIN codes; no input |
| GSTIN validation | `src/lib/gstinValidation.ts:2` | State-code check only |
| GST state-code list | `src/data/indianStates.ts:6` | Reused for the codes shown in the list and the import template notes; not edited |
| Clause 4 "Description" placeholder "State, authority, or notes" | `taxAudit3CDFieldSchemas.ts:1285` | Free text |
| Address, Registered Address, Head office address, Firm Address, Place, Place of Signing, report city | Client forms, Tax Audit setup, Form 3CB, engagement letter, Admin Settings, Settings, Audit Report setup | Full address or city text |
| Compliance Applicability, Appointment, Eligibility Certificate, Checklist, Engagement Letter wizard, Audit Report, UDIN / signing partner, Evidence Vault, VERA Tools | - | No State input found |
| AG Grid columns and editors | `MappedTB`, `MappedTBWithRemarks`, `ModelFormat`, `ActualTBTable` and others | No column holds a State, so no grid editor or formatter was needed |
| Financial Statement Review Excel "Fill Details" workbook import and main-process copy | `fillDetailsWorkbook.js`, `electron/fsg/shared/itrDetailsBlocks.js:96` | Protected files; the imported string is stored as written and shows with the "please choose" hint if unrecognised |
| Database column | `sqlite/schema/01_core_tables.sql:91` | Unchanged |

## ASK-ME

1. The earlier list offered "Other Territory", "Central Jurisdiction" and "Outside India". The new list is the 28 States and 8 Union Territories only. Saved values are kept and shown with the hint, but cannot be chosen again for another client. Should any of them return as choices?
2. "Andhra Pradesh (Old)" / "(New)" are read as Andhra Pradesh, and "Daman & Diu" / "Dadra & Nagar Haveli" as the merged Union Territory. No GST code is shown for these two names because the existing map holds two codes for each. Which codes, if any, should show?
