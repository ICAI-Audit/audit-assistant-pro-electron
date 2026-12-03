# Pass AJE: proposed storage change (for owner approval, nothing applied)

Status: **proposal only.** No protected file has been edited. `electron/fsg/index.js`, `electron/fsg/authorization.js` and `sqlite/schema/10_fsg_tables.sql` are unchanged; the new main-process file below is a draft kept here, not in `electron/`.
Feature: Year-End Adjustment Entries (AJE) on Mapped Trial Balance, T-088 phase 3. The screen part is built (dialog, register, tags, read-only Adjustments) and waits on this decision; see `src/modules/fsg/ajeApi.js`.

## What has to be stored

| Item | Where |
| --- | --- |
| Entry header: number, date, narration, reason, status, who passed it and when, who reversed it and when, link to the reversing / reversed entry, attachment | new table `tb_aje` |
| Entry lines: Dr / Cr, ledger, amount | new table `tb_aje_lines` |
| The effect on a ledger | the existing columns `tb_rows.adj_debit` / `adj_credit` (so `closing_balance` and every statement follow, unchanged) |
| Audit trail of each figure change | the existing table `tb_adjustment_log` (one row per ledger per posting, as today) |

## How posting reaches the Balance Sheet, P&L and Notes

Statements already read `tb_rows.closing_balance`, which the database keeps equal to `imported_closing_balance + adj_credit - adj_debit` (a CHECK constraint, see `10_fsg_tables.sql`). Posting an AJE therefore does exactly what `mappedTB:setAdjustment` does today, in one transaction, for each ledger line:

```
adj_debit  = COALESCE(adj_debit, 0)  + (sum of this entry's Dr lines on the ledger)
adj_credit = COALESCE(adj_credit, 0) + (sum of this entry's Cr lines on the ledger)
closing_balance = imported_closing_balance + adj_credit - adj_debit      -- same UPDATE as applyAdjustment
```

and writes one `tb_adjustment_log` row per ledger. Nothing in `useFinancials`, the statements, notes or annexures changes. The update is incremental, so an adjustment typed before this change stays as it is and the AJE adds to it. A reversal is a new Posted entry with the sides swapped; it adds to both columns, so the revised balance returns to what it was and both entries stay in the register. A Draft changes no figure.

## 1. New tables (`sqlite/schema/10_fsg_tables.sql`, additive, `IF NOT EXISTS`; installed databases get them at start-up)

```sql
-- T-088 phase 3: Year-End Adjustment Entries
CREATE TABLE IF NOT EXISTS tb_aje (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    tb_id            INTEGER NOT NULL REFERENCES trial_balances(id) ON DELETE CASCADE,
    seq              INTEGER NOT NULL,                       -- 1, 2, 3 ... within the Trial Balance
    aje_no           TEXT    NOT NULL,                       -- 'AJE-001'
    aje_date         TEXT,                                   -- YYYY-MM-DD, inside the year's period (required to post)
    narration        TEXT    NOT NULL DEFAULT '',
    reason           TEXT CHECK (reason IS NULL OR reason IN
                       ('Accrual','Prepayment','Provision','Depreciation','Reclass','Error correction','Reversal')),
    status           TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','reversed')),
    reverses_aje_id  INTEGER REFERENCES tb_aje(id),          -- set on the reversal entry
    reversal_aje_id  INTEGER REFERENCES tb_aje(id),          -- set on the entry that was reversed
    attachment_name  TEXT,
    attachment_path  TEXT,                                   -- a file in the engagement evidence folder, see "Attachment"
    created_by       TEXT,
    created_at       TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    passed_by        TEXT,
    passed_at        TEXT,
    reversed_by      TEXT,
    reversed_at      TEXT,
    UNIQUE (tb_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_tb_aje_tb ON tb_aje(tb_id);

CREATE TABLE IF NOT EXISTS tb_aje_lines (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    aje_id      INTEGER NOT NULL REFERENCES tb_aje(id) ON DELETE CASCADE,
    line_no     INTEGER NOT NULL,
    side        TEXT    NOT NULL CHECK (side IN ('dr','cr')),
    tb_row_id   INTEGER NOT NULL REFERENCES tb_rows(id) ON DELETE CASCADE,
    ledger_name TEXT,
    ledger_code TEXT,
    amount      NUMERIC NOT NULL CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS idx_tb_aje_lines_aje ON tb_aje_lines(aje_id);
CREATE INDEX IF NOT EXISTS idx_tb_aje_lines_row ON tb_aje_lines(tb_row_id);
```

Existing databases: the two tables are created empty, nothing existing is rewritten, no column is added, so no data migration is needed. Because the T-118 versioned-migration guard (`electron/db-migrations.cjs`) applies, this is migration 5 ("tb_aje tables"), with the backup it already takes. Rollback = the tables hold only AJE data, so dropping them returns to today's behaviour (the adjustment figures already posted stay in `tb_rows`, which is why a rollback must be preceded by "Reverse" of each posted entry or accepted as typed adjustments).

