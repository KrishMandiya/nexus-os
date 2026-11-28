# Architecture

## Layers

```
main.jsx
 └─ DevicePrefsProvider      theme/accent/layout prefs (localStorage, available before sign-in)
    └─ ToastProvider
       └─ AuthProvider       Firebase Auth state, or "local" mode when Firebase is not configured
          └─ Root            signed out → AuthScreen
             └─ WorkspaceProvider (keyed by account)   opens IndexedDB, starts sync, exposes status
                └─ SettingsProvider                   account settings (synced) + device prefs
                   └─ App                             shell, hash router, lazy sections, global shortcuts
```

| Folder | Responsibility |
| --- | --- |
| `src/lib/` | Domain logic and data access. Mostly framework-free and unit-tested: `db.js` (schema, tasks, blocks), `habits.js`, `goals.js`, `notes.js`, `journal.js`, `planner.js` (scheduling engine), `focus.js` (timer engine), `analytics.js`, `backup.js`, `markdown.jsx`, `router.js`. |
| `src/lib/sync/` | `outbox.js` (Dexie middleware), `engine.js` (push/pull/conflicts), `firestoreRemote.js` (Firestore adapter), `accountData.js` (account deletion). |
| `src/store/` | React contexts: auth, workspace, settings/device prefs, toasts. |
| `src/sections/` | One lazy-loaded screen per module. |
| `src/components/` | Reusable UI (`ui/`), layout, and module-specific forms. |

Rules of thumb: components read data with `useLiveQuery` and write through the `lib/` helpers (which validate input); nothing in React talks to Firestore; business rules live in `lib/` where they can be tested without a browser.

## Routing

Hash routes (`#/section` or `#/section/param`) so the app works on any static host, browser back/forward work, and deep links like `#/goals/<id>` or `#/journal/2026-11-28` open directly. `Ctrl+1…9` jump between sections.

## Local data model (IndexedDB, per account)

All records have `id` (string), `createdAt` and `updatedAt` (ms, set by the outbox middleware).

| Table | Key fields |
| --- | --- |
| `settings` | `id` = setting key, `value` — account-wide settings only (work hours, timer lengths, targets, clock format, week start, dashboard widgets, notification preferences, onboarding). Theme, accent, sidebar and planner view are **device** prefs in localStorage. |
| `tasks` | `title, notes, status (active/done/archived), priority, category, tags[], due, dueTime, estimateMinutes, recurrence{freq,interval}, doneDates[], parentId, subtaskIds[], goalId, postponeCount, postponedFrom, completedAt` |
| `timeBlocks` | `date, startMin, endMin, kind (task/commitment/break), taskId, title, notes, repeat (daily/weekdays/weekly), exceptDates[], doneDates[], done` |
| `focusSessions` | `id = fs_<startedAt>, kind (focus/break), startedAt, endedAt, seconds (pauses excluded), taskId` |
| `habits` | `name, description, category, icon, color, kind (build/quit), schedule{type: daily/days/weekly, days[], timesPerWeek}, dailyTarget, unit, startDate, status (active/paused/archived), pausedRanges[{from,to}], archivedAt, reminder{enabled,time}, order` |
| `habitLogs` | `id = <habitId>_<date>, habitId, date, count, note` |
| `goals` | `title, description, category, priority, horizon (short/long), startDate, deadline, status (active/paused/completed/archived), completedAt, progressMode (auto/measurable/manual), manualProgress, metric{start,target,current,unit}, color` |
| `milestones` | `goalId, title, description, deadline, done, doneAt, order` |
| `goalLogs` | `goalId, at, kind, label, from, to, refId` — append-only history |
| `notes` | `title, body (Markdown), summary, category, tags[], source, pinned, archived` |
| `journal` | `id = date, date, title, content, mood, tags[], category, prompts{wentWell, improve, accomplishment, lessons, tomorrow}` |
| `_outbox`, `_meta`, `_conflicts` | Sync bookkeeping; never uploaded. |

