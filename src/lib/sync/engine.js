import { liveQuery } from 'dexie'
import { markRemote } from './outbox.js'
import { uid } from '../utils.js'

/**
 * Sync engine — keeps one account's local Dexie database and its Firestore
 * data in step. See docs/SYNC.md for the full design.
 *
 *  push:  _outbox entries -> remote.setRecord()   (one doc per record)
 *  pull:  remote.subscribe() per table, ordered by server commit time,
 *         resumed from a per-table cursor stored in _meta.
 *
 * Conflict rule: last writer wins on `updatedAt`, which the outbox stamps
 * monotonically. The Firestore rules refuse a write whose updatedAt is older
 * than the stored one, so a stale device cannot overwrite newer data even if
 * this client misbehaves. When a newer cloud version replaces a local edit
 * that had not been pushed yet, the local version is saved to `_conflicts`
 * so it can be restored.
 *
 * The engine knows nothing about Firestore; it receives a `remote` adapter:
 *   setRecord(table, id, data)            -> Promise (rejects with {code})
 *   getRecord(table, id)                  -> Promise<data | null>
 *   subscribe(table, cursor, onDocs, onError) -> unsubscribe
 *        onDocs(docs, { fromCache }) where each doc has a numeric `_cursor`
 *   ensureProfile()                       -> Promise
 */

/** Tables whose losing local versions are worth keeping for manual recovery. */
const CONFLICT_TABLES = new Set(['tasks', 'timeBlocks', 'habits', 'goals', 'milestones', 'notes', 'journal'])

const TRANSIENT_RETRY_MS = [2000, 5000, 10000, 30000, 60000]
const PUSH_TIMEOUT_MS = 20000
const PUSH_CONCURRENCY = 6

/** Content comparison that ignores bookkeeping fields. */
export function sameContent(a, b) {
  const strip = (o) => {
    const { updatedAt: _u, serverUpdatedAt: _s, deleted: _d, ...rest } = o || {}
    return rest
  }
  return stableStringify(strip(a)) === stableStringify(strip(b))
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

function withTimeout(promise, ms) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('Timed out talking to the server.'), { code: 'deadline-exceeded' })), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

