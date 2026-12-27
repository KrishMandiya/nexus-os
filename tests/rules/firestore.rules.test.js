import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import { deleteDoc, doc, getDoc, getDocs, collection, serverTimestamp, setDoc, query, collectionGroup } from 'firebase/firestore'

/**
 * Security-rules tests against the Firestore emulator.
 * Covers ownership, unauthenticated access, cross-user isolation, the
 * stale-write guard, tombstones and per-collection validation.
 */

let env
const ALICE = 'alice-uid'
const BOB = 'bob-uid'

const now = () => Date.now()
const record = (fields) => ({ deleted: false, updatedAt: now(), serverUpdatedAt: serverTimestamp(), createdAt: now(), ...fields })

const task = (id = 't1', over = {}) => record({ id, title: 'Write report', status: 'active', priority: 'medium', notes: '', category: '', tags: [], due: null, dueTime: null, estimateMinutes: 30, recurrence: null, doneDates: [], parentId: null, subtaskIds: [], goalId: null, postponeCount: 0, postponedFrom: null, completedAt: null, ...over })

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nexus-os',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  })
})

afterAll(async () => {
  await env?.cleanup()
})

beforeEach(async () => {
  await env.clearFirestore()
})

const as = (uid) => env.authenticatedContext(uid).firestore()
const anon = () => env.unauthenticatedContext().firestore()

describe('ownership and isolation', () => {
  it('an owner can create, read and tombstone their own records', async () => {
    const db = as(ALICE)
    const ref = doc(db, 'users', ALICE, 'tasks', 't1')
    await assertSucceeds(setDoc(ref, task()))
    await assertSucceeds(getDoc(ref))
    await assertSucceeds(getDocs(collection(db, 'users', ALICE, 'tasks')))
    await assertSucceeds(setDoc(ref, { id: 't1', deleted: true, updatedAt: now() + 5, serverUpdatedAt: serverTimestamp() }))
  })

  it('unauthenticated users can read or write nothing', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users', ALICE, 'tasks', 't1'), { id: 't1', title: 'x' })
    })
    const db = anon()
    await assertFails(getDoc(doc(db, 'users', ALICE, 'tasks', 't1')))
    await assertFails(getDocs(collection(db, 'users', ALICE, 'tasks')))
    await assertFails(setDoc(doc(db, 'users', ALICE, 'tasks', 't2'), task('t2')))
    await assertFails(getDoc(doc(db, 'users', ALICE)))
  })

  it('one user cannot read, modify or delete another user\'s records', async () => {
    await assertSucceeds(setDoc(doc(as(ALICE), 'users', ALICE, 'journal', '2026-11-28'), record({ id: '2026-11-28', date: '2026-11-28', title: 'Private', content: 'secret', mood: 'good', tags: [], category: '', prompts: {} })))
    const bob = as(BOB)
    await assertFails(getDoc(doc(bob, 'users', ALICE, 'journal', '2026-11-28')))
    await assertFails(getDocs(collection(bob, 'users', ALICE, 'journal')))
    await assertFails(setDoc(doc(bob, 'users', ALICE, 'journal', '2026-11-28'), record({ id: '2026-11-28', date: '2026-11-28', content: 'hacked' })))
    await assertFails(deleteDoc(doc(bob, 'users', ALICE, 'journal', '2026-11-28')))
    await assertFails(setDoc(doc(bob, 'users', ALICE, 'tasks', 'new'), task('new')))
  })

  it('collection-group queries across users are refused', async () => {
    await assertFails(getDocs(query(collectionGroup(as(ALICE), 'tasks'))))
  })

  it('unknown collections and top-level documents are closed', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'users', ALICE, 'secrets', 'x'), record({ id: 'x' })))
    await assertFails(getDoc(doc(as(ALICE), 'users', ALICE, 'secrets', 'x')))
    await assertFails(setDoc(doc(as(ALICE), 'public', 'x'), { a: 1 }))
    await assertFails(getDocs(collection(as(ALICE), 'users')))
  })
})

describe('profile document', () => {
  it('owner can create a profile with only the allowed fields', async () => {
    const ref = doc(as(ALICE), 'users', ALICE)
    await assertFails(setDoc(ref, { schemaVersion: 1, createdAt: serverTimestamp(), role: 'admin' }))
    await assertSucceeds(setDoc(ref, { schemaVersion: 1, createdAt: serverTimestamp() }))
    await assertFails(setDoc(doc(as(BOB), 'users', ALICE), { schemaVersion: 1, createdAt: serverTimestamp() }))
  })
})

