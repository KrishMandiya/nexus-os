# How sync works

NEXUS OS is **local-first**: the UI only ever reads and writes the local IndexedDB database (Dexie). A separate sync layer keeps that database and the account's Firestore data in step. Components never call Firestore.

```
 React UI ── reads (live queries) ──┐
          ── writes ──► Dexie ──► outbox middleware ──► _outbox table
                         ▲                                  │
                         │ apply remote                     ▼ push
                     sync engine ◄── listeners ── Firestore users/{uid}/{table}/{id}
```

## Local database per account

- Each signed-in account has its own IndexedDB database `nexus-os.<uid>`; local-only mode uses `nexus-os.local`. Switching accounts on one device can never mix data.
- Record ids are UUID strings generated on the creating device. Some ids are deterministic so two devices converge instead of duplicating:
  - habit check-ins: `<habitId>_<YYYY-MM-DD>` (one per habit per day)
  - journal entries: `<YYYY-MM-DD>` (one per day)
  - settings: the setting key
  - focus sessions: `fs_<phase start time>` (a phase recorded by two tabs is one record)

## Writing: the outbox

`src/lib/sync/outbox.js` is a Dexie DBCore middleware. Every write to a synced table, in the **same IndexedDB transaction**:

1. stamps `updatedAt = max(now, previous.updatedAt + 1)` — monotonic per record, so a device whose clock runs slow can never produce an edit that looks older than the one it replaced; `createdAt` is preserved;
2. writes an `_outbox` entry keyed `"<table>/<id>"` with the operation (`put`/`delete`) and that `updatedAt`. Repeated edits overwrite the same entry, so ten quick edits become one upload.

Because it is one transaction, a change can never be saved locally without being queued (closing the tab mid-write is safe). Writes made by the sync engine itself are flagged and bypass the middleware.

## Pushing

The engine (`src/lib/sync/engine.js`) watches the outbox and uploads entries (6 in parallel):

- `put` → `setDoc(users/{uid}/{table}/{id}, { ...record, deleted: false, serverUpdatedAt: serverTimestamp() })` (full overwrite, so removed fields disappear remotely);
- `delete` → a **tombstone** `{ id, deleted: true, updatedAt, serverUpdatedAt }` so other devices learn about the deletion. Tombstones carry no content.

An entry is removed only if it has not changed during the upload. Network failures retry with backoff (2 s → 60 s) and immediately when the browser comes back online. If the server **rejects** a write, the engine fetches the cloud version: if that version is newer, it is applied locally (see conflicts); otherwise the record is marked *failed* and shown in Settings → Sync instead of being retried forever.

## Pulling

One Firestore listener per table, ordered by `serverUpdatedAt` (the server's commit time) and resumed from a cursor stored in `_meta`. Server time is used for the cursor so clock differences between devices can never hide a change. On a new device the cursor is empty and the listener downloads everything once; afterwards only changes are read.

Applying a remote document:

| Local state | Result |
| --- | --- |
| No pending local change, remote is newer | Remote replaces local (tombstone deletes it). |
| No pending change, remote is the same or older | Ignored (e.g. the echo of our own upload). |
| Pending local change that is newer | Local kept; it will be uploaded. |
| Pending local change that is older (or equal) | Remote wins. If the local version differed, it is saved to `_conflicts`. |

## Conflict strategy

**Per-record last-writer-wins on `updatedAt`**, enforced twice:

1. client side, as above;
2. server side: `firestore.rules` refuses any update whose `updatedAt` is lower than the stored one, so even a buggy or stale client cannot overwrite newer data.

The losing local version is never silently discarded for content records (tasks, blocks, habits, goals, milestones, notes, journal): it is stored in the local `_conflicts` table, a toast tells the user, and **Settings → Sync → Replaced edits** offers *Restore mine* (making it the newest version everywhere) or *Discard*.

Long-form editors (notes, journal) additionally keep the text being typed if the same item changes on another device mid-edit, and offer to load the other version.

## Offline

All features work offline against IndexedDB. The outbox accumulates changes (the sync indicator shows "Offline · N waiting") and uploads them when connectivity returns. The PWA service worker caches the app shell so the app also *opens* offline.

## Multiple tabs

Only one tab per account runs the sync engine (Web Locks leader election). Other tabs share the same IndexedDB and receive changes through Dexie's cross-tab live queries. The focus timer state is shared across tabs via `localStorage` events.

## Sessions and accounts

- Signing in opens (or creates) that account's database and starts sync. A device that has never synced shows "Downloading your data…" until the first snapshot of every table arrives (or 12 s pass).
- Signing out stops sync and closes the database. The offline copy stays (fast next sign-in) unless the user ticks *remove offline copy*, which deletes the database, timer state and drafts.
- Deleting the account removes every document under `users/{uid}`, the auth user and the local database, after re-authentication.

## Cost and reads

Firestore reads: one per changed document per device, plus one boundary document per table when a listener resumes. Writes: one per changed record (edits collapse in the outbox). The Firestore SDK uses a memory cache only — IndexedDB via Dexie is the single offline store, so private data is not duplicated on disk.

## Tested

`tests/unit/sync.test.js` runs two simulated devices against an in-memory cloud that enforces the same stale-write rule: create/update/delete propagation, initial sync of a new device without re-uploading, offline queueing, simultaneous edits with conflict copies, refusal of older writes, habit-log de-duplication and rejected records. The real path (Firebase SDK + emulator + rules) was exercised manually with `tests/e2e/second-device.mjs`; see [DEVELOPMENT.md](DEVELOPMENT.md).
