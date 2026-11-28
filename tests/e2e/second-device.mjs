/**
 * Simulates a second device (e.g. a phone) signed in to the same account,
 * against the local emulators. Used for manual cross-device sync checks:
 *
 *   node tests/e2e/second-device.mjs list
 *   node tests/e2e/second-device.mjs rename "<task title>" "<new title>"
 *   node tests/e2e/second-device.mjs create "<task title>"
 *   node tests/e2e/second-device.mjs delete "<task title>"
 *   node tests/e2e/second-device.mjs stale "<task title>"   (tries an older write; must be refused)
 *   node tests/e2e/second-device.mjs spy                     (tries to read another user's data; must be refused)
 *
 * Writes use the same document envelope as the app's sync engine.
 */
import { readFileSync } from 'node:fs'
import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import { collection, connectFirestoreEmulator, doc, getDocs, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore'
import { randomUUID } from 'node:crypto'

const accounts = JSON.parse(readFileSync(new URL('./emulator-accounts.json', import.meta.url), 'utf8'))
const app = initializeApp({ apiKey: 'demo-api-key', projectId: 'demo-nexus-os', authDomain: 'demo-nexus-os.firebaseapp.com', appId: 'demo-app-id' })
const auth = getAuth(app)
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
const db = getFirestore(app)
connectFirestoreEmulator(db, '127.0.0.1', 8080)

const [cmd, a, b] = process.argv.slice(2)

async function signIn(account) {
  try {
    return (await signInWithEmailAndPassword(auth, account.email, account.password)).user
  } catch {
    return (await createUserWithEmailAndPassword(auth, account.email, account.password)).user
  }
}

const user = await signIn(cmd === 'spy' ? accounts.secondary : accounts.primary)
const tasksCol = (uid) => collection(db, 'users', uid, 'tasks')
const live = async (uid) => (await getDocs(tasksCol(uid))).docs.map((d) => d.data()).filter((t) => !t.deleted)
const find = async (title) => {
  const t = (await live(user.uid)).find((x) => x.title === title)
  if (!t) throw new Error(`No task titled "${title}"`)
  return t
}
const write = (t) => setDoc(doc(tasksCol(user.uid), t.id), { ...t, serverUpdatedAt: serverTimestamp() })

try {
  if (cmd === 'list') {
    console.log(JSON.stringify((await live(user.uid)).map((t) => ({ title: t.title, status: t.status, priority: t.priority })), null, 1))
  } else if (cmd === 'rename') {
    const t = await find(a)
    await write({ ...t, title: b, updatedAt: Math.max(Date.now(), t.updatedAt + 1) })
    console.log('renamed')
  } else if (cmd === 'create') {
    const now = Date.now()
    await write({ id: randomUUID(), title: a, notes: '', status: 'active', priority: 'medium', category: 'Phone', tags: [], due: null, dueTime: null, estimateMinutes: 20, recurrence: null, doneDates: [], parentId: null, subtaskIds: [], goalId: null, postponeCount: 0, postponedFrom: null, completedAt: null, createdAt: now, updatedAt: now, deleted: false })
    console.log('created')
  } else if (cmd === 'delete') {
    const t = await find(a)
    await setDoc(doc(tasksCol(user.uid), t.id), { id: t.id, deleted: true, updatedAt: Math.max(Date.now(), t.updatedAt + 1), serverUpdatedAt: serverTimestamp() })
    console.log('deleted')
  } else if (cmd === 'stale') {
    const t = await find(a)
    try {
      await write({ ...t, title: 'STALE OVERWRITE', updatedAt: t.updatedAt - 60000 })
      console.log('UNEXPECTED: stale write accepted')
      process.exitCode = 1
    } catch (err) {
      console.log(`refused as expected: ${err.code}`)
    }
  } else if (cmd === 'spy') {
    const victim = process.argv[3]
    try {
      await getDocs(tasksCol(victim))
      console.log('UNEXPECTED: read another user\'s tasks')
      process.exitCode = 1
    } catch (err) {
      console.log(`refused as expected: ${err.code}`)
    }
  } else {
    console.log('unknown command')
  }
} finally {
  process.exit()
}
