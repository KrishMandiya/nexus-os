# Contributing to NEXUS OS

Thanks for helping! NEXUS OS aims to be a reliable, private, local-first productivity system. Changes that keep it that way are very welcome.

## Getting set up

```bash
git clone https://github.com/KrishMandiya/nexus-os.git
cd nexus-os
npm install
npm run dev            # local-only mode, no Firebase needed
```

To work on accounts or sync, use the emulators (Java 11+ required):

```bash
npm run emulators      # terminal 1
npm run dev:emulator   # terminal 2
```

## Before opening a pull request

```bash
npm run lint
npm test
npm run test:rules     # if you touched firestore.rules or the data model
npm run build
```

Then check your change in the browser, including a phone-sized viewport and the browser console.

## Guidelines

- **Data stays honest.** Every number shown must come from stored records. Never present estimates as time spent, never add placeholder statistics.
- **Business logic lives in `src/lib/`**, with unit tests in `tests/unit/`. Components read via `useLiveQuery` and write through `lib/` helpers that validate input.
- **Never call Firestore from components.** All cloud traffic goes through the sync layer (`src/lib/sync/`).
- **Changing the data model?** Update together: the Dexie schema and helpers, the field allow-list in `firestore.rules`, the rules tests, backup validation in `src/lib/backup.js`, and `docs/ARCHITECTURE.md`. Adding a Dexie index or table needs a new `db.version(n)` — never edit an existing version.
- **Security first.** No `dangerouslySetInnerHTML`; user content is rendered as text or through `src/lib/markdown.jsx`. Never commit `.env*` files (except `.env.example` / `.env.emulator`), service-account JSON or tokens. Don't log user content.
- **Accessibility.** Real buttons and labels, keyboard support, visible focus, nothing that only works on hover.
- **Match the existing design** (tokens in `src/index.css`, components in `src/components/ui/`).
- Keep pull requests focused; use descriptive commit messages (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`).

## Reporting bugs

Open an issue with steps to reproduce, what you expected, what happened, browser/OS, and whether you use local-only mode or sync. Please do not include personal data from your notes or journal. Security problems: see [SECURITY.md](SECURITY.md).
