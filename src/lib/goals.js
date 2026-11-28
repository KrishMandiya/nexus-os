import { db } from './db.js'
import { diffDays, todayKey } from './date.js'
import { uid } from './utils.js'

/**
 * Goals & Missions.
 *
 * goal = {
 *   id, title, description, category, priority ('urgent'|'high'|'medium'|'low'),
 *   horizon: 'short' | 'long', startDate, deadline,
 *   status: 'active' | 'paused' | 'completed' | 'archived', completedAt,
 *   progressMode: 'auto'        — milestones + linked tasks completed ÷ total
 *               | 'measurable'  — (current − start) ÷ (target − start)
 *               | 'manual',     — a percentage you set
 *   manualProgress: 0..100,
 *   metric: { start, target, current, unit },
 *   color,
 * }
 * milestone = { id, goalId, title, description, deadline, done, doneAt, order }
 * goalLog   = { id, goalId, at, kind, label, from, to }   — append-only history
 *
 * Only tasks explicitly linked to the goal (task.goalId) count toward it.
 */

export const GOAL_COLORS = ['#6366f1', '#8b5cf6', '#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#f97316', '#f43f5e']

export function linkedTasks(goal, tasks) {
  // Top-level tasks only: subtasks are part of their parent, not separate steps.
  return tasks.filter((t) => t.goalId === goal.id && !t.parentId && t.status !== 'archived')
}

