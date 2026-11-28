import { collection, deleteDoc, doc, getDocs, limit, query, writeBatch } from 'firebase/firestore'
import { SYNCED_TABLES } from '../db.js'

/**
 * Permanently deletes every Firestore document that belongs to `uid`
 * (users/{uid}/** and users/{uid}). Used by "Delete account". Runs in pages of
 * 400 documents to stay under Firestore's 500-writes-per-batch limit.
 */
export async function deleteCloudData(firestore, uid, onProgress = () => {}) {
  let deleted = 0
  for (const table of SYNCED_TABLES) {
    for (;;) {
      const snap = await getDocs(query(collection(firestore, 'users', uid, table), limit(400)))
      if (snap.empty) break
      const batch = writeBatch(firestore)
      snap.docs.forEach((d) => batch.delete(d.ref))
      await batch.commit()
      deleted += snap.size
      onProgress(deleted)
    }
  }
  await deleteDoc(doc(firestore, 'users', uid))
  return deleted
}