export function createSyncEngine({ db, remote, tables, onConflict = () => {}, logger = console }) {
  let running = false
  let unsubscribers = []
  let outboxSub = null
  let pushing = false
  let pushAgain = false
  let retryTimer = null
  let retryIndex = 0
  let debounceTimer = null
  const readyTables = new Set()
  let resolveInitial
  const initialPull = new Promise((r) => {
    resolveInitial = r
  })

  const statusListeners = new Set()
  let status = {
    state: 'idle', // 'idle' | 'syncing' | 'synced' | 'offline' | 'error'
    pending: 0,
    failed: 0,
    lastSyncedAt: null,
    error: null,
    initialPullDone: false,
  }

  const setStatus = (patch) => {
    status = { ...status, ...patch }
    for (const fn of statusListeners) fn(status)
  }

  const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)

  /* ------------------------------------------------------------------ */
  /* Apply cloud data locally                                           */
  /* ------------------------------------------------------------------ */

  async function applyRemote(table, docs) {
    if (!docs.length) return
    const conflicts = []
    await db.transaction('rw', db.table(table), db._outbox, db._conflicts, async (tx) => {
      markRemote(tx)
      const t = db.table(table)
      for (const doc of docs) {
        const { serverUpdatedAt: _s, _cursor: _c, deleted, ...data } = doc
        if (!data.id || typeof data.updatedAt !== 'number') continue
        const local = await t.get(data.id)
        const pending = await db._outbox.get(`${table}/${data.id}`)

        if (pending) {
          // Our unpushed change is newer: keep it, it will be pushed.
          if (pending.updatedAt > data.updatedAt) continue
          // Cloud version wins. Keep the local edit if it actually differs.
          const differs = local && (deleted || !sameContent(local, data))
          if (differs && pending.op === 'put' && CONFLICT_TABLES.has(table)) {
            const copy = { id: uid(), table, recordId: data.id, local, remoteDeleted: Boolean(deleted), at: Date.now() }
            await db._conflicts.put(copy)
            conflicts.push(copy)
          }
          await db._outbox.delete(pending.key)
        } else if (local && local.updatedAt >= data.updatedAt) {
          continue // echo of our own write, or an older version
        }

        if (deleted) await t.delete(data.id)
        else await t.put(data)
      }
    })
    for (const c of conflicts) {
      try {
        onConflict(c)
      } catch (err) {
        logger.warn('[nexus-sync] conflict listener failed', err)
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Pull                                                               */
  /* ------------------------------------------------------------------ */

  async function readCursor(table) {
    const row = await db._meta.get(`cursor/${table}`)
    return row ? row.value : 0
  }

  function subscribeTable(table) {
    let cursorPromise = readCursor(table)
    let chain = Promise.resolve()
    const handle = (docs, meta) => {
      // Serialise per table so cursor updates never go backwards.
      chain = chain.then(async () => {
        if (!running) return
        try {
          if (docs.length) {
            await applyRemote(table, docs)
            const max = docs.reduce((m, d) => Math.max(m, d._cursor || 0), 0)
            const current = await readCursor(table)
            if (max > current) await db._meta.put({ key: `cursor/${table}`, value: max })
          }
          if (!meta?.fromCache && !readyTables.has(table)) {
            readyTables.add(table)
            if (readyTables.size === tables.length) {
              setStatus({ initialPullDone: true, lastSyncedAt: Date.now() })
              resolveInitial(true)
            }
          }
          if (status.state !== 'error') updateSettledState()
        } catch (err) {
          logger.error(`[nexus-sync] could not apply cloud changes for ${table}:`, err)
          setStatus({ state: 'error', error: 'Could not save data received from the cloud on this device.' })
        }
      })
    }
    const onError = (err) => {
      logger.error(`[nexus-sync] listener for ${table} failed:`, err?.code || err)
      setStatus({
        state: err?.code === 'permission-denied' ? 'error' : 'offline',
        error: err?.code === 'permission-denied' ? 'The cloud refused access to your data. Try signing in again.' : null,
      })
    }
    return cursorPromise.then((cursor) => (running ? remote.subscribe(table, cursor, handle, onError) : () => {}))
  }

  /* ------------------------------------------------------------------ */
  /* Push                                                               */
  /* ------------------------------------------------------------------ */

  async function removeEntryIfUnchanged(entry) {
    await db.transaction('rw', db._outbox, async () => {
      const current = await db._outbox.get(entry.key)
      if (current && current.updatedAt === entry.updatedAt && current.op === entry.op) await db._outbox.delete(entry.key)
    })
  }

  async function pushEntry(entry) {
    let payload
    if (entry.op === 'put') {
      const record = await db.table(entry.table).get(entry.id)
      if (!record) {
        await removeEntryIfUnchanged(entry)
        return
      }
      if (record.updatedAt !== entry.updatedAt) return // a newer local write re-queued it
      payload = { ...record, deleted: false }
    } else {
      payload = { id: entry.id, deleted: true, updatedAt: entry.updatedAt }
    }

    try {
      await withTimeout(remote.setRecord(entry.table, entry.id, payload), PUSH_TIMEOUT_MS)
    } catch (err) {
      if (err?.code === 'permission-denied' || err?.code === 'invalid-argument') {
        // Either the cloud already has a newer version (rules reject stale
        // writes) or the record failed validation.
        let cloud = null
        try {
          cloud = await remote.getRecord(entry.table, entry.id)
        } catch {
          /* fall through: treat as validation failure */
        }
        if (cloud && cloud.updatedAt >= payload.updatedAt) {
          await applyRemote(entry.table, [cloud])
          return
        }
        await db._outbox.update(entry.key, { failed: true, error: err.message || err.code, failedAt: Date.now() })
        logger.warn(`[nexus-sync] ${entry.table}/${entry.id} was rejected by the server (${err.code}).`)
        return
      }
      throw err
    }
    await removeEntryIfUnchanged(entry)
  }

  async function pushPending() {
    if (!running) return
    if (pushing) {
      pushAgain = true
      return
    }
    if (!online()) {
      setStatus({ state: 'offline' })
      await refreshCounts()
      return
    }
    pushing = true
    clearTimeout(retryTimer)
    try {
      do {
        pushAgain = false
        const entries = (await db._outbox.orderBy('updatedAt').toArray()).filter((e) => !e.failed)
        if (entries.length) setStatus({ state: 'syncing' })
        for (let i = 0; i < entries.length && running; i += PUSH_CONCURRENCY) {
          await Promise.all(entries.slice(i, i + PUSH_CONCURRENCY).map(pushEntry))
        }
      } while (pushAgain && running)
      retryIndex = 0
      if (running) setStatus({ error: null, lastSyncedAt: Date.now() })
    } catch (err) {
      const delay = TRANSIENT_RETRY_MS[Math.min(retryIndex, TRANSIENT_RETRY_MS.length - 1)]
      retryIndex += 1
      logger.warn(`[nexus-sync] push failed (${err?.code || err?.message}); retrying in ${delay / 1000}s`)
      setStatus({ state: online() ? 'error' : 'offline', error: online() ? 'Some changes could not be uploaded yet. Retrying…' : null })
      if (running) retryTimer = setTimeout(pushPending, delay)
    } finally {
      pushing = false
      if (running) await refreshCounts()
    }
  }

  function schedulePush(delay = 250) {
    clearTimeout(debounceTimer)
    debounceTimer = setTimeout(pushPending, delay)
  }

  async function refreshCounts() {
    const all = await db._outbox.toArray()
    const failed = all.filter((e) => e.failed).length
    setStatus({ pending: all.length - failed, failed })
    updateSettledState()
  }

  function updateSettledState() {
    if (!online()) return setStatus({ state: 'offline' })
    if (pushing || status.pending > 0) return setStatus({ state: 'syncing' })
    if (status.error && retryTimer) return undefined
    return setStatus({ state: 'synced', error: null })
  }

  /* ------------------------------------------------------------------ */
  /* Lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  const onOnline = () => {
    retryIndex = 0
    schedulePush(0)
    updateSettledState()
  }
  const onOffline = () => setStatus({ state: 'offline' })

  async function start({ initialTimeoutMs = 10000 } = {}) {
    if (running) return
    running = true
    setStatus({ state: online() ? 'syncing' : 'offline' })
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('online', onOnline)
      window.addEventListener('offline', onOffline)
    }
    try {
      await remote.ensureProfile()
    } catch (err) {
      logger.warn('[nexus-sync] could not create the account profile document:', err?.code || err?.message)
    }
    unsubscribers = await Promise.all(tables.map(subscribeTable))
    outboxSub = liveQuery(() => db._outbox.count()).subscribe({
      next: () => schedulePush(),
      error: (err) => logger.error('[nexus-sync] outbox watcher failed', err),
    })
    setTimeout(() => resolveInitial(false), online() ? initialTimeoutMs : 0)
  }

  function stop() {
    running = false
    clearTimeout(retryTimer)
    clearTimeout(debounceTimer)
    outboxSub?.unsubscribe()
    outboxSub = null
    for (const un of unsubscribers) {
      try {
        un()
      } catch {
        /* already closed */
      }
    }
    unsubscribers = []
    if (typeof window !== 'undefined' && window.removeEventListener) {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
    resolveInitial(false)
    setStatus({ state: 'idle' })
  }

  async function retryFailed() {
    const failed = (await db._outbox.toArray()).filter((e) => e.failed)
    await Promise.all(failed.map((e) => db._outbox.update(e.key, { failed: false, error: null })))
    schedulePush(0)
  }

  return {
    start,
    stop,
    flush: () => pushPending(),
    retryFailed,
    applyRemote,
    /** Resolves true once every table has delivered its first server snapshot, false on timeout/offline. */
    waitForInitialPull: () => initialPull,
    getStatus: () => status,
    subscribeStatus(fn) {
      statusListeners.add(fn)
      fn(status)
      return () => statusListeners.delete(fn)
    },
  }
}
