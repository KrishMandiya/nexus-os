# NEXUS OS — Development Report

Living document. It records what the codebase looked like when this work started,
what was decided, and the status of every stage. Statuses mean:

- **Done + tested** — implemented and verified by automated tests and/or real browser interaction.
- **Done** — implemented, verified only partially (stated).
- **Partial** — some of the scope is missing (stated).
- **Not implemented** — deliberately left out (reason stated).
- **Blocked** — needs external configuration (stated).

---

## 1. Project understanding (audit of the Phase 1 + 2 code, 2026-11-28)

### Stack

| Area | Choice | Verdict |
| --- | --- | --- |
| UI | React 18 + Vite 5, Tailwind 3 with CSS-variable design tokens | Keep |
| Motion / icons / charts | framer-motion, lucide-react, recharts | Keep |
| Local DB | Dexie 4 (IndexedDB) + `dexie-react-hooks` live queries | Keep — becomes the offline store under the sync layer |
| Routing | `useState` section id persisted in `localStorage` | Replace with hash routing (browser back/forward, deep links) |
| State | `SettingsContext`, `ToastContext`, `TaskDrawerProvider`, module singletons for timer and audio | Keep pattern |
| Tests / lint | none | Add Vitest + ESLint |

### Modules found

| Module | State before this work |
| --- | --- |
| Command Center | Works. Real data, rule-based score with re-normalised weights, widgets toggle. |
| Tasks | Works for the common path. Several data bugs (below). |
| Daily Planner | Feature-rich: 24h/working/custom views, drag/resize with snapping, conflict rejection, recurring blocks, explainable multi-day Auto Plan with preview and apply-time revalidation. Several bugs (below). |
| Focus Room | Timestamp-based timer engine with refresh recovery, Pomodoro cycle, stopwatch, synthesized ambient audio, 7-day stats. Bugs below. |
| Settings | Profile, theme, accent, targets, working hours, JSON export/import, erase. |
| Habits, Goals, Analytics, Vault, Journal | Placeholder screens only. Dexie tables were pre-declared. |
| Onboarding | 4 steps, optional demo-data loader (to be removed — fresh start required). |

### Bugs and weaknesses found during the audit

Data / logic
1. `quickParse.js` calls `addDays` without importing it — typing a weekday ("friday") in Quick Add throws.
2. Editing a task from the drawer passes `subtaskRows: []`, so saving **wipes the parent's `subtaskIds`** and orphans the subtasks.
3. Task edit spreads the whole record (including `id`, `subtaskIds`, `subtaskRows`) into the payload; new subtasks created during an edit inherit the parent's `id` → `ConstraintError`, subtask never saved.
4. "Duplicate task" passes the original `id` to `add` → `ConstraintError`.
5. Moving or resizing one occurrence of a repeating planner block spreads the base record (with `id`) into `add` → fails.
6. Deleting a task leaves its time blocks behind ("Deleted task" ghosts on the timeline).
7. `taskOccursOn` and the drawer's "Created" date use `toISOString()` (UTC) — wrong local date near midnight.
8. Planner "Tomorrow" button moves to *selected date + 1*, not tomorrow.
9. Focus sessions: recording errors are silently swallowed; two open tabs both record the same finished phase (duplicates); a pause in one tab is not seen by the other.
10. `stopFocusEarly` resets a custom-duration timer to the Pomodoro length.
11. Focus history labels: operator precedence makes every task session read "Task session" instead of the task title.
12. Habit "streak" on the dashboard counts any day with any habit log — not a real per-habit streak.

UX
13. Quick Add shows an `Esc` hint but Escape does nothing.
14. Settings number inputs snap to defaults while typing (clearing "25" instantly becomes 25 again).
15. Restore always merges; the "replace" path is unreachable. Backups are not validated.
16. Sidebar shortcut hints restart at ⌃1 in every group (Habits shows ⌃1, actual shortcut is ⌃5). `SHORTCUT_LABELS` advertises a "Ctrl K command palette" that does not exist.
17. No mobile layout: the 252px sidebar is always visible; row actions are hover-only (unreachable on touch).
18. 953 kB single JS chunk.

### Architectural decisions

- **Keep Dexie as the local source of truth** — every screen already reads it through live queries, it gives offline use for free, and keeps the UI independent of Firestore.
- **New database per account** (`nexus-os.<uid>`, or `nexus-os.local` when Firebase is not configured): clean account switching and isolation on shared devices. Primary keys become **string UUIDs** (stable across devices — auto-increment ids collide). The old `nexus-os` database only held development dummy data; per the brief it is not migrated and is removed.
- **Sync layer** = Dexie DBCore middleware (records every local write in an `_outbox` table inside the same transaction) + a sync engine (pushes the outbox, pulls with Firestore listeners). Components never call Firestore.
- **Conflict strategy**: per-record last-writer-wins on a monotonic `updatedAt` (always > the version it replaced), enforced server-side by security rules. A losing local edit is kept as a recoverable conflict copy instead of being discarded.
- **Deletes** are tombstones so other devices learn about them.

## 2. Stage plan and status

| Stage | Scope | Status |
| --- | --- | --- |
| 1 | Inspect, report, plan | Done |
| 2 | Stabilize Phase 1–2 (bugs above) | In progress |
| 3 | Data layer, Firebase Auth, Firestore schema, rules, sync | Pending |
| 4 | Habits | Pending |
| 5 | Goals & Missions | Pending |
| 6 | Life Analytics | Pending |
| 7 | Knowledge Vault | Pending |
| 8 | Journal | Pending |
| 9 | Settings + cross-module integration | Pending |
| 10 | Phase 6: backup/restore, PWA, mobile, performance | Pending |
| 11 | Security / performance / responsive audits | Pending |
| 12 | Final regression | Pending |
