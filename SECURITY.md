# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private vulnerability reporting on this repository: **Security → Report a vulnerability**. Include steps to reproduce and the impact you observed. Anything that could expose or alter another user's data is treated as the highest priority.

## Scope and design

- **Data isolation** is enforced by Firestore Security Rules (`firestore.rules`): each user can only read and write documents under `users/{their uid}`. The rules are covered by an emulator test suite (`npm run test:rules`).
- **The Firebase web config is public by design.** It identifies the project; it does not grant access. Do not report the presence of `VITE_FIREBASE_*` values in a deployed bundle as a vulnerability — do report any way to read or change data you do not own.
- **No privileged credentials** (service accounts, Admin SDK keys) are used by or stored in this project.
- **User content** (notes, journal, task text) is rendered as plain text or through a minimal Markdown renderer that builds React elements and only allows `http(s)` and `mailto` links — no raw HTML.
- **Local data** lives in the browser's IndexedDB for the signed-in account. Anyone with access to the unlocked device and browser profile can read it; use "remove offline copy" when signing out on shared computers.
- The service worker caches only static app files, never API responses or personal data.

## Supported versions

Security fixes are made on the `main` branch.

## Dependencies

`npm audit --omit=dev` reports no known vulnerabilities in runtime dependencies. Remaining advisories are in development-only tooling (`firebase-tools`) and do not ship to users.
