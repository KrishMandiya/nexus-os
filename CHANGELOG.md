# Changelog

All notable changes to NEXUS OS.

## [Unreleased]

### Changed
- Docs: the Firebase emulators need Java 21+ (the docs said 11+); README gains a troubleshooting table, emulator tips, the `firebase login` step and a note on `npm install` warnings; the development report is marked as history.

### Security
- Refreshed development dependencies within their allowed versions (Firebase CLI 15.40, cross-spawn); nothing in the browser bundle changed.

## [0.3.1] — 2026-12-15

### Added
- Web addresses in task and goal descriptions open as links (http/https only, in a new tab); a hint under the task Notes box says so.

### Changed
- Node.js requirement stated precisely (20.19+ or 22.12+, matching Vite); `.nvmrc` added; README covers the Windows copy command.

### Security
- Updated the transitive dependency websocket-driver to 0.8.3 (not part of the browser bundle).

## [0.3.0] — 2026-11-29

Fixes from a full manual test pass with real data, plus security hardening.

### Added
- Focus Room session history grouped by day (Today, Yesterday, dates) with daily totals, covering the last 30 days; the running session shows live and counts toward today's stats.
- Optional Firebase App Check (reCAPTCHA v3), off unless a site key is configured.

### Fixed
- A partly scheduled task showed its full estimate in Unscheduled, and dragging it onto the timeline created a block for the whole estimate instead of the time still left.
- Repeating tasks stayed in Unscheduled after being planned, were scheduled only once by Auto Plan, showed as overdue, and completing one day completed the whole series.
- Reopening a task in Command Center or Tasks left its planner block crossed out.
- Analytics and the weekly chart ignored repeating-task completions; the weekday chart counted archived tasks.
- The Focus Room timer was cut off on shorter screens.
- Schedule from the task drawer did not open the planner form; new blocks defaulted to 30 minutes instead of the task's remaining time.
- Habit weekday toggles could lose clicks; mobile pages could scroll sideways.
- Backup restore now skips record ids that are not valid cloud document ids.
- A clear message when sign-up is turned off in the Firebase console.

## [0.2.0] — 2026-11-28

First open-source release. Phases 3–6 completed on top of the Phase 1–2 foundation.

### Added
- Firebase Authentication (email/password, optional Google): sign up, sign in, password reset, change password, sign out (optionally removing the offline copy), account deletion.
- Cloud sync: local-first IndexedDB per account, transactional outbox, Firestore listeners with server-time cursors, last-writer-wins enforced by the server with recoverable conflict copies, tombstone deletes, offline queueing, one sync leader per account.
- Firestore Security Rules with per-collection validation, plus an emulator test suite.
- **Habits** — daily, specific-weekday and weekly-target habits, daily targets, schedule-aware streaks, consistency stats, calendar, pause/archive, in-app reminders.
- **Goals & Missions** — reorderable milestones, linked tasks, measurable/manual/automatic progress, history.
- **Life Analytics** — productivity, focus, habit, goal and time-distribution analytics with date filters, table views and evidence-based insights.
- **Knowledge Vault** — Markdown notes, categories, tags, sources, pinning, archive, search (including journal entries).
- **Journal** — one entry per day with mood and reflection prompts, calendar and timeline, filters.
- Installable PWA with an offline app shell and an update prompt; mobile navigation drawer; hash routing with deep links.
- JSON backup with validation and merge/replace restore.
- Unit tests (Vitest) for the sync engine, planner, habits, goals, analytics and Markdown safety; ESLint.

### Fixed (Phase 1–2 code)
- Quick Add crashed on weekday names and ignored Escape.
- Editing a task from the drawer wiped its subtask links; adding subtasks during an edit and duplicating tasks failed.
- Moving/resizing one occurrence of a repeating block failed; deleting a task left orphaned blocks.
- Local dates computed in UTC; the planner's Tomorrow button used the selected date.
- Focus sessions could be recorded twice by two tabs; save errors were swallowed; custom timers reset to the Pomodoro length; history labels were wrong.
- The dashboard habit streak was not a real streak.
- Settings number inputs snapped while typing; restore could never replace.
- Form widths and input heights were not applied; actions were unreachable on touch devices; no mobile layout.

### Changed
- Development dummy data and the demo loader were removed; new accounts start clean.
- Theme, accent and layout are per device; work hours, timer lengths and targets sync with the account.

## [0.1.0]
- Phase 1–2: Command Center, Tasks, Daily Planner with Auto Plan, Focus Room, Settings (local-only).