describe('conflict guard', () => {
  it('refuses an update older than the stored version', async () => {
    const db = as(ALICE)
    const ref = doc(db, 'users', ALICE, 'tasks', 't1')
    const t = now()
    await assertSucceeds(setDoc(ref, task('t1', { updatedAt: t })))
    await assertFails(setDoc(ref, task('t1', { title: 'stale', updatedAt: t - 1000 })))
    await assertSucceeds(setDoc(ref, task('t1', { title: 'newer', updatedAt: t + 1 })))
    await assertSucceeds(setDoc(ref, task('t1', { title: 'same version echo', updatedAt: t + 1 })))
  })

  it('requires the server timestamp and a sane updatedAt', async () => {
    const ref = doc(as(ALICE), 'users', ALICE, 'tasks', 't1')
    await assertFails(setDoc(ref, { ...task(), serverUpdatedAt: new Date() }))
    await assertFails(setDoc(ref, task('t1', { updatedAt: now() + 3 * 86400000 })))
    await assertFails(setDoc(ref, task('t1', { updatedAt: 'yesterday' })))
  })

  it('the document id must match the record id', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'users', ALICE, 'tasks', 't1'), task('other')))
  })

  it('tombstones may only carry bookkeeping fields', async () => {
    const ref = doc(as(ALICE), 'users', ALICE, 'tasks', 't1')
    await assertFails(setDoc(ref, { id: 't1', deleted: true, updatedAt: now(), serverUpdatedAt: serverTimestamp(), title: 'leak' }))
  })
})

describe('validation', () => {
  const write = (col, id, data) => setDoc(doc(as(ALICE), 'users', ALICE, col, id), data)

  it('tasks need a title, valid status and known fields only', async () => {
    await assertFails(write('tasks', 't1', task('t1', { title: '' })))
    await assertFails(write('tasks', 't1', task('t1', { status: 'deleted' })))
    await assertFails(write('tasks', 't1', task('t1', { due: '28/11/2026' })))
    await assertFails(write('tasks', 't1', task('t1', { isAdmin: true })))
    await assertFails(write('tasks', 't1', task('t1', { notes: 'x'.repeat(20001) })))
    await assertSucceeds(write('tasks', 't1', task('t1', { due: '2026-11-28', dueTime: '09:30' })))
  })

  it('habit logs must use the deterministic id', async () => {
    const good = record({ id: 'h1_2026-11-28', habitId: 'h1', date: '2026-11-28', count: 1, note: '' })
    await assertSucceeds(write('habitLogs', 'h1_2026-11-28', good))
    await assertFails(write('habitLogs', 'random', { ...good, id: 'random' }))
    await assertFails(write('habitLogs', 'h1_2026-11-29', { ...good, id: 'h1_2026-11-29', date: '2026-11-29', count: 0 }))
  })

  it('journal entries are keyed by date', async () => {
    const entry = record({ id: '2026-11-28', date: '2026-11-28', title: '', content: 'Today…', mood: 'good', tags: [], category: '', prompts: { wentWell: 'x' } })
    await assertSucceeds(write('journal', '2026-11-28', entry))
    await assertFails(write('journal', 'abc', { ...entry, id: 'abc' }))
    await assertFails(write('journal', '2026-11-27', { ...entry, id: '2026-11-27' })) // date mismatch
    await assertFails(write('journal', '2026-11-26', { ...entry, id: '2026-11-26', date: '2026-11-26', mood: 'ecstatic' }))
  })

  it('time blocks must stay within one day', async () => {
    const b = record({ id: 'b1', date: '2026-11-28', startMin: 540, endMin: 600, kind: 'commitment', taskId: null, title: 'Gym', notes: '', repeat: null, exceptDates: [], doneDates: [], done: false })
    await assertSucceeds(write('timeBlocks', 'b1', b))
    await assertFails(write('timeBlocks', 'b2', { ...b, id: 'b2', endMin: 1500 }))
    await assertFails(write('timeBlocks', 'b3', { ...b, id: 'b3', endMin: 500 }))
    await assertSucceeds(write('timeBlocks', 'b4', { ...b, id: 'b4', locked: true }))
    await assertFails(write('timeBlocks', 'b5', { ...b, id: 'b5', locked: 'yes' }))
  })

  it('accepts every collection the app writes', async () => {
    await assertSucceeds(write('settings', 'pomodoroMin', record({ id: 'pomodoroMin', value: 25 })))
    await assertSucceeds(write('focusSessions', 'fs_1', record({ id: 'fs_1', taskId: null, kind: 'focus', startedAt: 1, endedAt: 1501, seconds: 1500 })))
    await assertSucceeds(write('habits', 'h1', record({ id: 'h1', name: 'Read', description: '', category: '', icon: 'book', color: '#6366f1', kind: 'build', schedule: { type: 'days', days: [1, 3] }, dailyTarget: 1, unit: '', startDate: '2026-11-01', status: 'active', pausedRanges: [], archivedAt: null, reminder: { enabled: false, time: '08:00' }, order: 1 })))
    await assertSucceeds(write('goals', 'g1', record({ id: 'g1', title: 'Run a half marathon', description: '', category: 'Health', priority: 'high', horizon: 'long', startDate: '2026-11-01', deadline: '2027-04-01', status: 'active', completedAt: null, progressMode: 'measurable', manualProgress: 0, metric: { start: 5, target: 21, current: 8, unit: 'km' }, color: '#10b981' })))
    await assertSucceeds(write('milestones', 'm1', record({ id: 'm1', goalId: 'g1', title: 'Run 10 km', description: '', deadline: null, done: false, doneAt: null, order: 1 })))
    await assertSucceeds(write('goalLogs', 'l1', record({ id: 'l1', goalId: 'g1', at: 1, kind: 'created', label: 'Run a half marathon' })))
    await assertSucceeds(write('notes', 'n1', record({ id: 'n1', title: 'Idea', body: '# Heading', summary: '', category: 'Ideas', tags: ['x'], source: '', pinned: false, archived: false })))
  })
})
