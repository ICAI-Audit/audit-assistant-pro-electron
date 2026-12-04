# PAF dependencies and scope conflicts

## Mandatory technical dependencies (outside the PAF folder)

| ID | Dependency | Why | Minimum change | Approval |
| --- | --- | --- | --- | --- |
| DEP-01 | Engagement creation and `client_id` change in `sqlite-query` | M05 cannot hold while BD-01 and BD-02 exist | See conflict C-01 | OD-04 |
| DEP-02 | Engagement finalisation | A04, L07, M01, M02 need an event that does not exist | PAF assembly record per engagement | OD-03 |
| DEP-03 | Engagement creation hook | I02 | One call after insert in `main.cjs`, plus idempotent reconciliation on read | OD-06 |
| DEP-04 | Client master writers: Clients dialog, Permanent File, Financial Statement Review (D-016) | C07, B06 | One recorder called by all three; database trigger as fallback marking "actor not captured" | OD-13 |
| DEP-05 | Start-up in `main.cjs` | A08 | Call the PAF migration runner; failure disables only PAF | with A08 |
| DEP-06 | Unique indexes on `engagements(id, client_id)` | Composite foreign keys for A03 | Additive index | with A03 |
| DEP-07 | Backup of the whole database and all `userData/files` | A09: the database cannot be backed up per module consistently | Main-process backup and verify service with a button for Admin | OD-08 |
| DEP-08 | Session expiry and sender check | M10 | Idle timeout; check sender frame and URL; applies application-wide | OD-16 |
| DEP-09 | Admin "Reassign engagement" tool | Becomes blocked where PAF evidence exists | Clear error message | with C-01 |
| DEP-10 | `scripts/test-permanent-file-ipc.cjs` | One test asserts the date defect | Change that assertion, keeping the other future-date checks | OD-18 |

No new third-party dependency is proposed (Node `crypto`, Electron `safeStorage`). Encryption option C would need one.

## Conflicts and minimum resolutions

| ID | Conflict | Proposed minimum resolution | Alternative |
| --- | --- | --- | --- |
| C-01 | "Reuse the existing mechanisms" and "do not change application-wide behaviour" against backend client restrictions: any account can grant itself a client | (1) Main process allows an engagement insert for a client only to Admin, Partner, or a user already assigned to that client; a new client's first engagement needs Manager or above. (2) `client_id` change: Admin only, refused where PAF evidence or links exist. (3) Self-registration after the first account creates an account with no role until an Admin assigns one | Keep application behaviour and give PAF its own client access list — a second assignment system, which the instruction avoids |
| C-02 | "Integrate with the existing finalisation mechanism": none exists | Minimum PAF finalisation record (Partner records report date, then final assembly). It protects PAF evidence only and says so | Build engagement-wide locking — material scope expansion |
| C-03 | "Use the existing migration framework": none exists | Small versioned runner inside `electron/permanent-file/migrations` | Application-wide framework — out of scope |
| C-04 | Roles are single per user and the first user is Admin, yet Admins must not get professional approval automatically | Explicit recorded grant of review and approve capability to a named user (including an Admin who is a member) | Allow Admin by role — contradicts Policy 02 |
| C-05 | Partner has global engagement access elsewhere, but Policy 05 limits the dashboard to assignments | PAF keeps assignment-only access for Partner. A partner can still assign themselves through the engagement screen; that act becomes visible in PAF audit events. State this limit | Require Admin to make partner assignments |
| C-06 | Admin currently sees all clients in Permanent File | Keep for record administration; the partner consolidated dashboard lists assigned clients only for every user | Remove Admin's global access |
| C-07 | Append-only audit trail on a local database file | Enforce through application and triggers; hash-chain events to detect alteration; disclose that someone with file system control can still replace the database | External log server — out of scope |
| C-08 | Disposal against backups | Disposal removes live content; older backups still hold it until they expire under a firm backup policy | Rewrite backups — not recommended |
| C-09 | Encrypting PAF data while `clients` keeps PAN and address in plain text | Disclose; encryption of core tables is outside option B | Option C |
| C-10 | G needs "historical audit reports" but excludes financial history | Report register only | — |
| C-11 | J overlaps the Appointment module | Independent reference register; no synchronisation | — |
| C-12 | H overlaps VERA Tools Related Parties and ownership history kinds | Separate limited register; legacy rows shown read-only; no automatic copy | — |
| C-13 | B02 needs requirement content that is a professional judgement | Ship a proposed catalogue marked "not approved" until the domain reviewer approves; show "Not assessed" meanwhile | — |
