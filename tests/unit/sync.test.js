import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SYNCED_TABLES, addTask, deleteTask, setActiveDatabase, updateTask } from '../../src/lib/db.js'
import { installOutbox } from '../../src/lib/sync/outbox.js'
import { createSyncEngine } from '../../src/lib/sync/engine.js'

/** In-memory "Firestore" shared by simulated devices. Enforces the stale-write rule. */
function createFakeCloud() {
  const tables = new Map()
  const subs = new Set()
  let clock = 0
  let offline = false
  const table = (name) => {
    if (!tables.has(name)) tables.set(name, new Map())
    return tables.get(name)
  }
  return {
    tables,
    setOffline(v) {
      offline = v
    },
    remote() {
      return {
        async ensureProfile() {},
        async setRecord(name, id, data) {
          if (offline) throw Object.assign(new Error('offline'), { code: 'unavailable' })
          const existing = table(name).get(id)
          if (existing && data.updatedAt < existing.updatedAt) {
            throw Object.assign(new Error('stale'), { code: 'permission-denied' })
          }
          clock += 1
          const stored = { ...data, _cursor: clock }
          table(name).set(id, stored)
          for (const s of subs) if (s.name === name) queueMicrotask(() => s.onDocs([{ ...stored }], { fromCache: false }))
        },
        async getRecord(name, id) {
          const v = table(name).get(id)
          return v ? { ...v } : null
        },
        subscribe(name, cursor, onDocs) {
          const sub = { name, onDocs }
          subs.add(sub)
          const initial = [...table(name).values()].filter((d) => d._cursor >= cursor).map((d) => ({ ...d }))
          queueMicrotask(() => onDocs(initial, { fromCache: false }))
          return () => subs.delete(sub)
        },
      }
    },
  }
}

const SCHEMA = {
  settings: 'id',
  tasks: 'id, status, due, priority, category, parentId, goalId, createdAt, completedAt',
  timeBlocks: 'id, date, taskId',
  focusSessions: 'id, taskId, kind, startedAt, endedAt',
  habits: 'id, status, createdAt',
  habitLogs: 'id, habitId, date, [habitId+date]',
  goals: 'id, status, deadline, createdAt',
  milestones: 'id, goalId, order',
  goalLogs: 'id, goalId, at',
  notes: 'id, category, archived, pinned, updatedAt, *tags',
  journal: 'id, date, mood, updatedAt, *tags',
  _outbox: 'key, table, updatedAt',
  _meta: 'key',
  _conflicts: 'id, table, recordId, at',
}

let counter = 0
function makeDevice(cloud, conflicts = []) {
  counter += 1
  const db = new Dexie(`device-${counter}-${Date.now()}`)
  db.version(1).stores(SCHEMA)
  installOutbox(db, new Set(SYNCED_TABLES))
  const engine = createSyncEngine({
    db,
    remote: cloud.remote(),
    tables: SYNCED_TABLES,
    onConflict: (c) => conflicts.push(c),
    logger: { warn() {}, error() {}, log() {} },
  })
  return { db, engine }
}

const settle = async (...engines) => {
  for (let i = 0; i < 6; i += 1) {
    for (const e of engines) await e.flush()
    await new Promise((r) => setTimeout(r, 5))
  }
}

/** db.js helpers operate on the module-level `db`; run them against a given device. */
async function onDevice(device, fn) {
  const prev = setActiveDatabase(device.db)
  try {
    return await fn()
  } finally {
    setActiveDatabase(prev)
  }
}