## 2. New handlers (`electron/fsg/ipc/aje.js`, new file; draft below)

Seven channels (six at first, plus `aje:carry`), all inside the existing `fsg:*` wrapper (authenticated session, trusted frame, engagement scope, locked-year refusal):

| Channel | Does |
| --- | --- |
| `aje:list(tbId)` | entries with lines, newest number last |
| `aje:saveDraft(payload)` | creates or updates a Draft; changes no figure; a posted entry is refused |
| `aje:post(payload)` | validates, numbers, posts, applies to the ledgers (one transaction) |
| `aje:reverse(id, { date })` | posts the linked reversal, marks the original `reversed` |
| `aje:delete(id)` | a Draft only |
| `aje:attachmentPath(id)` | not needed in the first step; see "Attachment" |

Rules enforced **in the main process** (the screen checks the same rules, but the screen is not the control):

* the Financial Year of the Trial Balance is not locked or final (`assertPeriodUnlockedForTB`, as `setAdjustment` does);
* date is inside the year's period; reason is one of the seven; at least one Dr and one Cr line; every amount greater than zero; **sum of Dr equals sum of Cr to the paisa** (compared as integer paise);
* every line's ledger belongs to this Trial Balance, and is not a Stock tab row or a stock ledger the Stock tab re-states (the same two refusals `setAdjustment` makes);
* a Posted entry is never updated or deleted; a reversal is a new entry; `status` can only move draft -> posted -> reversed;
* `aje_no` is assigned inside the transaction as `MAX(seq) + 1` for the Trial Balance, so two users cannot take the same number and a posted number is never reused (drafts and reversals take numbers too; only a deleted draft frees its number).

Draft of the file:

```js
// electron/fsg/ipc/aje.js  (proposal - not in the application yet)
import { ipcMain } from '../ipc-registry.js'
import { query, runInTransaction } from '../db/client.js'
import { currentUserId } from '../request-context.js'
import { assertPeriodUnlockedForTB } from '../services/period-lock.js'   // the helper mapped-tb.js already uses (name to be confirmed)
import { STOCK_TAB_NATURES, STOCK_TAB_ADJUSTED } from '../shared/stockLedgers.js'

const REASONS = ['Accrual', 'Prepayment', 'Provision', 'Depreciation', 'Reclass', 'Error correction', 'Reversal']
const paise = (n) => Math.round(Number(n) * 100)
const isoDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d))

async function entryWithLines(id) {
  const { rows: [e] } = await query(`SELECT * FROM tb_aje WHERE id = $1`, [id])
  if (!e) return null
  const { rows: lines } = await query(`SELECT side, tb_row_id, ledger_name, ledger_code, amount FROM tb_aje_lines WHERE aje_id = $1 ORDER BY line_no`, [id])
  return { ...e, lines }
}

// The same UPDATE + log row as applyAdjustment in mapped-tb.js, with the entry's amounts added to what is there.
async function applyToLedger(tbRowId, dr, cr) {
  const { rows: [r] } = await query(
    `SELECT id, tb_id, name, ledger_code, closing_balance, adj_debit, adj_credit,
            COALESCE(imported_closing_balance, closing_balance, 0) AS imp FROM tb_rows WHERE id = $1`, [tbRowId])
  const d = (Number(r.adj_debit) || 0) + dr, c = (Number(r.adj_credit) || 0) + cr
  await query(`UPDATE tb_rows SET imported_closing_balance = $2, adj_debit = $3, adj_credit = $4,
                      closing_balance = $2 + $4 - $3 WHERE id = $1`, [r.id, r.imp, d, c])
  await query(`INSERT INTO tb_adjustment_log (tb_id, tb_row_id, ledger_name, ledger_code, old_adj_debit, old_adj_credit,
                      new_adj_debit, new_adj_credit, closing_before, closing_after, changed_by)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [r.tb_id, r.id, r.name, r.ledger_code, r.adj_debit, r.adj_credit, d, c, r.closing_balance, r.imp + c - d, currentUserId()])
}

async function validateForPost(p, tb) { /* date in period, reason, Dr and Cr lines, amounts > 0, sum Dr = sum Cr in paise,
                                           lines belong to the TB, none is a Stock tab row or re-stated stock ledger */ }

