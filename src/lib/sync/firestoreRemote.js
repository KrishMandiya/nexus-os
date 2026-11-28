import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore'
import { SCHEMA_VERSION } from '../db.js'

/**
 * Firestore implementation of the sync engine's remote adapter.
 *
 * Layout:  users/{uid}                    profile { schemaVersion, createdAt }
 *          users/{uid}/{table}/{recordId} one document per local record
 *
 * Every document carries `updatedAt` (client, monotonic per record — used for
 * conflict resolution) and `serverUpdatedAt` (server commit time — used only
 * as the incremental-pull cursor, so clock skew between devices can never make
 * a change invisible to another device).
 */

/** Cursor <-> Timestamp: microseconds since epoch fit exactly in a double. */
const toCursor = (ts) => (ts ? ts.seconds * 1e6 + Math.floor(ts.nanoseconds / 1000) : 0)
const fromCursor = (c) => new Timestamp(Math.floor(c / 1e6), Math.round((c % 1e6) * 1000))

export function createFirestoreRemote(firestore, uid) {
  const col = (table) => collection(firestore, 'users', uid, table)

  return {
    async ensureProfile() {
      const ref = doc(firestore, 'users', uid)
      const snap = await getDoc(ref)
      if (!snap.exists()) await setDoc(ref, { schemaVersion: SCHEMA_VERSION, createdAt: serverTimestamp() })
    },

    async setRecord(table, id, data) {
      // Full overwrite (not merge) so fields removed locally disappear remotely.
      await setDoc(doc(col(table), id), { ...data, serverUpdatedAt: serverTimestamp() })
    },

    async getRecord(table, id) {
      const snap = await getDoc(doc(col(table), id))
      return snap.exists() ? snap.data() : null
    },

    subscribe(table, cursor, onDocs, onError) {
      // >= rather than > : re-reading the boundary document is one cheap read
      // and avoids ever skipping a write that shares the cursor's timestamp.
      const q = cursor
        ? query(col(table), where('serverUpdatedAt', '>=', fromCursor(cursor)), orderBy('serverUpdatedAt'))
        : query(col(table), orderBy('serverUpdatedAt'))
      return onSnapshot(
        q,
        (snapshot) => {
          const docs = []
          for (const change of snapshot.docChanges()) {
            if (change.type === 'removed') continue // hard deletes only happen on account deletion
            if (change.doc.metadata.hasPendingWrites) continue // local echo; the server version follows
            const data = change.doc.data()
            docs.push({ ...data, _cursor: toCursor(data.serverUpdatedAt) })
          }
          onDocs(docs, { fromCache: snapshot.metadata.fromCache })
        },
        onError,
      )
    },
  }
}
