import { beforeEach, describe, expect, it } from 'vitest'
import { addTask, closeDatabase, deleteDatabase, deleteTask, openDatabase, setTaskDone, updateTask } from '../../src/lib/db.js'
import { markRemote } from '../../src/lib/sync/outbox.js'

let db
const NAME = 'nexus-os.test-outbox'

beforeEach(async () => {
  await deleteDatabase(NAME)
  db = openDatabase(NAME)
})

describe('outbox middleware', () => {
  it('queues local adds with stamped timestamps', async () => {
    const id = await addTask({ title: 'Write report' })
    const task = await db.tasks.get(id)
    expect(typeof id).toBe('string')
    expect(task.updatedAt).toBeGreaterThan(0)
    expect(task.createdAt).toBeGreaterThan(0)
    const entry = await db._outbox.get(`tasks/${id}`)
    expect(entry).toMatchObject({ table: 'tasks', id, op: 'put', updatedAt: task.updatedAt })
  })

  it('keeps updatedAt strictly increasing even when the clock is behind', async () => {
    const id = await addTask({ title: 'A' })
    await db.transaction('rw', db.tasks, async (tx) => {
      markRemote(tx)
      await db.tasks.update(id, { updatedAt: Date.now() + 60_000 })
    })
    const before = (await db.tasks.get(id)).updatedAt
    await updateTask(id, { title: 'B' })
    const after = await db.tasks.get(id)
    expect(after.updatedAt).toBe(before + 1)
    expect(after.title).toBe('B')
  })

  it('coalesces repeated edits into one outbox entry and records deletes', async () => {
    const id = await addTask({ title: 'A' })
    await updateTask(id, { title: 'B' })
    await updateTask(id, { title: 'C' })
    expect(await db._outbox.count()).toBe(1)
    await deleteTask(id)
    const entry = await db._outbox.get(`tasks/${id}`)
    expect(entry.op).toBe('delete')
  })

  it('passes remote writes through without queueing', async () => {
    await db.transaction('rw', db.tasks, async (tx) => {
      markRemote(tx)
      await db.tasks.put({ id: 'remote-1', title: 'From cloud', updatedAt: 5 })
    })
    expect(await db._outbox.count()).toBe(0)
    expect((await db.tasks.get('remote-1')).updatedAt).toBe(5)
  })

  it('queues every key removed by clear()', async () => {
    await addTask({ title: 'A' })
    await addTask({ title: 'B' })
    await db._outbox.clear()
    await db.tasks.clear()
    const entries = await db._outbox.toArray()
    expect(entries).toHaveLength(2)
    expect(entries.every((e) => e.op === 'delete')).toBe(true)
  })

  it('deletes subtasks and planner blocks with their task', async () => {
    const parent = await addTask({ title: 'Parent' })
    const child = await addTask({ title: 'Child', parentId: parent })
    expect((await db.tasks.get(parent)).subtaskIds).toEqual([child])
    await db.timeBlocks.add({ id: 'b1', date: '2026-01-01', startMin: 60, endMin: 120, kind: 'task', taskId: child })
    const removed = await deleteTask(parent)
    expect(removed).toBe(2)
    expect(await db.tasks.count()).toBe(0)
    expect(await db.timeBlocks.count()).toBe(0)
  })

  it('completing a repeating task only completes today\'s occurrence', async () => {
    const id = await addTask({ title: 'Inbox zero', due: '2026-11-23', recurrence: { freq: 'weekdays', interval: 1 } })
    await setTaskDone(id, true, '2026-11-30')
    let t = await db.tasks.get(id)
    expect(t.status).toBe('active')
    expect(t.doneDates).toEqual(['2026-11-30'])
    await setTaskDone(id, false, '2026-11-30')
    t = await db.tasks.get(id)
    expect(t.doneDates).toEqual([])
    expect(t.status).toBe('active')
  })

  it('drops unknown UI-only fields on update', async () => {
    const id = await addTask({ title: 'A' })
    await updateTask(id, { title: 'B', subtaskRows: [{ x: 1 }], id: 'hijack' })
    const t = await db.tasks.get(id)
    expect(t.subtaskRows).toBeUndefined()
    expect(t.id).toBe(id)
  })
})

closeDatabase
