# NEXUS OS

**A personal productivity operating system.** Tasks, a time-blocked daily planner, a focus timer, habits, goals, life analytics, a knowledge vault and a private journal — one connected app that works offline and syncs privately across your devices.

![License: MIT](https://img.shields.io/badge/license-MIT-6366f1) ![React 18](https://img.shields.io/badge/React-18-61dafb) ![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-ffca28) ![PWA](https://img.shields.io/badge/PWA-installable-10b981)

---

## Features

| Module | What it does |
| --- | --- |
| **Command Center** | Your day at a glance: today's tasks, schedule, habits, focus time, goal progress, deadlines and a transparent rule-based daily score. Every number comes from your own records. |
| **Tasks** | Priorities, due dates and times, estimates, categories, tags, subtasks, recurrence, goal links, search, filters and sorting. Web addresses in descriptions open as links. Natural-language quick add (`Draft report !high #Work friday ~90m`). |
| **Daily Planner** | 24-hour, working-hours or custom timeline; drag, resize and snap time blocks; repeating blocks; conflict detection that never overwrites; **Auto Plan** that schedules tasks by priority, deadline and estimate across a 1/3/7-day horizon, explains every decision and re-checks conflicts before saving. |
| **Focus Room** | Pomodoro (configurable lengths and cycles), custom timer and stopwatch; timestamp-based so it survives reloads; task association; synthesized ambient sounds; history and stats. |
| **Habits** | Daily, specific-weekday and N-times-per-week habits; daily targets ("8 glasses"); streaks that respect rest days and pauses; weekly/monthly consistency; month calendar; pause, archive, reminders. |
| **Goals & Missions** | Goals with milestones, linked tasks, measurable targets or manual progress; deadlines; full change history. |
| **Life Analytics** | Productivity, focus, habit and goal analytics with date filters. Recorded, scheduled and estimated time are always kept apart. Insights state the data they are based on. |
| **Knowledge Vault** | Markdown notes with categories, tags, sources, pinning, archive and full-text search (which also finds journal entries). |
| **Journal** | One entry per day with mood, reflection prompts, tags; calendar and timeline views; search and filters. |
| **Settings** | Account, sync status and conflict recovery, synced vs. device-only preferences, notifications, JSON backup/restore. |

**Platform:** local-first (IndexedDB) with background cloud sync, offline-capable installable PWA, responsive from phones to wide screens, keyboard shortcuts (`Ctrl+Shift+A` quick add, `Ctrl+1…9` sections).

## How your data is handled

- Everything is written to your device first (IndexedDB), so the app is fast and works offline.
- When you are signed in, changes sync to **your private area** of Cloud Firestore (`users/{yourUid}/…`). [Security rules](firestore.rules) allow only your account to read or write it — verified by an automated rules test suite.
- Without Firebase configuration the app runs in **local-only mode**: no account, data never leaves the browser.
- No analytics, trackers or third-party services beyond Firebase. Full JSON export at any time.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SYNC.md](docs/SYNC.md) for the details.

## Tech stack

React 18 · Vite 7 · Tailwind CSS 3 · Dexie 4 (IndexedDB) · Firebase Authentication · Cloud Firestore · Framer Motion · Recharts · Lucide icons · Vitest · ESLint

## Quick start

Requirements: **Node.js 20.19+ or 22.12+** (22 LTS recommended; `.nvmrc` is included for nvm/fnm) and npm. Java 21+ (25 recommended) only if you want to run the Firebase emulators. Check what you have with `node -v` and `java -version`.

```bash
git clone https://github.com/KrishMandiya/nexus-os.git
cd nexus-os
npm install
npm run dev
```

Open http://localhost:5173. With no `.env.local` the app starts in local-only mode — everything works on that device.

`npm install` may print warnings about vulnerabilities. They are in development tools (the Firebase CLI), not in the app your browser runs: `npm audit --omit=dev` reports 0. Don't run `npm audit fix --force`; it downgrades the Firebase CLI.

### Run with accounts and sync

**Option A — local emulators (no Firebase account needed):**

```bash
npm run emulators        # terminal 1: Auth + Firestore emulators (needs Java 21+)
npm run dev:emulator     # terminal 2: app wired to the emulators
```

Create an account on the sign-in screen; the emulators accept any email. The Emulator UI at http://localhost:4000 shows the users and data. Everything is wiped when you stop the emulators.

**Option B — your own Firebase project:** follow [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md) (about 10 minutes), then:

```bash
cp .env.example .env.local      # macOS / Linux / Git Bash
copy .env.example .env.local    # Windows PowerShell or Command Prompt
npm run dev
```

Fill in `.env.local` with your web app config. It is git-ignored, so it never reaches GitHub.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run dev:emulator` | Development server connected to local Firebase emulators |
| `npm run build` | Production build into `dist/` (includes the generated service worker) |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit tests (sync engine, planner, habits, goals, analytics, markdown safety…) |
| `npm run test:watch` | Unit tests in watch mode |
| `npm run test:rules` | Firestore security-rules tests on the emulator (needs Java 21+) |
| `npm run lint` | ESLint |
| `npm run emulators` | Start the Auth and Firestore emulators |

## Deploying

The build output is a static site. Firebase Hosting is preconfigured (`firebase.json`, including security headers):

```bash
npx firebase login                # once per computer
npm run build
npx firebase deploy --only hosting,firestore:rules --project <your-project-id>
```

Any static host works if it serves `index.html` and the `sw.js` file without long-term caching. Always deploy `firestore.rules` to your project — the rules are what protect user data.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `npm install` warns `EBADENGINE`, or Vite fails to start | Your Node.js is too old. Install Node 22 LTS (or run `nvm use` in the project folder), delete `node_modules` and run `npm install` again. |
| Windows PowerShell says "running scripts is disabled on this system" for `npm` or `npx` | Use Command Prompt instead, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once in PowerShell. |
| `npm run emulators` says Java is missing or too old | Install a JDK, version 21 or newer (25 recommended), and open a new terminal. |
| Port 5173 is already in use | Vite picks the next free port and prints it; open that address. |
| The app shows "This device only" although you set up Firebase | `.env.local` is missing or incomplete, or the dev server was started before you saved it. Restart `npm run dev`. |

Sign-in and sync problems are covered in [docs/FIREBASE_SETUP.md → Troubleshooting](docs/FIREBASE_SETUP.md#troubleshooting).

## Backup and restore

Settings → Data → **Export JSON backup** downloads every record in your account. **Restore from backup** validates the file first and offers:

- **Merge** — adds missing records and updates older ones; never deletes, never overwrites a newer record.
- **Replace** — deletes all current data (on all your devices) and loads the backup exactly.

Backups contain your private journal and notes — store them somewhere safe.

## Project structure

```
src/
  sections/        one file per module (CommandCenter, Planner, Tasks, Focus, Habits, …)
  components/      UI building blocks, forms, layout, charts
  lib/             domain logic, independent of React where possible
    db.js            Dexie schema and task/block CRUD
    sync/            outbox middleware, sync engine, Firestore adapter
    habits.js, goals.js, analytics.js, planner.js, focus.js, …
  store/           React contexts: auth, workspace (database + sync), settings, toasts
tests/
  unit/            Vitest unit tests (run in Node with fake-indexeddb)
  rules/           Firestore security-rules tests (emulator)
  e2e/             helper for manual cross-device checks against the emulators
firestore.rules    security rules (deploy these!)
build/             service-worker template
docs/              architecture, sync design, Firebase setup, development history
```

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Please report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