Relationships: `task.parentId` / `subtaskIds` (subtasks), `task.goalId` (goal link), `timeBlock.taskId`, `focusSession.taskId`, `habitLog.habitId`, `milestone.goalId`, `goalLog.goalId`. Deleting a task removes its subtasks and planner blocks (focus history is kept); deleting a goal removes its milestones and history and unlinks its tasks; deleting a habit removes its check-ins (archive keeps them).

## Firestore structure

```
users/{uid}                          { schemaVersion, createdAt }
users/{uid}/settings/{key}
users/{uid}/tasks/{taskId}
users/{uid}/timeBlocks/{blockId}
users/{uid}/focusSessions/{sessionId}
users/{uid}/habits/{habitId}
users/{uid}/habitLogs/{habitId_date}
users/{uid}/goals/{goalId}
users/{uid}/milestones/{milestoneId}
users/{uid}/goalLogs/{logId}
users/{uid}/notes/{noteId}
users/{uid}/journal/{date}
```

Each document mirrors its local record plus `deleted` (bool) and `serverUpdatedAt` (server timestamp, the incremental-sync cursor). Deletions are tombstones `{ id, deleted: true, updatedAt, serverUpdatedAt }`. One subcollection per record type keeps queries simple (a single `serverUpdatedAt` range query per table, served by automatic single-field indexes) and lets rules validate each type separately. Nothing is duplicated: relationships are ids.

## Security rules summary (`firestore.rules`)

- Only `request.auth.uid == uid` may touch `users/{uid}` or anything under it; listing `users` and collection-group queries are refused; unknown collections and all other paths are closed.
- Every write must carry `id == documentId`, an integer `updatedAt` (not more than a day in the future), `serverUpdatedAt == request.time` and a boolean `deleted`.
- Updates must not lower `updatedAt` (server-enforced last-writer-wins).
- Tombstones may contain only bookkeeping fields.
- Each collection has a field allow-list with types, enums and size limits (e.g. task titles ≤ 300 chars, notes ≤ 200 000, journal ≤ 100 000; habit-log ids must be `<habitId>_<date>`; journal ids must be dates).
- Hard deletes are allowed only to the owner (used by account deletion).

## Authentication

Firebase Authentication with email/password (and optional Google). Session persists in the browser (`browserLocalPersistence`). Features: registration with password rules, sign-in, password reset (same message whether or not the account exists), change password (re-authentication), sign-out with optional removal of the offline copy, and account deletion (re-authentication → delete cloud data → delete auth user → delete local database). Auth errors are mapped to human-readable messages.

## Focus timer engine

`src/lib/focus.js` is a module singleton driven by timestamps (`endsAt`, accumulated focused seconds) rather than intervals, so it stays accurate across navigation, throttled tabs and reloads. State is persisted per account in localStorage and kept consistent between tabs via `storage` events. A phase that ended while the app was closed is recorded with its real end time on next open; breaks never "run" while closed. Sessions that cannot be written (e.g. signed out) are parked and flushed later.

## Auto Plan engine

`planRange()` in `src/lib/planner.js` is a deterministic greedy planner: candidate tasks (active, top-level, not complete for that date, with unscheduled minutes left) are ranked by overdue status, priority and deadline proximity and placed into free slots of the working hours, on their due day inside the chosen horizon. A task is pulled earlier only when its due day provably has no room; tasks without a deadline fill leftover capacity; breaks are inserted after two hours of continuous work. Every placement carries reasons, unplaceable tasks carry an explanation, nothing existing is moved, and `applyPlan()` re-checks every placement against the current schedule before writing.

## PWA

`build/sw-template.js` is turned into `dist/sw.js` at build time with this build's asset list. Navigation is network-first with the cached shell as offline fallback; hashed assets are cache-first; requests to other origins (Firebase) are never intercepted or cached. New versions wait until the user clicks **Update ready**.
