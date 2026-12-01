# Client identity numbers: inventory (T-116)

Read from `HEAD` (727bcfd), 1 December 2026.

## Stored fields

`clients.pan` and `clients.cin` exist (`sqlite/schema/01_core_tables.sql:88-89`). There is **no `llpin` column**. Since before this task the `cin` column has been labelled "CIN / LLPIN" on every screen and import template, so a company's CIN and an LLP's LLPIN are both kept there and the constitution says which it is. No column was added: the repository's upgrade convention is start-up code in `electron/main.cjs` plus the schema files, both protected. `financial` module `entities.cin` (`10_fsg_tables.sql:45`) is the Auditee's own record and is not part of the Client Master.

## Where a client is created, edited or imported

| Path | File | PAN check before | Now |
| --- | --- | --- | --- |
| Admin Settings > Add / Edit Client | `components/clients/ClientFormDialog.tsx` | optional, format | required on create; changed numbers checked on edit |
| Add New Client from Assignments (Create Engagement) | `components/engagements/CreateClientDialog.tsx` | none | required |
| Admin Settings > Data Integrity > Create Client & Link | `components/admin/DataIntegrityPanel.tsx` | no PAN field | PAN field added, required |
| Excel bulk import | `utils/excelTemplates.ts`, `components/admin/BulkClientImportDialog.tsx`, `lib/clientImport.ts` | none | rows without a valid PAN rejected with the reason |
| Permanent File > Client master (edit) | `modules/permanent-file/Entity.tsx` -> `permanent-file:*` IPC (`electron/permanent-file/entities.cjs:36-77`) | main process checks PAN format and holder type | changed numbers also checked on screen; main process unchanged |
| Renderer database client | `integrations/sqlite/client.ts` | none | create without a valid PAN rejected; updates checked for the numbers sent |
| Preload bridge | `electron/preload.cjs` (`sqliteQuery`) | none | unchanged (protected) |
| Main process | `electron/main.cjs:1007` `ipcMain.handle('sqlite-query', ...)` | role and table checks only | **unchanged (protected): see the summary** |
| Activate / deactivate, rename sync | `pages/AdminSettings.tsx:387`, `ClientFormDialog.tsx` | not identity | unchanged |
| Opening a client | engagement selector, top-bar switcher, opening an engagement (all set the current engagement) | - | "Complete client details" pop-up |
| Appointment / Engagement letter flows | `Form3CA.tsx`, `Letters.tsx`, `engagementLetterEngine.ts` and others | read PAN / CIN | unchanged |
| Seed and test data | `scripts/test-*.{cjs,mjs}` insert directly into the database | - | unchanged |
| Demo data | `data/sampleData.ts` | not written to the database | unchanged |
| Duplicate warning | `lib/clientDuplicates.ts` | same name, PAN, CIN | unchanged; an inline PAN line added |
