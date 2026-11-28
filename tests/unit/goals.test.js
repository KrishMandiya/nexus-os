import { beforeEach, describe, expect, it } from 'vitest'
import { addTask, deleteDatabase, openDatabase, setTaskDone } from '../../src/lib/db.js'
import {
  addGoal, addMilestone, computeGoalProgress, deadlineState, deleteGoal, reorderMilestones, setGoalStatus,
  setMilestoneDone, validateGoal,
} from '../../src/lib/goals.js'

const goal = (over = {}) => ({ id: 'g', title: 'G', progressMode: 'auto', status: 'active', metric: { start: 0, target: 100, current: 0, unit: '' }, ...over })

describe('goal progress', () => {
  it('auto mode counts milestones and linked top-level tasks only', () => {
    const ms = [
      { id: 'm1', goalId: 'g', done: true, order: 1 },
      { id: 'm2', goalId: 'g', done: false, order: 2 },
      { id: 'm3', goalId: 'other', done: true, order: 1 },
    ]
    const tasks = [
      { id: 't1', goalId: 'g', status: 'done', parentId: null },
      { id: 't2', goalId: 'g', status: 'active', parentId: null },
      { id: 't3', goalId: 'g', status: 'done', parentId: 't2' }, // subtask: not a separate step
      { id: 't4', goalId: null, status: 'done', parentId: null }, // unrelated
      { id: 't5', goalId: 'g', status: 'archived', parentId: null },
    ]
    const p = computeGoalProgress(goal(), ms, tasks)
    expect(p.total).toBe(4)
    expect(p.done).toBe(2)
    expect(p.pct).toBe(50)
  })

  it('measurable mode uses actual values, in either direction', () => {
    expect(computeGoalProgress(goal({ progressMode: 'measurable', metric: { start: 5, target: 21, current: 13 } })).pct).toBe(50)
    // Weight loss: 90 -> 80, now 85 = halfway.
    expect(computeGoalProgress(goal({ progressMode: 'measurable', metric: { start: 90, target: 80, current: 85 } })).pct).toBe(50)
    expect(computeGoalProgress(goal({ progressMode: 'measurable', metric: { start: 0, target: 10, current: 15 } })).pct).toBe(100)
  })

  it('manual mode is clamped', () => {
    expect(computeGoalProgress(goal({ progressMode: 'manual', manualProgress: 140 })).pct).toBe(100)
  })

  it('reports deadlines', () => {
    expect(deadlineState(goal({ deadline: '2026-11-20' }), '2026-11-28').kind).toBe('overdue')
    expect(deadlineState(goal({ deadline: '2026-12-05' }), '2026-11-28').kind).toBe('soon')
    expect(deadlineState(goal({ deadline: '2026-11-20', status: 'completed' }), '2026-11-28')).toBeNull()
  })

  it('validates', () => {
    expect(() => validateGoal(goal({ title: '' }))).toThrow()
    expect(() => validateGoal(goal({ startDate: '2026-12-01', deadline: '2026-11-01' }))).toThrow(/deadline/)
    expect(() => validateGoal(goal({ progressMode: 'measurable', metric: { start: 1, target: 1, current: 1 } }))).toThrow(/target/)
  })
})

describe('goal storage', () => {
  const NAME = 'nexus-os.test-goals'
  let db
  beforeEach(async () => {
    await deleteDatabase(NAME)
    db = openDatabase(NAME)
  })

  it('records history for milestones, linked tasks and status changes', async () => {
    const g = await addGoal({ title: 'Ship v1' })
    const m = await addMilestone(g, { title: 'Beta' })
    await setMilestoneDone(m, true)
    const t = await addTask({ title: 'Write docs', goalId: g })
    await setTaskDone(t, true)
    await setGoalStatus(g, 'completed')
    const kinds = (await db.goalLogs.where('goalId').equals(g).sortBy('at')).map((l) => l.kind)
    expect(kinds).toEqual(['created', 'milestone-added', 'milestone-done', 'task-completed', 'status'])
    expect((await db.goals.get(g)).completedAt).toBeGreaterThan(0)
  })

  it('reorders milestones', async () => {
    const g = await addGoal({ title: 'G' })
    const a = await addMilestone(g, { title: 'A' })
    const b = await addMilestone(g, { title: 'B' })
    await reorderMilestones([b, a])
    const order = (await db.milestones.where('goalId').equals(g).sortBy('order')).map((x) => x.title)
    expect(order).toEqual(['B', 'A'])
  })

  it('deleting a goal removes milestones and history but keeps (unlinks) tasks', async () => {
    const g = await addGoal({ title: 'G' })
    await addMilestone(g, { title: 'A' })
    const t = await addTask({ title: 'Keep me', goalId: g })
    await deleteGoal(g)
    expect(await db.goals.count()).toBe(0)
    expect(await db.milestones.count()).toBe(0)
    expect(await db.goalLogs.count()).toBe(0)
    expect((await db.tasks.get(t)).goalId).toBeNull()
  })
})
