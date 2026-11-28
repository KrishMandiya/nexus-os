import { describe, expect, it } from 'vitest'
import {
  completionsByWeekday, estimateAccuracy, focusByHour, focusStats, insights, previousRange, resolveRange, taskStats, timeByCategory,
} from '../../src/lib/analytics.js'

const TODAY = '2026-11-28'
const at = (key, h = 10, m = 0) => new Date(`${key}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).getTime()
const session = (key, h, minutes, over = {}) => ({ id: `fs_${key}_${h}`, kind: 'focus', startedAt: at(key, h), endedAt: at(key, h) + minutes * 60000, seconds: minutes * 60, taskId: null, ...over })

describe('ranges', () => {
  it('resolves presets and previous periods', () => {
    expect(resolveRange('7d', {}, TODAY)).toEqual({ from: '2026-11-22', to: TODAY })
    expect(resolveRange('month', {}, TODAY)).toEqual({ from: '2026-11-01', to: TODAY })
    expect(resolveRange('custom', { from: '2026-11-10', to: '2026-11-01' }, TODAY)).toEqual({ from: '2026-11-01', to: '2026-11-10' })
    expect(previousRange({ from: '2026-11-22', to: '2026-11-28' })).toEqual({ from: '2026-11-15', to: '2026-11-21' })
  })
})

describe('tasks', () => {
  it('counts completions by local completion date and due-based completion rate', () => {
    const tasks = [
      { id: 'a', status: 'done', completedAt: at('2026-11-27'), due: '2026-11-27', createdAt: at('2026-11-20') },
      { id: 'b', status: 'active', due: '2026-11-26', createdAt: at('2026-11-25') },
      { id: 'c', status: 'done', completedAt: at('2026-10-01'), createdAt: at('2026-10-01') }, // outside
      { id: 'd', status: 'done', completedAt: at('2026-11-27'), parentId: 'a', createdAt: at('2026-11-20') }, // subtask
      { id: 'e', status: 'archived', due: '2026-11-26', createdAt: at('2026-11-25') },
    ]
    const s = taskStats(tasks, { from: '2026-11-22', to: TODAY }, TODAY)
    expect(s.completed).toBe(1)
    expect(s.created).toBe(1)
    expect(s.overdue).toBe(1)
    expect(s.completionRate).toBe(0.5)
    expect(completionsByWeekday(tasks, { from: '2026-11-22', to: TODAY })[5]).toBe(1) // Friday
  })
})

describe('tasks — repeating', () => {
  it('a repeating task is never overdue and does not count as "due" in the completion rate', () => {
    const tasks = [
      { id: 'r', status: 'active', due: '2026-11-20', recurrence: { freq: 'daily', interval: 1 }, createdAt: at('2026-11-01') },
      { id: 'o', status: 'active', due: '2026-11-27', createdAt: at('2026-11-01') },
    ]
    const s = taskStats(tasks, { from: '2026-11-22', to: TODAY }, TODAY)
    expect(s.overdue).toBe(1)
    expect(s.dueCount).toBe(1)
  })
})

describe('focus', () => {
  it('excludes breaks and computes consistency over the range', () => {
    const sessions = [session('2026-11-27', 9, 50), session('2026-11-28', 9, 25), session('2026-11-28', 11, 5, { kind: 'break' })]
    const f = focusStats(sessions, { from: '2026-11-22', to: TODAY })
    expect(f.totalMin).toBe(75)
    expect(f.sessions).toBe(2)
    expect(f.activeDays).toBe(2)
    expect(f.consistency).toBeCloseTo(2 / 7)
  })

  it('splits sessions across hour boundaries', () => {
    const hours = focusByHour([{ kind: 'focus', startedAt: at(TODAY, 9, 40), endedAt: at(TODAY, 10, 20), seconds: 40 * 60 }], { from: TODAY, to: TODAY })
    expect(Math.round(hours[9])).toBe(20)
    expect(Math.round(hours[10])).toBe(20)
  })
})

describe('time distribution', () => {
  it('keeps recorded, scheduled and estimated time separate', () => {
    const tasks = [{ id: 't1', title: 'Report', category: 'Work', status: 'done', completedAt: at(TODAY), estimateMinutes: 60 }]
    const sessions = [session(TODAY, 9, 45, { taskId: 't1' }), session(TODAY, 14, 15)]
    const blocks = [{ id: 'b1', date: TODAY, startMin: 540, endMin: 600, kind: 'task', taskId: 't1', repeat: null }, { id: 'b2', date: TODAY, startMin: 720, endMin: 780, kind: 'commitment', repeat: null }]
    const d = timeByCategory({ tasks, sessions, blocks }, { from: TODAY, to: TODAY })
    expect(d.recorded).toEqual([
      { category: 'Work', minutes: 45 },
      { category: 'No task linked', minutes: 15 },
    ])
    expect(d.scheduled).toEqual([
      { category: 'Work', minutes: 60 },
      { category: 'Commitments', minutes: 60 },
    ])
    expect(d.estimated).toEqual([{ category: 'Work', minutes: 60 }])
    const acc = estimateAccuracy(tasks, sessions, { from: TODAY, to: TODAY })
    expect(acc).toMatchObject({ estimated: 60, recorded: 45 })
  })
})

describe('insights', () => {
  it('only states insights backed by enough data, with their basis', () => {
    const empty = insights({ tasks: [], sessions: [], habits: [], habitLogs: [], goals: [], milestones: [] }, { from: '2026-11-22', to: TODAY }, TODAY)
    expect(empty).toEqual([])

    const tasks = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, status: 'done', completedAt: at('2026-11-23'), createdAt: at('2026-11-20') }))
    tasks.push({ id: 'p', title: 'Taxes', status: 'active', postponeCount: 3, createdAt: at('2026-11-01') })
    const sessions = [session('2026-11-27', 9, 50), session('2026-11-28', 9, 50), session('2026-11-18', 9, 20)]
    const found = insights({ tasks, sessions, habits: [], habitLogs: [], goals: [], milestones: [] }, { from: '2026-11-22', to: TODAY }, TODAY)
    const ids = found.map((x) => x.id)
    expect(ids).toContain('best-day')
    expect(ids).toContain('postponed')
    expect(ids).toContain('focus-trend')
    expect(ids).toContain('peak-hour')
    for (const x of found) expect(x.basis.length).toBeGreaterThan(10)
  })
})

describe('completions — repeating', () => {
  it('a repeating task counts once for each day it was ticked off, in every chart', () => {
    const tasks = [
      { id: 'r', status: 'active', recurrence: { freq: 'daily', interval: 1 }, doneDates: ['2026-11-27', '2026-11-28'], createdAt: at('2026-11-01') },
      { id: 'o', status: 'done', completedAt: at('2026-11-28'), createdAt: at('2026-11-01') },
      { id: 'x', status: 'archived', completedAt: at('2026-11-28'), createdAt: at('2026-11-01') },
    ]
    const range = { from: '2026-11-22', to: TODAY }
    expect(taskStats(tasks, range, TODAY).completed).toBe(3)
    const byDay = completionsByWeekday(tasks, range)
    expect(byDay[5] + byDay[6]).toBe(3) // Fri 27 + Sat 28
  })
})
