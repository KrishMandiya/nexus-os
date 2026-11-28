import { beforeEach, describe, expect, it } from 'vitest'
import { addBlock, deleteDatabase, detachOccurrence, openDatabase } from '../../src/lib/db.js'
import {
  applyPlan,
  blockOccursOn,
  blocksForDate,
  candidateTasks,
  findConflicts,
  freeSlots,
  isBlockDone,
  planRange,
  remainingWorkMinutes,
  taskOccursOn,
} from '../../src/lib/planner.js'

const SETTINGS = { workStart: '09:00', workEnd: '17:00' }
const DAY = '2026-11-30' // Monday
let n = 0
const task = (over = {}) => ({ id: `t${(n += 1)}`, title: `Task ${n}`, status: 'active', priority: 'medium', estimateMinutes: 60, due: null, parentId: null, createdAt: 0, ...over })
const block = (over = {}) => ({ id: `b${(n += 1)}`, date: DAY, startMin: 9 * 60, endMin: 10 * 60, kind: 'commitment', title: 'Meeting', repeat: null, exceptDates: [], ...over })
const placementsOf = (plan) => plan.days.flatMap((d) => d.placements.map((p) => ({ ...p, date: d.key })))

describe('free slots and conflicts', () => {
  it('finds gaps between blocks inside the day bounds', () => {
    const slots = freeSlots([block({ startMin: 600, endMin: 660 }), block({ startMin: 720, endMin: 780 })], 540, 1020)
    expect(slots).toEqual([
      { startMin: 540, endMin: 600 },
      { startMin: 660, endMin: 720 },
      { startMin: 780, endMin: 1020 },
    ])
  })

  it('detects overlapping pairs only', () => {
    const a = block({ startMin: 540, endMin: 600 })
    const b = block({ startMin: 590, endMin: 620 })
    const c = block({ startMin: 600, endMin: 660 }) // touches a, overlaps b
    expect(findConflicts([a, b, c])).toHaveLength(2)
  })
})

describe('recurrence', () => {
  it('repeating blocks respect weekdays and exceptions', () => {
    const b = block({ repeat: 'weekdays', exceptDates: ['2026-12-01'] })
    expect(blockOccursOn(b, '2026-11-30')).toBe(true)
    expect(blockOccursOn(b, '2026-12-01')).toBe(false)
    expect(blockOccursOn(b, '2026-12-05')).toBe(false) // Saturday
    expect(blockOccursOn(b, '2026-11-29')).toBe(false) // before anchor
  })

  it('recurring tasks are anchored on their local due date', () => {
    const t = task({ due: '2026-11-30', recurrence: { freq: 'weekly', interval: 1 } })
    expect(taskOccursOn(t, '2026-12-07')).toBe(true)
    expect(taskOccursOn(t, '2026-12-08')).toBe(false)
  })
})

