# State dropdown (T-115)

Wherever a geographic State is typed or chosen, the same searchable dropdown now appears. Field names, ids, payloads, schemas, validation, calculations, IPC and export formats are unchanged; the stored value is still a plain string. No data is rewritten.

- List and recognition: `src/shared/indiaStates.ts` (28 States, 8 Union Territories; GST codes shown only where the existing map `src/data/indianStates.ts` has exactly one).
- Control: `src/components/shared/StateSelect.tsx` (combobox: click or focus opens, typing filters, Up / Down, Home / End, Enter, Esc, clear on optional fields).
- Inventory: [inventory.md](inventory.md). Screenshots (1536x864 and 1280x720, invented data): [screenshots/](screenshots/) (`before-*` and `01`-`08`).

## Converted

| Screen | Field | File |
| --- | --- | --- |
| Client Add / Edit (also Admin Settings) | State | `ClientFormDialog.tsx` |
| Add New Client from Assignments | State | `CreateClientDialog.tsx` |
| Permanent File > Client master | State | `permanent-file/Entity.tsx` |
| Tax Audit Form 3CD clause 2 | State | `StructuredClauseFields.tsx` |
| Tax Audit Form No. 26 item 2 | State (`C.a6`), when Country/Region is empty or India | `Form26Field.tsx`, `Form26ClauseEditor.tsx` |
| FSR ITR details tables with State and Country | State, when the row's Country is empty or India | `ITRDetailsTable.jsx` |
| Excel client import | State column normalised; unmatched listed in the dialog | `excelTemplates.ts`, `BulkClientImportDialog.tsx` |

Skipped fields and reasons, and the two **ASK-ME** points, are in the [inventory](inventory.md). No AG Grid column holds a State, so no grid editor was added.

## Behaviour with saved values

- A recognised spelling (for example "Orissa") is shown as saved and marked in the list as Odisha; it changes only when the user picks.
- An unrecognised value stays selected, with "Saved value - please choose a state", and remains the first choice.
- Newly chosen values use the standard names, so "Jammu and Kashmir" and "Andaman and Nicobar Islands" are now spelled with "and" (earlier saves used "&"; both are recognised).

## Aliases

Orissa; Uttaranchal; Pondicherry; NCT of Delhi, New Delhi, Delhi NCR; Jammu & Kashmir, J&K; Andaman & Nicobar; Dadra & Nagar Haveli, Daman & Diu, Daman and Diu, Dadra and Nagar Haveli; Andhra Pradesh (Old) and (New); two-letter codes (AN AP AR AS BR CG CH CT DD DH DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL OD OR PB PY RJ SK TG TN TR TS UA UK UP WB); "&" and "and"; case and extra spaces.

Stored values that cannot be matched are not changed or listed by the application. From the earlier list they are "Other Territory", "Central Jurisdiction" and "Outside India"; the user's own database was not read.

## Checks

Run on 1 December 2026 after this workstream, before the client identity changes.

| Check | Result |
| --- | --- |
| Unit tests (`src/shared`, `components/shared`: list is 28 + 8 = 36, no duplicates, aliases, filter, markup) | passed |
| `node scripts/test-client-fields-ui.cjs state` (real application: open, filter, keyboard, mouse, wheel, clear, unknown value kept, not clipped in dialogs and tables, saves) | 29/29 |
| `npm run test:fsg` | 438/438 |
| `npm run test:fsg-ui` | 222/222 |
| `node scripts/test-tax-audit-ui.cjs --short` (extra) | 26/26 |
| Protected files | passed |
| `npm run docs:check` | passed after `docs:inventory` |
