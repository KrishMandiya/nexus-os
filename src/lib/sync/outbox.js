/**
 * Outbox middleware (Dexie DBCore).
 *
 * Every write the app makes to a synced table is intercepted here, inside the
 * same IndexedDB transaction, and:
 *   1. `updatedAt` is stamped monotonically: max(now, previous.updatedAt + 1).
 *      A device whose clock runs behind can therefore never produce an edit
 *      that looks older than the version it replaced. `createdAt` is kept.
 *   2. an `_outbox` entry `{ key: "<table>/<id>", op, updatedAt }` is written.
 *      Entries are keyed per record, so ten quick edits collapse into one push.
 *
 * Because the outbox write is part of the same transaction, a change can never
 * be committed locally without also being queued for the cloud (or vice
 * versa), even if the tab is closed mid-write.
 *
 * Writes performed by the sync engine itself (applying cloud data) are marked
 * with `markRemote(tx)` and pass straight through.
 */

const REMOTE_FLAG = '__nexusRemote'

/** Marks a Dexie transaction as applying remote data (no stamping, no outbox). */
export function markRemote(tx) {
  if (tx?.idbtrans) tx.idbtrans[REMOTE_FLAG] = true
}

function isRemote(trans) {
  return Boolean(trans && trans[REMOTE_FLAG])
}

export function installOutbox(db, syncedTables, { queue = true } = {}) {
  db.use({
    stack: 'dbcore',
    name: 'nexus-outbox',
    create(down) {
      return {
        ...down,
        transaction(stores, mode, options) {
          // Any read-write transaction on a synced table must also cover the
          // outbox so the queue entry commits atomically with the change.
          const touchesSynced = mode === 'readwrite' && stores.some((s) => syncedTables.has(s))
          const scope = touchesSynced && !stores.includes('_outbox') ? [...stores, '_outbox'] : stores
          return down.transaction(scope, mode, options)
        },
        table(name) {
          const table = down.table(name)
          if (!syncedTables.has(name)) return table
          const outbox = down.table('_outbox')

          // Local-only databases still get timestamps but never queue uploads.
          const enqueue = (trans, entries) =>
            queue && entries.length ? outbox.mutate({ type: 'put', trans, values: entries }) : Promise.resolve()

          return {
            ...table,
            async mutate(req) {
              if (isRemote(req.trans)) return table.mutate(req)
              const now = Date.now()

              if (req.type === 'add' || req.type === 'put') {
                const keys = req.values.map((v) => v.id)
                if (keys.some((k) => typeof k !== 'string' || !k)) {
                  throw new Error(`[nexus] Records in "${name}" need a string id before they are saved.`)
                }
                const previous = await table.getMany({ trans: req.trans, keys })
                const values = req.values.map((v, i) => {
                  const prev = previous[i]
                  return {
                    ...v,
                    createdAt: prev?.createdAt ?? v.createdAt ?? now,
                    updatedAt: Math.max(now, (prev?.updatedAt || 0) + 1),
                  }
                })
                const result = await table.mutate({ ...req, values })
                await enqueue(
                  req.trans,
                  values.map((v) => ({ key: `${name}/${v.id}`, table: name, id: v.id, op: 'put', updatedAt: v.updatedAt })),
                )
                return result
              }

              if (req.type === 'delete' || req.type === 'deleteRange') {
                let keys = req.keys
                if (req.type === 'deleteRange') {
                  const res = await table.query({
                    trans: req.trans,
                    values: false,
                    query: { index: table.schema.primaryKey, range: req.range },
                  })
                  keys = res.result
                }
                const previous = keys.length ? await table.getMany({ trans: req.trans, keys }) : []
                const result = await table.mutate(req)
                await enqueue(
                  req.trans,
                  keys.map((id, i) => ({
                    key: `${name}/${id}`,
                    table: name,
                    id,
                    op: 'delete',
                    updatedAt: Math.max(now, (previous[i]?.updatedAt || 0) + 1),
                  })),
                )
                return result
              }

              return table.mutate(req)
            },
          }
        },
      }
    },
  })
}
