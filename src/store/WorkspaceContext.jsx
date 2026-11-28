import { createContext, useContext, useEffect, useState } from 'react'
import { SYNCED_TABLES, closeDatabase, databaseNameFor, openDatabase } from '../lib/db.js'
import { firestore } from '../lib/firebase.js'
import { setFocusScope } from '../lib/focus.js'
import { createSyncEngine } from '../lib/sync/engine.js'
import { createFirestoreRemote } from '../lib/sync/firestoreRemote.js'

const WorkspaceContext = createContext(null)

const LOCAL_STATUS = { state: 'local', pending: 0, failed: 0, lastSyncedAt: null, error: null, initialPullDone: true }
const STANDBY_STATUS = { state: 'standby', pending: 0, failed: 0, lastSyncedAt: null, error: null, initialPullDone: true }

/** How long a brand-new device waits for its first download before showing the app anyway. */
const FIRST_SYNC_TIMEOUT_MS = 12000

/**
 * Opens the local database for one account (or local-only mode), starts cloud
 * sync and exposes its status. The whole workspace is re-mounted (keyed by
 * account id) when the account changes, so no state leaks between accounts.
 *
 * Only one browser tab per account runs the sync engine (Web Locks leader
 * election). Other tabs read the same IndexedDB and see changes through
 * Dexie's cross-tab live queries.
 */
export function WorkspaceProvider({ accountId, children }) {
  const [phase, setPhase] = useState('opening') // 'opening' | 'first-sync' | 'ready' | 'error'
  const [error, setError] = useState(null)
  const [engine, setEngine] = useState(null)
  const [status, setStatus] = useState(accountId ? STANDBY_STATUS : LOCAL_STATUS)

  useEffect(() => {
    let cancelled = false
    let syncEngine = null
    let releaseLock = null
    let unsubscribeStatus = null
    const db = openDatabase(databaseNameFor(accountId), { queue: Boolean(accountId && firestore) })
    setFocusScope(accountId || 'local')

    const run = async () => {
      try {
        await db.open()
        if (cancelled) return
        if (!accountId || !firestore) {
          setPhase('ready')
          return
        }
        syncEngine = createSyncEngine({
          db,
          remote: createFirestoreRemote(firestore, accountId),
          tables: SYNCED_TABLES,
          onConflict: (c) => window.dispatchEvent(new CustomEvent('nexus:sync-conflict', { detail: c })),
        })
        setEngine(syncEngine)

        const isFirstOpen = (await db._meta.count()) === 0 && (await db.settings.count()) === 0
        if (cancelled) return

        const startEngine = () => {
          if (cancelled) return
          unsubscribeStatus = syncEngine.subscribeStatus((s) => !cancelled && setStatus(s))
          syncEngine.start()
        }
        if (navigator.locks?.request) {
          navigator.locks
            .request(`nexus-sync-${accountId}`, () => {
              if (cancelled) return undefined
              startEngine()
              return new Promise((resolve) => {
                releaseLock = resolve
              })
            })
            .catch((err) => console.warn('[nexus] sync lock unavailable:', err?.message))
        } else {
          startEngine()
        }

        if (isFirstOpen && navigator.onLine !== false) {
          // A new device: wait briefly for the account's data so onboarding and
          // empty states are not shown for an account that already has data.
          setPhase('first-sync')
          await Promise.race([
            syncEngine.waitForInitialPull(),
            new Promise((r) => setTimeout(r, FIRST_SYNC_TIMEOUT_MS)),
          ])
        }
        if (!cancelled) setPhase('ready')
      } catch (err) {
        if (cancelled) return // closed by an unmount (e.g. account switch) — not an error
        console.error('[nexus] could not open the local database:', err)
        {
          setError(err)
          setPhase('error')
        }
      }
    }
    run()

    return () => {
      cancelled = true
      unsubscribeStatus?.()
      syncEngine?.stop()
      releaseLock?.()
      closeDatabase()
    }
  }, [accountId])

  const value = { accountId, phase, error, engine, status }
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider')
  return ctx
}