export function registerAjeHandlers() {
  ipcMain.handle('aje:list', async (_, tbId) => { /* entries with lines */ })
  ipcMain.handle('aje:saveDraft', async (_, p) => { /* insert or update a draft; refuse a non-draft */ })
  ipcMain.handle('aje:post', async (_, p) => runInTransaction(async () => {
    await assertPeriodUnlockedForTB(p.tb_id)
    await validateForPost(p, /* tb */)
    // number, header and lines (a Draft being posted keeps its row and takes its number now if it has none)
    // applyToLedger() once per ledger with the sums of its Dr and Cr lines; status = 'posted', passed_by/at
    return entryWithLines(id)
  }))
  ipcMain.handle('aje:reverse', async (_, id, { date } = {}) => runInTransaction(async () => { /* new posted entry, sides swapped,
    reverses_aje_id = id; original status = 'reversed', reversal_aje_id, reversed_by/at; applyToLedger() with the swapped sums */ }))
  ipcMain.handle('aje:delete', async (_, id) => { /* a Draft only */ })
}
```

The body above is deliberately an outline: the full file is about 250 lines and is written, tested (two-user numbering, rollback on a failing line, locked year, stock rows, reversal arithmetic) only after the approach is approved.

## 3. The exact change to `electron/fsg/index.js` (2 lines)

```diff
 import { registerWorkingsHandlers } from './ipc/workings.js'
+import { registerAjeHandlers } from './ipc/aje.js'
 ...
   registerWorkingsHandlers()
+  registerAjeHandlers()
```

`initFsg` already refuses to start if a registered channel has no policy, so step 4 must go in together.

## 4. Authorization policy (`electron/fsg/authorization.js`, 5 entries)

```js
  'aje:list':      { access: 'auth', scopes: [R('tb')] },
  'aje:saveDraft': { access: 'auth', write: true, scopes: [R('tb', 0, { prop: 'tb_id' })] },
  'aje:post':      { access: 'auth', write: true, scopes: [R('tb', 0, { prop: 'tb_id' })] },
  'aje:reverse':   { access: 'auth', write: true, scopes: [R('aje')] },      // needs one new scope kind: an AJE id -> its Trial Balance
  'aje:delete':    { access: 'auth', write: true, scopes: [R('aje')] },
```

`R('aje')` is one new scope kind in `authorization.js` (resolve `tb_aje.id` to its `tb_id`, then apply the existing `tb` rule), so a user cannot reverse or delete an entry of a client they cannot reach.

## 5. Renderer (`src/modules/fsg/api.js`, not protected)

```js
  ajeList:       (tbId)       => call('aje:list', tbId),
  ajeSaveDraft:  (payload)    => call('aje:saveDraft', payload),
  ajePost:       (payload)    => call('aje:post', payload),
  ajeReverse:    (id, opts)   => call('aje:reverse', id, opts),
  ajeDelete:     (id)         => call('aje:delete', id),
```

`WRITE_CHANNEL` already matches `save`, `delete`, `reverse` is **not** in its list, and `post` is not either: add `post|reverse` so the other screens refresh after an AJE.

## Things the proposal changes elsewhere, for the owner to see

1. **Clear all adjustments** (Mapped TB, the ⋯ menu): once an AJE is posted on a Trial Balance the main process refuses it ("Posted AJEs cannot be cleared; reverse them"), and the screen hides the item. Before any AJE it works as today.
2. **Typing into Adjustment cells** is gone (as requested). Until this storage is connected nothing can change an adjustment from the screen; adjustments already typed stay and show locked.
3. **Re-import** (board 5, built as `aje:carry(fromTbId, toTbId)`, a seventh channel with policy `[R('tb', 0, readOnly), R('tb', 1)]`): importing again creates the next version of the Trial Balance (`_v2`). "Import and keep AJEs" copies the posted entries (Posted and Reversed; never Drafts) of the earlier version to the new one in one transaction, keeping numbers, reasons, dates, narration, Passed by / at, Reversed by / at and the reversal links (a pair is carried together or not at all). Ledgers are matched by code, then name; an entry with a ledger missing from the new import is not carried and is reported (number, reason, ledger names) in the screen. A ledger with no mapping is mapped as at posting. Adj Dr / Adj Cr are then recomputed on the new version from the carried entries, with `tb_adjustment_log` rows as for posting. It is refused unless both versions are the same year and branch, and when the new version already has entries. "Cancel import" deletes the version just imported.
4. **Zero-balance ledgers** are not in the mapped rows (904 of 1,141 in the boards' sample). An AJE line may name any ledger of the Trial Balance, so posting to an unmapped ledger needs the ledger mapped first or mapped at posting time by Auto-Mapping's rule; the proposal is: post is allowed, the ledger gets a mapped row through the same function Add Ledger uses, with status Needs review.
5. **Attachment**: the screen records a file name and the path the user picked. Storing the file's bytes under the engagement's evidence folder (as other VERA evidence is stored) uses `electron/main.cjs` evidence handlers, a second protected file. The first step stores name only unless the owner asks for the copy.
6. **Passed by / Reversed by** come from `currentUserId()` in the request context, never from the screen.

## Decisions needed from the owner

1. Approve the two tables and the six channels as drawn, or name changes.
2. Lock AJEs after Balance Sheet sign-off? Recommended in the boards: yes, so a posted AJE can only be answered by a reversal dated later. It needs a "signed off" marker the application does not have today; **not built**.
3. Zero-balance ledger in an AJE: allow and map at posting (as proposed above), or refuse?
4. Attachment: name only, or copy the file into the evidence folder?