describe('sync engine', () => {
  let cloud
  let a
  let b
  beforeEach(() => {
    cloud = createFakeCloud()
  })
  afterEach(() => {
    a?.engine.stop()
    b?.engine.stop()
  })

  it('propagates create, update and delete between devices', async () => {
    a = makeDevice(cloud)
    b = makeDevice(cloud)
    await a.engine.start()
    await b.engine.start()

    await a.db.tasks.put({ id: 't1', title: 'Laptop task', status: 'active' })
    await settle(a.engine, b.engine)
    expect((await b.db.tasks.get('t1')).title).toBe('Laptop task')

    await b.db.tasks.update('t1', { title: 'Edited on phone' })
    await settle(a.engine, b.engine)
    expect((await a.db.tasks.get('t1')).title).toBe('Edited on phone')

    await a.db.tasks.delete('t1')
    await settle(a.engine, b.engine)
    expect(await b.db.tasks.get('t1')).toBeUndefined()
    expect(cloud.tables.get('tasks').get('t1').deleted).toBe(true)
    expect(await a.db._outbox.count()).toBe(0)
    expect(await b.db._outbox.count()).toBe(0)
  })

  it('delivers existing cloud data to a newly signed-in device (initial sync)', async () => {
    a = makeDevice(cloud)
    await a.engine.start()
    for (let i = 0; i < 25; i += 1) await a.db.tasks.put({ id: `t${i}`, title: `Task ${i}` })
    await settle(a.engine)

    b = makeDevice(cloud)
    await b.engine.start()
    expect(await b.engine.waitForInitialPull()).toBe(true)
    await settle(b.engine)
    expect(await b.db.tasks.count()).toBe(25)
    expect(await b.db._outbox.count()).toBe(0) // pulled data is never re-uploaded
  })

  it('queues offline edits and uploads them after reconnecting', async () => {
    a = makeDevice(cloud)
    b = makeDevice(cloud)
    await a.engine.start()
    await b.engine.start()
    cloud.setOffline(true)
    await a.db.tasks.put({ id: 'off', title: 'Written offline' })
    await a.engine.flush().catch(() => {})
    expect(await a.db._outbox.count()).toBe(1)
    expect(cloud.tables.get('tasks')?.has('off')).toBeFalsy()

    cloud.setOffline(false)
    await settle(a.engine, b.engine)
    expect((await b.db.tasks.get('off')).title).toBe('Written offline')
    expect(await a.db._outbox.count()).toBe(0)
  })

  it('resolves simultaneous edits by newest updatedAt and keeps the losing edit as a conflict copy', async () => {
    const conflicts = []
    a = makeDevice(cloud)
    b = makeDevice(cloud, conflicts)
    await a.engine.start()
    await b.engine.start()
    await a.db.notes.put({ id: 'n1', title: 'Note', body: 'v1' })
    await settle(a.engine, b.engine)

    // Both edit while "offline"; A's edit is later.
    cloud.setOffline(true)
    await b.db.notes.update('n1', { body: 'phone edit' })
    await new Promise((r) => setTimeout(r, 3))
    await a.db.notes.update('n1', { body: 'laptop edit (newer)' })
    cloud.setOffline(false)

    await a.engine.flush()
    await settle(a.engine, b.engine)

    expect((await a.db.notes.get('n1')).body).toBe('laptop edit (newer)')
    expect((await b.db.notes.get('n1')).body).toBe('laptop edit (newer)')
    expect(cloud.tables.get('notes').get('n1').body).toBe('laptop edit (newer)')
    expect(conflicts).toHaveLength(1)
    expect(conflicts[0].local.body).toBe('phone edit')
    expect(await b.db._conflicts.count()).toBe(1)
  })

  it('never lets an older write overwrite a newer cloud version', async () => {
    a = makeDevice(cloud)
    await a.engine.start()
    await a.db.tasks.put({ id: 'x', title: 'local' })
    // Cloud already holds a newer version written by another device.
    const newer = (await a.db.tasks.get('x')).updatedAt + 10_000
    cloud.tables.set('tasks', new Map([['x', { id: 'x', title: 'newer from cloud', updatedAt: newer, deleted: false, _cursor: 999 }]]))
    await settle(a.engine)
    expect((await a.db.tasks.get('x')).title).toBe('newer from cloud')
    expect(cloud.tables.get('tasks').get('x').title).toBe('newer from cloud')
    expect(await a.db._outbox.count()).toBe(0)
  })

  it('does not duplicate habit logs created for the same day on two devices', async () => {
    a = makeDevice(cloud)
    b = makeDevice(cloud)
    await a.engine.start()
    await b.engine.start()
    cloud.setOffline(true)
    await a.db.habitLogs.put({ id: 'h1_2026-11-28', habitId: 'h1', date: '2026-11-28', count: 1 })
    await b.db.habitLogs.put({ id: 'h1_2026-11-28', habitId: 'h1', date: '2026-11-28', count: 1 })
    cloud.setOffline(false)
    await settle(a.engine, b.engine)
    expect(await a.db.habitLogs.count()).toBe(1)
    expect(await b.db.habitLogs.count()).toBe(1)
    expect(cloud.tables.get('habitLogs').size).toBe(1)
  })

  it('marks records the server rejects as failed instead of retrying forever', async () => {
    a = makeDevice(cloud)
    const remote = cloud.remote()
    remote.setRecord = async () => {
      throw Object.assign(new Error('invalid'), { code: 'permission-denied' })
    }
    const engine = createSyncEngine({ db: a.db, remote, tables: ['tasks'], logger: { warn() {}, error() {} } })
    a.engine = engine
    await engine.start()
    await a.db.tasks.put({ id: 'bad', title: 'x' })
    await engine.flush()
    const entry = await a.db._outbox.get('tasks/bad')
    expect(entry.failed).toBe(true)
    expect(engine.getStatus().failed).toBe(1)
  })

  it('works with the db.js task helpers end to end', async () => {
    a = makeDevice(cloud)
    b = makeDevice(cloud)
    await a.engine.start()
    await b.engine.start()
    const parent = await onDevice(a, () => addTask({ title: 'Parent' }))
    const child = await onDevice(a, () => addTask({ title: 'Child', parentId: parent }))
    await settle(a.engine, b.engine)
    expect((await b.db.tasks.get(parent)).subtaskIds).toEqual([child])
    await onDevice(b, () => updateTask(child, { title: 'Child renamed' }))
    await settle(a.engine, b.engine)
    expect((await a.db.tasks.get(child)).title).toBe('Child renamed')
    await onDevice(a, () => deleteTask(parent))
    await settle(a.engine, b.engine)
    expect(await b.db.tasks.count()).toBe(0)
  })
})