export function goalMilestones(goal, milestones) {
  return milestones.filter((m) => m.goalId === goal.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

/** Progress as { pct (0..100), done, total, mode, detail }. */
export function computeGoalProgress(goal, milestones = [], tasks = []) {
  const ms = goalMilestones(goal, milestones)
  const ts = linkedTasks(goal, tasks)
  const msDone = ms.filter((m) => m.done).length
  const tsDone = ts.filter((t) => t.status === 'done').length

  if (goal.progressMode === 'manual') {
    const pct = Math.max(0, Math.min(100, Number(goal.manualProgress) || 0))
    return { pct, done: msDone + tsDone, total: ms.length + ts.length, mode: 'manual', detail: `${Math.round(pct)}% (set manually)` }
  }
  if (goal.progressMode === 'measurable') {
    const { start = 0, target = 0, current = 0, unit = '' } = goal.metric || {}
    const span = Number(target) - Number(start)
    const pct = span === 0 ? (Number(current) >= Number(target) ? 100 : 0) : Math.max(0, Math.min(100, ((Number(current) - Number(start)) / span) * 100))
    return { pct, done: msDone + tsDone, total: ms.length + ts.length, mode: 'measurable', detail: `${current} of ${target}${unit ? ` ${unit}` : ''}` }
  }
  const total = ms.length + ts.length
  const done = msDone + tsDone
  return {
    pct: total ? (done / total) * 100 : 0,
    done,
    total,
    mode: 'auto',
    detail: total ? `${done} of ${total} steps (${msDone}/${ms.length} milestones, ${tsDone}/${ts.length} tasks)` : 'Add milestones or link tasks to track progress',
  }
}

export function deadlineState(goal, today = todayKey()) {
  if (!goal.deadline || goal.status === 'completed' || goal.status === 'archived') return null
  const days = diffDays(goal.deadline, today)
  if (days < 0) return { kind: 'overdue', days, label: `${Math.abs(days)} day${days === -1 ? '' : 's'} overdue` }
  if (days === 0) return { kind: 'soon', days, label: 'Due today' }
  if (days <= 14) return { kind: 'soon', days, label: `${days} day${days === 1 ? '' : 's'} left` }
  return { kind: 'later', days, label: `${days} days left` }
}

/* ------------------------------------------------------------------ */
/* CRUD                                                                */
/* ------------------------------------------------------------------ */

const GOAL_FIELDS = ['title', 'description', 'category', 'priority', 'horizon', 'startDate', 'deadline', 'progressMode', 'manualProgress', 'metric', 'color']

export function validateGoal(g) {
  const title = String(g.title || '').trim()
  if (!title) throw new Error('Give the goal a title.')
  if (title.length > 200) throw new Error('Keep the title under 200 characters.')
  if (String(g.description || '').length > 5000) throw new Error('The description is limited to 5,000 characters.')
  if (g.startDate && !/^\d{4}-\d{2}-\d{2}$/.test(g.startDate)) throw new Error('The start date is not valid.')
  if (g.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(g.deadline)) throw new Error('The deadline is not valid.')
  if (g.startDate && g.deadline && g.deadline < g.startDate) throw new Error('The deadline cannot be before the start date.')
  if (!['auto', 'measurable', 'manual'].includes(g.progressMode)) throw new Error('Choose how progress is measured.')
  if (g.progressMode === 'measurable') {
    const { start, target, current } = g.metric || {}
    if (![start, target, current].every((v) => typeof v === 'number' && Number.isFinite(v))) throw new Error('Start, current and target values must be numbers.')
    if (start === target) throw new Error('The target must differ from the starting value.')
  }
  if (g.progressMode === 'manual') {
    const p = Number(g.manualProgress)
    if (!Number.isFinite(p) || p < 0 || p > 100) throw new Error('Progress must be between 0 and 100.')
  }
}

function log(goalId, kind, label, extra = {}) {
  return db.goalLogs.add({ id: uid(), goalId, at: Date.now(), kind, label, ...extra })
}

export async function addGoal(data) {
  const goal = {
    id: uid(),
    title: '',
    description: '',
    category: '',
    priority: 'medium',
    horizon: 'short',
    startDate: todayKey(),
    deadline: null,
    status: 'active',
    completedAt: null,
    progressMode: 'auto',
    manualProgress: 0,
    metric: { start: 0, target: 100, current: 0, unit: '' },
    color: GOAL_COLORS[0],
    ...Object.fromEntries(GOAL_FIELDS.filter((f) => data[f] !== undefined).map((f) => [f, data[f]])),
  }
  goal.title = String(goal.title).trim()
  validateGoal(goal)
  await db.transaction('rw', db.goals, db.goalLogs, async () => {
    await db.goals.add(goal)
    await log(goal.id, 'created', goal.title)
  })
  return goal.id
}

export async function updateGoal(id, changes) {
  const clean = Object.fromEntries(GOAL_FIELDS.filter((f) => changes[f] !== undefined).map((f) => [f, changes[f]]))
  if ('title' in clean) clean.title = String(clean.title).trim()
  await db.transaction('rw', db.goals, db.goalLogs, async () => {
    const current = await db.goals.get(id)
    if (!current) throw new Error('This goal no longer exists.')
    validateGoal({ ...current, ...clean })
    await db.goals.update(id, clean)
    if (clean.progressMode === 'manual' && current.manualProgress !== clean.manualProgress && current.progressMode === 'manual') {
      await log(id, 'progress', 'Progress updated', { from: current.manualProgress, to: clean.manualProgress })
    }
    if (clean.metric && current.metric?.current !== clean.metric.current) {
      await log(id, 'metric', 'Value updated', { from: current.metric?.current, to: clean.metric.current })
    }
  })
}

export async function setGoalStatus(id, status) {
  if (!['active', 'paused', 'completed', 'archived'].includes(status)) throw new Error('Unknown goal status.')
  await db.transaction('rw', db.goals, db.goalLogs, async () => {
    const current = await db.goals.get(id)
    if (!current || current.status === status) return
    await db.goals.update(id, { status, completedAt: status === 'completed' ? Date.now() : status === 'active' ? null : current.completedAt })
    await log(id, 'status', `Status: ${status}`, { from: current.status, to: status })
  })
}

/** Records a new value for a measurable goal. */
export async function recordMetric(id, value) {
  const n = Number(value)
  if (!Number.isFinite(n)) throw new Error('Enter a number.')
  const current = await db.goals.get(id)
  if (!current) throw new Error('This goal no longer exists.')
  await updateGoal(id, { metric: { ...current.metric, current: n } })
}

/** Deletes the goal, its milestones and history. Linked tasks are kept and unlinked. */
export async function deleteGoal(id) {
  await db.transaction('rw', db.goals, db.milestones, db.goalLogs, db.tasks, async () => {
    await db.milestones.where('goalId').equals(id).delete()
    await db.goalLogs.where('goalId').equals(id).delete()
    const tasks = await db.tasks.where('goalId').equals(id).toArray()
    for (const t of tasks) await db.tasks.update(t.id, { goalId: null })
    await db.goals.delete(id)
  })
}

/* ---------------- milestones ---------------- */

export function validateMilestone(m) {
  const title = String(m.title || '').trim()
  if (!title) throw new Error('Give the milestone a title.')
  if (title.length > 300) throw new Error('Keep the title under 300 characters.')
  if (m.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(m.deadline)) throw new Error('The deadline is not valid.')
}

export async function addMilestone(goalId, data) {
  const existing = await db.milestones.where('goalId').equals(goalId).toArray()
  const m = {
    id: uid(),
    goalId,
    title: String(data.title || '').trim(),
    description: data.description || '',
    deadline: data.deadline || null,
    done: false,
    doneAt: null,
    order: existing.reduce((max, x) => Math.max(max, x.order ?? 0), 0) + 1,
  }
  validateMilestone(m)
  await db.transaction('rw', db.milestones, db.goalLogs, async () => {
    await db.milestones.add(m)
    await log(goalId, 'milestone-added', m.title, { refId: m.id })
  })
  return m.id
}

export async function updateMilestone(id, changes) {
  const current = await db.milestones.get(id)
  if (!current) throw new Error('This milestone no longer exists.')
  const clean = {}
  for (const f of ['title', 'description', 'deadline']) if (changes[f] !== undefined) clean[f] = f === 'title' ? String(changes[f]).trim() : changes[f]
  validateMilestone({ ...current, ...clean })
  await db.milestones.update(id, clean)
}

export async function setMilestoneDone(id, done) {
  await db.transaction('rw', db.milestones, db.goalLogs, async () => {
    const m = await db.milestones.get(id)
    if (!m || m.done === done) return
    await db.milestones.update(id, { done, doneAt: done ? Date.now() : null })
    await log(m.goalId, done ? 'milestone-done' : 'milestone-reopened', m.title, { refId: id })
  })
}

export async function deleteMilestone(id) {
  await db.milestones.delete(id)
}

/** Persists a new order (array of milestone ids). Only changed rows are written. */
export async function reorderMilestones(orderedIds) {
  await db.transaction('rw', db.milestones, async () => {
    const rows = await db.milestones.bulkGet(orderedIds)
    for (let i = 0; i < rows.length; i += 1) {
      if (rows[i] && rows[i].order !== i + 1) await db.milestones.update(rows[i].id, { order: i + 1 })
    }
  })
}
