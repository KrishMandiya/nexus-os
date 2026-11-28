import { initializeApp } from 'firebase/app'
import { browserLocalPersistence, connectAuthEmulator, getAuth, setPersistence } from 'firebase/auth'
import { connectFirestoreEmulator, initializeFirestore, memoryLocalCache } from 'firebase/firestore'

/**
 * Firebase client initialisation.
 *
 * Configuration comes only from Vite environment variables (see .env.example).
 * The web config is not a secret — it identifies the project to Google's
 * servers and ends up in every browser. Data is protected by Firebase
 * Authentication plus the Firestore Security Rules in firestore.rules, never
 * by keeping these values hidden. No Admin SDK credentials belong here.
 *
 * When the variables are missing the app runs in local-only mode: everything
 * works offline on this device and cloud sync is simply unavailable.
 */

const env = import.meta.env

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
}

export const firebaseEnabled = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId)
export const googleSignInEnabled = firebaseEnabled && env.VITE_ENABLE_GOOGLE_SIGN_IN === 'true'
export const usingEmulators = firebaseEnabled && env.VITE_USE_FIREBASE_EMULATORS === 'true'

let app = null
let auth = null
let firestore = null

if (firebaseEnabled) {
  app = initializeApp(config)
  auth = getAuth(app)
  // Keep the session across reloads and browser restarts on this device.
  setPersistence(auth, browserLocalPersistence).catch((err) => {
    console.warn('[nexus] Could not enable persistent sign-in:', err?.code || err?.message)
  })
  // Dexie is the offline store, so Firestore only needs an in-memory cache.
  // Avoids keeping a second copy of private data (journal, notes) on disk.
  firestore = initializeFirestore(app, {
    localCache: memoryLocalCache(),
    ignoreUndefinedProperties: true,
  })
  if (usingEmulators) {
    const host = env.VITE_EMULATOR_HOST || '127.0.0.1'
    connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true })
    connectFirestoreEmulator(firestore, host, 8080)
  }
}

export { app, auth, firestore }