describe('auto plan', () => {
  it('orders by overdue, then priority, then deadline', () => {
    const low = task({ priority: 'low', due: DAY })
    const urgent = task({ priority: 'urgent', due: DAY })
    const overdue = task({ priority: 'low', due: '2026-11-27' })
    const plan = planRange({ startKey: DAY, days: 1, tasks: [low, urgent, overdue], blocks: [], settings: SETTINGS, fromMin: 540 })
    const order = placementsOf(plan).sort((a, b) => a.startMin - b.startMin).map((p) => p.taskId)
    expect(order).toEqual([overdue.id, urgent.id, low.id])
  })

  it('never overlaps existing manual blocks and never modifies them', () => {
    const meeting = block({ startMin: 540, endMin: 660 })
    const blocks = [meeting]
    const tasks = [task({ due: DAY }), task({ due: DAY })]
    const plan = planRange({ startKey: DAY, days: 1, tasks, blocks, settings: SETTINGS, fromMin: 540 })
    const all = [...blocksForDate(blocks, DAY), ...placementsOf(plan), ...plan.days[0].breaks]
    expect(findConflicts(all)).toHaveLength(0)
    expect(blocks).toEqual([meeting])
  })

  it('places tasks on their due day inside the horizon, not all today', () => {
    const later = task({ due: '2026-12-02' })
    const today = task({ due: DAY })
    const plan = planRange({ startKey: DAY, days: 7, tasks: [later, today], blocks: [], settings: SETTINGS, fromMin: 540 })
    const byTask = Object.fromEntries(placementsOf(plan).map((p) => [p.taskId, p.date]))
    expect(byTask[today.id]).toBe(DAY)
    expect(byTask[later.id]).toBe('2026-12-02')
  })

  it('explains tasks due beyond the horizon instead of scheduling them', () => {
    const far = task({ due: '2026-12-20' })
    const plan = planRange({ startKey: DAY, days: 3, tasks: [far], blocks: [], settings: SETTINGS })
    expect(placementsOf(plan)).toHaveLength(0)
    expect(plan.unplaced[0].reason).toMatch(/beyond this 3-day horizon/)
  })

  it('pulls a task earlier only when its due day has no room', () => {
    const fullDay = block({ date: '2026-12-01', startMin: 540, endMin: 1020 })
    const t = task({ due: '2026-12-01', estimateMinutes: 90 })
    const plan = planRange({ startKey: DAY, days: 3, tasks: [t], blocks: [fullDay], settings: SETTINGS, fromMin: 540 })
    const p = placementsOf(plan)[0]
    expect(p.date).toBe(DAY)
    expect(p.reasons.join(' ')).toMatch(/pulled forward/)
  })

  it('reports tasks that do not fit with a reason', () => {
    const blocks = [block({ startMin: 540, endMin: 990 })] // only 30m left
    const big = task({ due: DAY, estimateMinutes: 120 })
    const plan = planRange({ startKey: DAY, days: 1, tasks: [big], blocks, settings: SETTINGS, fromMin: 540 })
    expect(placementsOf(plan)).toHaveLength(0)
    expect(plan.unplaced[0].reason).toMatch(/largest free slot/)
  })

  it('skips completed tasks, subtasks and work that is already scheduled', () => {
    const done = task({ status: 'done', due: DAY })
    const sub = task({ parentId: 'x', due: DAY })
    const scheduled = task({ due: DAY, estimateMinutes: 60 })
    const blocks = [block({ kind: 'task', taskId: scheduled.id, startMin: 600, endMin: 660 })]
    expect(candidateTasks([done, sub, scheduled], blocks, DAY)).toHaveLength(0)
    const plan = planRange({ startKey: DAY, days: 1, tasks: [done, sub, scheduled], blocks, settings: SETTINGS })
    expect(placementsOf(plan)).toHaveLength(0)
  })

  it('schedules only the remaining minutes of a partly scheduled task', () => {
    const t = task({ due: DAY, estimateMinutes: 120 })
    const blocks = [block({ kind: 'task', taskId: t.id, startMin: 540, endMin: 600 })]
    const plan = planRange({ startKey: DAY, days: 1, tasks: [t], blocks, settings: SETTINGS, fromMin: 540 })
    const p = placementsOf(plan)[0]
    expect(p.endMin - p.startMin).toBe(60)
  })

  it('does not schedule anything before "now" on the first day', () => {
    const plan = planRange({ startKey: DAY, days: 1, tasks: [task({ due: DAY })], blocks: [], settings: SETTINGS, fromMin: 14 * 60 })
    expect(placementsOf(plan)[0].startMin).toBeGreaterThanOrEqual(14 * 60)
  })

  it('inserts a break when continuous work would exceed two hours', () => {
    const tasks = [task({ due: DAY, estimateMinutes: 90 }), task({ due: DAY, estimateMinutes: 90 })]
    const plan = planRange({ startKey: DAY, days: 1, tasks, blocks: [], settings: SETTINGS, fromMin: 540 })
    expect(plan.days[0].breaks.length).toBeGreaterThan(0)
  })
})

