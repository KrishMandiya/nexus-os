# Firebase setup

NEXUS OS uses **Firebase Authentication** (sign-in) and **Cloud Firestore** (sync). Both have a free tier that comfortably covers personal use. Everything below happens in your own Firebase project — no credentials are shared with anyone.

> You can skip all of this and run in local-only mode (no `.env.local`), or develop against the local emulators with `npm run emulators` + `npm run dev:emulator`.

## 1. Create a project

1. Go to <https://console.firebase.google.com> and click **Add project**.
2. Give it a name (e.g. `nexus-os`). Google Analytics is not needed — you can turn it off.

## 2. Register a web app and copy its config

1. In the project, open **Project settings** (gear icon) → **General** → **Your apps** → click the **Web** (`</>`) icon.
2. Name it (e.g. `nexus-web`). You do not need Firebase Hosting here (you can add it later).
3. Firebase shows a `firebaseConfig` object. Copy the values into `.env.local` in the repository root:

```bash
cp .env.example .env.local
```

```ini
VITE_FIREBASE_API_KEY=...            # apiKey
VITE_FIREBASE_AUTH_DOMAIN=...        # authDomain
VITE_FIREBASE_PROJECT_ID=...         # projectId
VITE_FIREBASE_STORAGE_BUCKET=...     # storageBucket
VITE_FIREBASE_MESSAGING_SENDER_ID=...# messagingSenderId
VITE_FIREBASE_APP_ID=...             # appId
```

These values are **not secrets** — they end up in every built page and only identify your project. Protection comes from Authentication plus the security rules (step 5). Never put a service-account JSON or Admin SDK key in any `VITE_` variable or anywhere in this repository. `.env.local` is git-ignored.

## 3. Enable Authentication

1. **Build → Authentication → Get started**.
2. **Sign-in method → Email/Password → Enable** (leave "Email link" off). Save. (Or, after step 5's `firebase use`, run `npx firebase deploy --only auth`: `firebase.json` turns on Email/Password for you.)
3. *(Optional)* **Google** → Enable, choose a support email, save. Then set `VITE_ENABLE_GOOGLE_SIGN_IN=true` in `.env.local`.
4. **Settings → Authorized domains**: `localhost` is there by default. Add the domain you deploy to (e.g. `your-project.web.app` is added automatically when you use Firebase Hosting).
5. *(Recommended)* **Settings → Password policy**: require at least 8 characters with letters and numbers (the app already enforces this on sign-up).

## 4. Create the Firestore database

1. **Build → Firestore Database → Create database**.
2. Choose a location close to you (it cannot be changed later).
3. Start in **production mode** (everything denied). The next step installs the real rules.

## 5. Deploy the security rules

The rules in [`firestore.rules`](../firestore.rules) restrict every document under `users/{uid}` to that signed-in user, validate field types and sizes, and refuse stale writes. Deploy them with the Firebase CLI (installed as a dev dependency):

```bash
npx firebase login
npx firebase use --add          # pick your project, alias it e.g. "default"
npx firebase deploy --only firestore:rules,firestore:indexes
```

You can also paste the file into **Firestore → Rules** in the console and click **Publish**.

No composite indexes are required (`firestore.indexes.json` is empty on purpose); the sync queries use automatic single-field indexes.

## 6. Run it

```bash
npm run dev
```

Create an account on the sign-in screen. Sign in with the same account on another device (or another browser) and your data appears there.

## 7. Deploy the app (optional)

```bash
npm run build
npx firebase deploy --only hosting
```

`firebase.json` serves `dist/` as a single-page app with security headers (Content-Security-Policy, X-Frame-Options, etc.) and correct caching for `sw.js` and hashed assets. If you add other Firebase products or third-party scripts, extend the CSP in `firebase.json`.

## 8. App Check (recommended)

App Check makes Auth and Firestore accept requests only from your real app, so a script copying the public config cannot burn your quota.

1. Create a **reCAPTCHA v3** key at <https://www.google.com/recaptcha/admin/create>. Add the domains the app runs on: `localhost`, `<project-id>.web.app`, `<project-id>.firebaseapp.com` and any custom domain. You get a **site key** (public) and a **secret key** (private).
2. Firebase console → App Check → Apps → your web app → **Register** → reCAPTCHA → paste the **secret key** → Save. The secret key goes nowhere else.
3. Put the **site key** in `.env.local` as `VITE_APPCHECK_RECAPTCHA_SITE_KEY`, restart `npm run dev`, rebuild and redeploy.
4. Use the app for a day, then open App Check → APIs. When almost all requests for Authentication and Cloud Firestore show as **verified**, click **Enforce** on both. Enforcing before the app sends tokens locks every user out.

If reCAPTCHA cannot run (for example a strict ad blocker on localhost), register a debug token under App Check → Apps → ⋮ → Manage debug tokens and set `VITE_APPCHECK_DEBUG_TOKEN` in `.env.local`. It is only used in development builds.

## Verifying the rules

```bash
npm run test:rules
```

runs 15 tests against the Firestore emulator (requires Java 21+): unauthenticated access, cross-user reads/writes/deletes, collection-group queries, stale writes, tombstones and per-collection validation must all be refused.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Sign-in screen never appears; app says "This device only" | `.env.local` missing or incomplete — all of API key, auth domain, project ID and app ID are required. Restart `npm run dev` after editing it. |
| `auth/operation-not-allowed` | Email/Password (or Google) is not enabled in Authentication → Sign-in method. |
| `auth/unauthorized-domain` | Add your domain under Authentication → Settings → Authorized domains. |
| Sync status shows "The cloud refused access to your data" | The rules were not deployed, or an older rules version is live. Re-run `npx firebase deploy --only firestore:rules`. |
| Changes stay "waiting" | You are offline or Firestore is unreachable; they upload automatically when the connection returns. Settings → Sync shows details and any rejected records. |
