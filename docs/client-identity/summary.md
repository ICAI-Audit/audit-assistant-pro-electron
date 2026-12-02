# Client identity numbers (T-116)

PAN is required for every new client; a company's CIN and an LLP's LLPIN are captured and format-checked; an existing client without a valid PAN is asked for it. Inventory: [inventory.md](inventory.md). Screenshots (1536x864 and 1280x720, invented data): [screenshots/](screenshots/) (`before-01` and `01`-`08`).

## One shared module

`src/shared/clientIdentity.ts`: formats, `validateClientIdentity`, `formatLlpin` and the LLPIN edit rules, messages and switches. Switches, all `false`: `REQUIRE_CIN_FOR_COMPANIES`, `REQUIRE_LLPIN_FOR_LLPS`, `BLOCK_UNTIL_PAN_ENTERED`.

| Format | Pattern |
| --- | --- |
| PAN | `^[A-Z]{5}[0-9]{4}[A-Z]$` |
| CIN | `^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$` |
| LLPIN | `^[A-Z]{3}-[0-9]{4}$` |

## Rules by entity type

| Constitution | PAN | CIN | LLPIN | Usual 4th PAN character (warning only) |
| --- | --- | --- | --- | --- |
| Company, Private Limited, Unlisted Public (and OPC, Section 8, public) | required | shown; checked if entered | - | C |
| LLP | required | - | shown; checked if entered | F |
| Partnership Firm | required | - | - | F |
| Proprietorship / individual | required | - | - | P |
| HUF | required | - | - | H |
| Trust | required | - | - | T |
| Society | required | - | - | A, J or T |
| Co-operative Society | required | - | - | A or J |
| AOP | required | - | - | A or B |
| Unknown or absent | required | optional; checked if entered | optional; checked if entered | none |

## Where the rules are enforced

| Place | What |
| --- | --- |
| Create forms (Admin Settings, quick add, Data Integrity) | inline messages on leaving a box and on Save; first invalid box focused; `aria-invalid`, `aria-describedby`; duplicate-PAN warning (not blocking) in the two client dialogs |
| Edit (client dialog, Permanent File) | only the numbers that were changed are checked; unchanged older values are neither rewritten nor sent |
| "Complete client details" pop-up | when the current engagement's client has no valid PAN; optional CIN or LLPIN part for a company or LLP missing it; Save or Remind me later; once per client per session; waits while the user is typing or another dialog is open |
| Excel import | rows without a valid PAN are not imported (reason per row); a doubtful CIN / LLPIN is reported and imported as written, and a doubtful LLPIN can be corrected in the preview; separate `CIN` and `LLPIN` columns are read as well as `CIN / LLPIN` |
| Database client (`src/integrations/sqlite/client.ts`) | create or upsert without a valid PAN is rejected before anything is sent; an update is checked for the numbers it carries |

## Not enforced: main process (owner decision)

The check in the database client runs in the renderer. A call made straight to `window.electronAPI.sqliteQuery` bypasses it. Main-process enforcement belongs in `electron/main.cjs` at `ipcMain.handle('sqlite-query', ...)` (line 1007 at `727bcfd`): for `table === 'clients'` and `action` `insert` or `upsert`, reject a row whose trimmed upper-case `pan` does not match the PAN pattern. That file is protected and was not touched. The same applies to a separate `llpin` column (schema file plus a start-up upgrade).

## Decisions taken here, for the owner to confirm

1. **One column.** The LLPIN is stored in `clients.cin` (labelled "CIN / LLPIN" before this task). No schema change.
2. **Pop-up trigger.** Only a missing or invalid PAN opens it. A company or LLP with a valid PAN but no CIN / LLPIN is not asked. If it should be, change `needsClientDetails` in `ClientDetailsPrompt.tsx`.
3. **"Remind me later"** keeps the pop-up away for the rest of the session; it returns at the next sign-in.
4. Imported rows have no entity type (the sheet has no Constitution column) and so take the database default, Company. An imported LLP therefore reads as a company until its Constitution is corrected. Should the import take a Constitution column?
5. The Permanent File screen now refuses an emptied PAN; its main-process save still accepts one.
6. If a client's constitution is changed, the number already stored stays until the new box is filled in.

## Checks

Run on 1 December 2026 after this workstream.

| Check | Result |
| --- | --- |
| Unit: `src/shared/clientIdentity.test.ts` (no / bad PAN, lowercase, spaces, valid and invalid CIN / LLPIN, with and without hyphen, pasted spaces, over-length, switches on and off, LLPIN edit rules), `lib/clientImport.test.ts` (mixed rows), `integrations/sqlite/client.identity.test.ts` (create without PAN rejected), `ClientDetailsPrompt.test.ts` | passed |
| `node scripts/test-client-fields-ui.cjs state identity` (real application: blocked submit, focus, LLPIN typing, caret, paste, valid submit, older client not blocked, quick add, pop-up for company / LLP / other, Remind me later, once per session, Save persists, mixed import) | 69/69 |
| `npx vitest run src` | 4,890 tests; one failure found (`aria-controls` of the closed State list) and fixed; the affected files then passed |
| `npm run test:fsg` | 438/438 |
| `npm run test:fsg-ui` | 222/222 |
| `node scripts/test-tax-audit-ui.cjs --short` (extra) | 26/26 |
| Type check | 0 errors |