describe('repeating tasks', () => {
  // Weekday task first due Monday 2026-11-23, 20 minutes per occurrence.
  const inbox = () => task({ id: 'inbox', due: '2026-11-23', estimateMinutes: 20, recurrence: { freq: 'weekdays', interval: 1 } })

  it('leaves the unscheduled list once that day is scheduled, and only for that day', () => {
    const t = inbox()
    const blocks = [block({ kind: 'task', taskId: 'inbox', date: DAY, startMin: 600, endMin: 620 })]
    expect(candidateTasks([t], blocks, DAY)).toHaveLength(0)
    expect(candidateTasks([t], blocks, '2026-12-01')).toHaveLength(1)
  })

  it('counts only the remaining minutes of a partly scheduled occurrence', () => {
    const t = task({ id: 'r', due: '2026-11-23', estimateMinutes: 60, recurrence: { freq: 'daily', interval: 1 } })
    const blocks = [block({ kind: 'task', taskId: 'r', date: DAY, startMin: 600, endMin: 630 })]
    expect(remainingWorkMinutes([t], blocks, DAY)).toBe(30)
    expect(remainingWorkMinutes([t], blocks, '2026-12-01')).toBe(60)
  })

  it('Auto Plan schedules every occurrence in the horizon, skipping days already scheduled', () => {
    const t = inbox()
    const blocks = [block({ kind: 'task', taskId: 'inbox', date: '2026-12-01', startMin: 600, endMin: 620 })]
    const plan = planRange({ startKey: DAY, days: 3, tasks: [t], blocks, settings: SETTINGS, fromMin: 540 })
    const days = placementsOf(plan).filter((p) => p.taskId === 'inbox').map((p) => p.date)
    expect(days).toEqual([DAY, '2026-12-02'])
    expect(plan.unplaced).toHaveLength(0)
  })
})

describe('applying a plan', () => {
  const NAME = 'nexus-os.test-planner'
  let db
  beforeEach(async () => {
    await deleteDatabase(NAME)
    db = openDatabase(NAME)
  })

  it('re-checks conflicts at apply time and skips anything that now overlaps', async () => {
    const t1 = task({ due: DAY })
    const t2 = task({ due: DAY })
    const plan = planRange({ startKey: DAY, days: 1, tasks: [t1, t2], blocks: [], settings: SETTINGS, fromMin: 540 })
    // Something gets booked into the first proposed slot after the preview was shown.
    const first = placementsOf(plan).sort((a, b) => a.startMin - b.startMin)[0]
    await addBlock({ date: DAY, startMin: first.startMin, endMin: first.endMin, kind: 'commitment', title: 'Booked meanwhile' })
    const { applied, skipped } = await applyPlan(plan)
    expect(skipped).toHaveLength(1)
    expect(applied.length).toBeGreaterThan(0)
    expect(findConflicts(blocksForDate(await db.timeBlocks.toArray(), DAY))).toHaveLength(0)
  })

  it('moving one occurrence of a repeating block detaches only that day', async () => {
    const id = await addBlock({ date: DAY, startMin: 540, endMin: 570, kind: 'commitment', title: 'Standup', repeat: 'daily' })
    await detachOccurrence(id, '2026-12-02', { startMin: 600, endMin: 630 })
    const all = await db.timeBlocks.toArray()
    expect(all).toHaveLength(2)
    expect(blocksForDate(all, '2026-12-02').map((b) => b.startMin)).toEqual([600])
    expect(blocksForDate(all, '2026-12-03').map((b) => b.startMin)).toEqual([540])
  })
})

describe('isBlockDone', () => {
  const block = { id: 'b', kind: 'task', taskId: 't', date: '2026-11-29', done: true, repeat: null }
  it('a task block follows its task, so reopening the task reopens the block', () => {
    expect(isBlockDone(block, { id: 't', status: 'active' }, '2026-11-29')).toBe(false)
    expect(isBlockDone({ ...block, done: false }, { id: 't', status: 'done' }, '2026-11-29')).toBe(true)
  })
  it('repeating tasks use the day, other blocks keep their own state', () => {
    const daily = { id: 't', status: 'active', recurrence: { freq: 'daily', interval: 1 }, doneDates: ['2026-11-29'] }
    expect(isBlockDone(block, daily, '2026-11-29')).toBe(true)
    expect(isBlockDone(block, daily, '2026-11-30')).toBe(false)
    expect(isBlockDone({ id: 'c', kind: 'commitment', done: true }, null, '2026-11-29')).toBe(true)
  })
})
