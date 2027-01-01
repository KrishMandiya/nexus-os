import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, addTask, deleteDatabase, openDatabase } from '../../src/lib/db.js'
import { BACKUP_FORMAT, eraseAllData, exportAllData, importBackup, validateBackup } from '../../src/lib/backup.js'
import { markRemote } from '../../src/lib/sync/outbox.js'

const NAME = 'nexus-os.test-backup'
let db

beforeEach(async () => {
  await deleteDatabase(NAME)
  db = openDatabase(NAME)
})

describe('validateBackup', () => {
  it('rejects files that are not NEXUS OS backups or come from the old format', () => {
    expect(validateBackup({ hello: 1 }).ok).toBe(false)
    expect(validateBackup({ app: 'NEXUS OS', format: 1, data: {} }).errors[0]).toMatch(/older development build/)
  })

  it('skips invalid and duplicate records instead of failing the whole file', () => {
    const r = validateBackup({
      app: 'NEXUS OS',
      format: BACKUP_FORMAT,
      data: {
        tasks: [{ id: 'a', title: 'Fine' }, { id: 'b', title: '' }, { id: 'a', title: 'Duplicate' }, { title: 'No id' }],
        journal: [{ id: '2026-11-28', date: '2026-11-28' }, { id: 'x', date: '2026-11-28' }],
      },
    })
    expect(r.ok).toBe(true)
    expect(r.counts).toEqual({ tasks: 1, journal: 1 })
    expect(r.skipped).toBe(4)
  })

  it('rejects ids that are not valid cloud document ids', () => {
    const r = validateBackup({
      app: 'NEXUS OS',
      format: BACKUP_FORMAT,
      data: { tasks: [{ id: 'ok-1', title: 'Fine' }, { id: '../escape', title: 'Bad' }, { id: 'a/b', title: 'Bad' }, { id: 7, title: 'Bad' }] },
    })
    expect(r.counts).toEqual({ tasks: 1 })
    expect(r.skipped).toBe(3)
  })

  it('accepts every setting the app itself stores', () => {
    const edited = { onboarded: true, userName: 'Sam', longBreakEvery: 12, workEnd: '17:30', widgets: { score: false, today: true } }
    for (const values of [DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, ...edited }]) {
      const settings = Object.entries(values).map(([id, value]) => ({ id, value }))
      const r = validateBackup({ app: 'NEXUS OS', format: BACKUP_FORMAT, data: { settings } })
      expect(r.skipped).toBe(0)
      expect(r.counts.settings).toBe(Object.keys(DEFAULT_SETTINGS).length)
    }
  })

  it('skips settings with values of the wrong type or range, and unknown settings', () => {
    const r = validateBackup({
      app: 'NEXUS OS',
      format: BACKUP_FORMAT,
      data: {
        settings: [
          { id: 'longBreakEvery', value: 100000000 },
          { id: 'longBreakEvery', value: 6 },
          { id: 'pomodoroMin', value: 2 ** 32 },
          { id: 'shortBreakMin', value: 2.5 },
          { id: 'longBreakMin', value: '15' },
          { id: 'userName', value: 42 },
          { id: 'workStart', value: 900 },
          { id: 'workEnd', value: '25:00' },
          { id: 'hour12', value: 'yes' },
          { id: 'widgets', value: { score: 'off' } },
          { id: 'somethingElse', value: 1 },
        ],
      },
    })
    expect(r.ok).toBe(true)
    expect(r.clean.settings).toEqual([{ id: 'longBreakEvery', value: 6 }])
    expect(r.skipped).toBe(10)
  })
})

describe('export and restore', () => {
  it('round-trips every record', async () => {
    await addTask({ title: 'Keep me' })
    const payload = await exportAllData()
    const r = validateBackup(JSON.parse(JSON.stringify(payload)))
    expect(r.counts.tasks).toBe(1)
  })

  it('merge adds missing records and never overwrites a newer one', async () => {
    await db.transaction('rw', db.tasks, async (tx) => {
      markRemote(tx)
      await db.tasks.put({ id: 'same', title: 'Newer here', status: 'active', updatedAt: 2000 })
    })
    const clean = { tasks: [{ id: 'same', title: 'Older in backup', status: 'active', updatedAt: 1000 }, { id: 'new', title: 'Only in backup', status: 'active', updatedAt: 1000 }] }
    const { written, keptNewer } = await importBackup(clean, { mode: 'merge' })
    expect({ written, keptNewer }).toEqual({ written: 1, keptNewer: 1 })
    expect((await db.tasks.get('same')).title).toBe('Newer here')
    expect((await db.tasks.get('new')).title).toBe('Only in backup')
  })

  it('replace removes current data and loads the backup exactly', async () => {
    await addTask({ title: 'Will be removed' })
    await importBackup({ tasks: [{ id: 'b1', title: 'From backup', status: 'active' }] }, { mode: 'replace' })
    expect((await db.tasks.toArray()).map((t) => t.title)).toEqual(['From backup'])
    // Deletions are queued for sync so other devices lose the removed task too.
    expect((await db._outbox.toArray()).some((e) => e.op === 'delete')).toBe(true)
  })

  it('erase all keeps the account usable (onboarding stays done)', async () => {
    await addTask({ title: 'Gone' })
    await eraseAllData()
    expect(await db.tasks.count()).toBe(0)
    expect((await db.settings.get('onboarded')).value).toBe(true)
  })
})
