# NEXUS OS — Development Report

> **History, not a guide.** This records the v0.2.0 rebuild (November 2026); numbers such as test counts are from that time. To install and run the app, see the [README](../README.md); for current changes, see the [CHANGELOG](../CHANGELOG.md).

Records the state of the codebase when this work started, the decisions taken, and the verified status of every stage.

Status meanings: **Done + tested** (verified by automated tests and/or real browser interaction) · **Done** (implemented, verification partial — stated) · **Partial** · **Not implemented** (reason given) · **Blocked** (external configuration needed).

---

## 1. Starting point (audit of the Phase 1 + 2 code, 2026-11-28)

**Stack kept:** React 18, Vite, Tailwind with CSS-variable tokens, Dexie (IndexedDB) live queries, framer-motion, recharts, lucide. **Replaced:** `useState` routing (now hash routing), single shared database (now one per account), auto-increment ids (now UUID strings).

**Modules found:** Command Center, Tasks, Daily Planner (with Auto Plan), Focus Room and Settings worked for common paths; Habits, Goals, Analytics, Vault and Journal were placeholders. Onboarding offered a demo-data loader.

### Bugs found and fixed

| # | Problem | Fix |
| --- | --- | --- |
| 1 | Quick Add threw on weekday names (`addDays` not imported) | Import fixed; verified "friday" → next Friday |
| 2 | Editing a task from the drawer wiped `subtaskIds` | Form loads subtasks itself; verified 3 linked children after edit |
| 3 | Adding subtasks while editing, and Duplicate, failed (`ConstraintError`, copied id) | Payload whitelisting in `db.js`; verified in UI |
| 4 | Moving/resizing one occurrence of a repeating block failed | `detachOccurrence()`; unit-tested |
| 5 | Deleting a task left planner blocks behind | `deleteTask()` removes subtasks + blocks; unit-tested |
| 6 | UTC used for local dates | Local `dateKey()` everywhere |
| 7 | Planner "Tomorrow" used the selected date | Uses today + 1 |
| 8 | Focus sessions: duplicate records across tabs, swallowed errors, custom timer reset, wrong history labels | Deterministic session ids, error reporting + parking, per-scope state, cross-tab `storage` sync |
| 9 | Dashboard "habit streak" counted any log | Real per-habit streak logic |
| 10 | Quick Add ignored Escape | Handled |
| 11 | Settings number inputs snapped while typing; restore could not replace | Commit-on-blur inputs; validated merge/replace restore |
| 12 | `w-full` overrode `w-auto`; `h-9.5` never existed in Tailwind | Width helper; spacing token added |
| 13 | Sidebar shortcut hints wrong; advertised Ctrl K palette did not exist | Correct global indices; removed claim |
| 14 | No mobile layout; hover-only actions | Navigation drawer; actions visible on touch |
| 15 | Rapid habit counter taps lost increments | Atomic increment in a transaction |
| 16 | Route exit animation could stall navigation in throttled tabs | CSS enter animation |

## 2. Stage status

| Stage | Scope | Status |
| --- | --- | --- |
| 1 | Inspect, report, plan | Done |
| 2 | Stabilise Phase 1–2 | Done + tested (table above) |
| 3 | Data layer, Auth, Firestore schema, rules, sync | Done + tested against emulators; live project configured and rules verified (see §5) |
| 4 | Habits | Done + tested |
| 5 | Goals & Missions | Done + tested |
| 6 | Life Analytics | Done + tested |
| 7 | Knowledge Vault | Done + tested |
| 8 | Journal | Done + tested |
| 9 | Settings + cross-module integration | Done + tested |
| 10 | Phase 6: backup/restore, PWA, mobile, performance | Done + tested |
| 11 | Security / responsive / performance audits | Done (see §3) |
| 12 | Final regression | Done (see §3) |

Cross-module links verified: tasks ↔ planner blocks, tasks ↔ goals (completing a linked task anywhere logs to the goal and moves progress), habits ↔ dashboard, focus sessions ↔ analytics, journal ↔ vault search, settings ↔ timer/planner.

## 3. Testing performed

**Automated**
- `npm test` — 65 unit tests: outbox middleware (7), sync engine with two simulated devices (8), habits maths (16), Auto Plan / planner (16), goals (8), analytics (6), Markdown safety (4).
- `npm run test:rules` — 15 Firestore rules tests on the emulator: owner CRUD, unauthenticated access, cross-user read/write/delete, collection-group queries, unknown collections, profile fields, stale writes, server timestamp, id match, tombstone shape, per-collection validation.
- `npm run lint` clean; `npm run build` succeeds; `npm audit --omit=dev` 0 vulnerabilities.

**Manual, in a real browser against the Auth + Firestore emulators**
- Registration validation, wrong-password message, registration, onboarding for a new account, sign-in on a fresh origin (≈270 ms to full data on the production build), sign-out with removal of the offline copy, re-sign-in as a "new device" (downloads data, skips onboarding, no re-upload).
- Cross-device: a second device (`tests/e2e/second-device.mjs`, real Firebase SDK) saw the laptop's task, renamed it, created and deleted tasks — the laptop updated live; a stale write and a cross-user read were refused by the live rules.
- Offline: change queued while offline ("Offline · 1 waiting"), uploaded on reconnect; with the web server stopped the PWA booted from the service-worker cache and IndexedDB.
- Every module exercised by mouse/keyboard: quick add, task create/edit/subtasks/duplicate, habits (weekday schedule, backfill, streaks, pause/resume, counters), goals (milestones, linked task, 67% progress, history), analytics, vault (Markdown, unsafe link dropped, autosave), journal (mood, autosave, calendar dot), focus stopwatch (pause excluded, survives reload, session synced), PWA update prompt.
- Responsive: all ten sections checked at 375 px for horizontal overflow (one fixed); navigation drawer and back navigation verified.

**Not verified:** sign-up/sync on the live project by a real user, Google sign-in, real phone hardware, Safari.

## 4. Known limitations

- Conflict resolution is per record (last writer wins, losing version kept for restore), not field-level merging.
- Habit and focus notifications only fire while the app is open; there is no push server.
- Tombstones are kept in Firestore indefinitely (small documents without content).
- The XP/levels/achievements idea from the original Phase 3 placeholder was **not implemented** — it was outside this brief's goal scope; the old tables were dropped with the fresh schema.
- Focus-by-hour attribution assumes paused time occurred after the focused time within a session.
- Initial bundle includes the Firebase SDK (~167 KB gzipped) because sign-in state is needed before anything renders.

## 5. Live Firebase project

Configured on 2026-11-28 through the Firebase MCP: a dedicated project, a registered web app, Cloud Firestore (Standard edition, free tier, `asia-south1`, delete protection on), `firestore.rules` deployed (verified identical to the tested file), and Email/Password sign-in enabled via `firebase deploy --only auth`. The local `.env.local` and `.firebaserc` are git-ignored.

Verified live: unauthenticated reads, lists and writes are refused (HTTP 403); the app boots in cloud mode against the project with a clean console. Not yet verified live: the owner's first sign-up and a real second device (deliberately left to the owner rather than creating accounts in their production project). Forks configure their own project with [FIREBASE_SETUP.md](FIREBASE_SETUP.md).
