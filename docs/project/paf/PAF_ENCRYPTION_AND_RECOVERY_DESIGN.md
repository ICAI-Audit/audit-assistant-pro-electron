# PAF encryption and recovery design

**Proposed. Nothing may be implemented or migrated until the owner approves it (Policy 03, OD-02).**

## Security architecture reviewed

| Matter | Observed |
| --- | --- |
| Database | Plain SQLite, WAL, one file per Windows profile, shared by all application users |
| Documents | Plain files, random names, mode 0600 (limited effect on Windows) |
| Authentication | Application bcrypt; unlocks no key |
| Electron | Isolation on; one global session; no `safeStorage` use |
| OS permissions | The Windows profile folder; no application ACL work |
| Temporary files | PAF preview is in memory; saved downloads are plain by intent |
| Backups | Plain `VACUUM INTO` copies before some upgrades; no restore tool |
| Libraries | Node `crypto` available; no database encryption library |
| Deployment | Single computer, multi-user within one Windows account; no server |
| Recovery | None |

## Options

| Criterion | A: sensitive documents and fields | B: all PAF documents and sensitive PAF fields | C: whole database and documents | D: Windows disk encryption (BitLocker/EFS) only |
| --- | --- | --- | --- | --- |
| Protects | Copied files and database for classified items | All PAF content and sensitive PAF fields, backups | All stored data | Lost or powered-off disk |
| Does not protect | Misclassified or unclassified items; metadata; other modules | PAF names and non-sensitive metadata; core tables; other modules | Running application, malware in the session | Copies leaving the disk, backups elsewhere, other Windows users with access |
| Algorithm, library | AES-256-GCM, Node crypto | Same | SQLCipher-compatible build (new native dependency) plus AES-GCM files | Operating system |
| Keys | Per-file keys under a master key | Same | Database key plus per-file keys | Windows |
| Dependence on login | None; application roles gate use | Same | Same | Windows sign-in |
| Multi-user | Works within the profile | Works | Works | Works |
| Performance | Negligible | Small (25 MiB cap) | Some on all modules | Small |
| Database migration | Selected columns | Selected columns | Whole file conversion; every harness, Python ODBC path and tool affected | None |
| Preview | Decrypt to memory | Same | Same | Unchanged |
| Backups | Encrypted items stay encrypted; rest plain unless backup is encrypted | Backup container encrypted | Encrypted | Only if destination encrypted |
| Rotation | Re-wrap keys | Re-wrap keys | Rekey database | Windows |
| Recovery | Recovery key | Recovery key | Recovery key | Windows recovery key |
| Disaster risk | Loss of both keys loses classified items | Loses PAF content | Loses the whole application | Loses the disk |
| Complexity | Medium; classification errors | Medium | High | Low |
| Compatibility | Windows, macOS, Linux (Linux keyring varies) | Same | Native build per platform | Edition dependent |

## Recommendation: B, with encrypted backups, and D advised as a complement

B protects every PAF document without relying on classification, changes no other module, adds no dependency and can be verified file by file. Its limits (C-09: core client data stays plain) must be accepted explicitly. C is the stronger confidentiality answer but changes the whole application and raises the cost of a lost key to total loss.

## Design for B

- Data key: random 256-bit key per file version; content encrypted with AES-256-GCM, random 96-bit nonce, authenticated data = version ID, client ID, format version.
- Master key: random 256-bit, never stored plain. Two wrappings: (1) Electron `safeStorage` (Windows DPAPI) for daily use; (2) a recovery key — random, shown once for printing, or a passphrase processed with `scrypt` — stored as a wrapped copy that travels with backups. The recovery secret is never stored with them.
- If `safeStorage.isEncryptionAvailable()` is false, setup stops; no plain-text fallback.
- Plain checksum (`sha256`) is retained for integrity; a ciphertext checksum is added.
- Fields: contact email and phones, shareholder and partner identity details, restricted descriptions, observation text only if classified; TAN and identifiers in PAF tables with a keyed HMAC for duplicate search.
- Audit snapshots of encrypted fields are encrypted or masked.
- Keys exist in main-process memory only; never in the renderer, logs or audit events.

## Procedures

| Procedure | Steps |
| --- | --- |
| Setup | Admin generates keys, records recovery key, re-enters it to prove capture, test file round-trip |
| Rotation | New master key; re-wrap data keys in one transaction; keep previous key until verified and older backups are labelled with key ID |
| Recovery | On a new profile: restore backup, enter recovery secret, re-wrap under the new DPAPI, verify every version |
| Lost recovery key while system works | Generate a new one immediately |
| Lost both | Data unrecoverable — stated on screen at setup |
| Disaster | Restore latest verified backup to isolated folder, recover, reconcile manifest |

## Migration of existing data (separate gate)

Verified backup and tested recovery key → encrypt each version to a new file → decrypt and compare size and SHA-256 → switch record in a transaction → resumable per file → originals retained until the owner approves removal (the irreversible step). Plain bytes may persist in free disk space, cloud-synchronised folders and old backups; the checkout and possibly user data under OneDrive must be considered, and secure erasure is not claimed.

## Threats not addressed

Authorised users copying data; malware or keylogger in the Windows session; another person using an unlocked application; Windows administrator access to the live session; screen capture; files already exported.

## Release condition

Production release waits for approval, implementation, and passed tests TC-ENC-01..04 and TC-BKP-05.
