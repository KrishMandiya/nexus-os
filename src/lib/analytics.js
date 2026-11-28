import { addDaysKey, dateKey, diffDays, parseKey, todayKey } from './date.js'
import { completionRate, currentStreak, longestStreak } from './habits.js'
import { computeGoalProgress, deadlineState } from './goals.js'
import { blocksForDate } from './planner.js'

/**
 * Life Analytics — every number here is computed from stored records.
 *
 * Three kinds of time are kept apart and labelled as such:
 *   recorded  — focus sessions that actually happened (focusSessions)
 *   scheduled — time blocked on the planner (timeBlocks)
 *   estimated — the estimate typed on a task (estimateMinutes)
 * Estimates are never presented as time actually spent.
 *
 * All ranges are inclusive local-date keys [from, to].
 */

export const RANGE_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
  { id: 'custom', label: 'Custom' },
]

export function resolveRange(preset, custom = {}, today = todayKey()) {
  if (preset === 'today') return { from: today, to: today }
  if (preset === '7d') return { from: addDaysKey(today, -6), to: today }
  if (preset === 'month') return { from: `${today.slice(0, 7)}-01`, to: today }
  if (preset === 'custom' && custom.from && custom.to) {
    return custom.from <= custom.to ? { from: custom.from, to: custom.to } : { from: custom.to, to: custom.from }
  }
  return { from: addDaysKey(today, -29), to: today }
}

export function daysIn(from, to) {
  const out = []
  for (let k = from; k <= to; k = addDaysKey(k, 1)) out.push(k)
  return out
}

/** The same-length period immediately before [from, to]. */
export function previousRange({ from, to }) {
  const len = diffDays(to, from) + 1
  return { from: addDaysKey(from, -len), to: addDaysKey(from, -1) }
}

const keyOf = (ms) => dateKey(new Date(ms))
const inRange = (key, { from, to }) => key >= from && key <= to
const focusOnly = (sessions) => sessions.filter((s) => s.kind !== 'break' && s.endedAt)

/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

/**
 * Every task completion as a local date key: a one-off task counts once, on
 * the day it was completed; a repeating task counts once for each day it was
 * ticked off. Subtasks and archived tasks are left out.
 */
export function completionDays(tasks) {
  const out = []
  for (const t of tasks) {
    if (t.parentId || t.status === 'archived') continue
    if (t.recurrence?.freq) out.push(...(t.doneDates || []))
    else if (t.status === 'done' && t.completedAt) out.push(keyOf(t.completedAt))
  }
  return out
}

export function taskStats(tasks, range, today = todayKey()) {
  const top = tasks.filter((t) => !t.parentId && t.status !== 'archived')
  const completed = top.filter((t) => !t.recurrence?.freq && t.status === 'done' && t.completedAt && inRange(keyOf(t.completedAt), range))
  const created = top.filter((t) => t.createdAt && inRange(keyOf(t.createdAt), range))
  // A repeating task's due date is only its series anchor, so it never counts as due or overdue.
  const dueInRange = top.filter((t) => !t.recurrence?.freq && t.due && inRange(t.due, range) && t.due <= today)
  const dueDone = dueInRange.filter((t) => t.status === 'done')
  const pending = top.filter((t) => t.status === 'active')
  const overdue = pending.filter((t) => !t.recurrence?.freq && t.due && t.due < today)
  return {
    // Completions in the period, repeating-task days included (matches the charts).
    completed: completionDays(tasks).filter((k) => inRange(k, range)).length,
    created: created.length,
    pending: pending.length,
    overdue: overdue.length,
    dueCount: dueInRange.length,
    // Of tasks that fell due in the period (up to today), how many are done.
    completionRate: dueInRange.length ? dueDone.length / dueInRange.length : null,
    completedEstimateMin: completed.reduce((s, t) => s + (Number(t.estimateMinutes) || 0), 0),
    completedList: completed,
  }
}

/** Completions per weekday (0 = Sunday) over the range. */
export function completionsByWeekday(tasks, range) {
  const counts = [0, 0, 0, 0, 0, 0, 0]
  for (const k of completionDays(tasks)) {
    if (inRange(k, range)) counts[parseKey(k).getDay()] += 1
  }
  return counts
}

/* ------------------------------------------------------------------ */
/* Focus                                                               */
/* ------------------------------------------------------------------ */

export function focusStats(sessions, range) {
  const list = focusOnly(sessions).filter((s) => inRange(keyOf(s.endedAt), range))
  const totalMin = list.reduce((s, x) => s + (x.seconds || 0) / 60, 0)
  const days = daysIn(range.from, range.to)
  const activeDays = new Set(list.map((s) => keyOf(s.endedAt)))
  return {
    totalMin,
    sessions: list.length,
    avgMin: list.length ? totalMin / list.length : 0,
    longestMin: list.reduce((m, s) => Math.max(m, (s.seconds || 0) / 60), 0),
    activeDays: activeDays.size,
    consistency: days.length ? activeDays.size / days.length : 0,
    perDayAvgMin: days.length ? totalMin / days.length : 0,
  }
}

/** Recorded focus minutes per hour of day, split across hour boundaries. */
export function focusByHour(sessions, range) {
  const hours = Array(24).fill(0)
  for (const s of focusOnly(sessions)) {
    if (!inRange(keyOf(s.endedAt), range)) continue
    let start = s.startedAt
    const end = Math.min(s.endedAt, s.startedAt + (s.seconds || 0) * 1000 + 1) // paused time not counted
    while (start < end) {
      const d = new Date(start)
      const nextHour = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime()
      const sliceEnd = Math.min(end, nextHour)
      hours[d.getHours()] += (sliceEnd - start) / 60000
      start = sliceEnd
    }
  }
  return hours
}

/** Monthly recorded focus totals for the last `months` months (ending this month). */
export function monthlyFocus(sessions, months = 6, today = todayKey()) {
  const [y, m] = today.split('-').map(Number)
  const out = []
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(y, m - 1 - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    out.push({ key, label: d.toLocaleDateString(undefined, { month: 'short' }), minutes: 0 })
  }
  const idx = new Map(out.map((o, i) => [o.key, i]))
  for (const s of focusOnly(sessions)) {
    const i = idx.get(keyOf(s.endedAt).slice(0, 7))
    if (i !== undefined) out[i].minutes += (s.seconds || 0) / 60
  }
  return out.map((o) => ({ ...o, minutes: Math.round(o.minutes) }))
}

/* ------------------------------------------------------------------ */
/* Daily series                                                        */
/* ------------------------------------------------------------------ */

export function dailySeries({ tasks, sessions, habits, habitLogs }, range, today = todayKey(), weekStartsMonday = true) {
  const days = daysIn(range.from, range.to)
  const completedBy = new Map()
  for (const k of completionDays(tasks)) completedBy.set(k, (completedBy.get(k) || 0) + 1)
  const createdBy = new Map()
  for (const t of tasks) {
    if (t.parentId || t.status === 'archived') continue
    if (t.createdAt) createdBy.set(keyOf(t.createdAt), (createdBy.get(keyOf(t.createdAt)) || 0) + 1)
  }
  const focusBy = new Map()
  for (const s of focusOnly(sessions)) focusBy.set(keyOf(s.endedAt), (focusBy.get(keyOf(s.endedAt)) || 0) + (s.seconds || 0) / 60)
  const logsBy = new Map()
  for (const l of habitLogs) {
    if (!logsBy.has(l.habitId)) logsBy.set(l.habitId, [])
    logsBy.get(l.habitId).push(l)
  }
  const tracked = habits.filter((h) => h.status !== 'archived' || h.archivedAt)
  return days.map((key) => {
    let done = 0
    let expected = 0
    for (const h of tracked) {
      const r = completionRate(h, logsBy.get(h.id) || [], key, key, today, weekStartsMonday)
      if (h.schedule?.type === 'weekly') continue // weekly targets are not per-day expectations
      done += r.done
      expected += r.expected
    }
    const d = parseKey(key)
    return {
      key,
      label: days.length > 14 ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }),
      completed: completedBy.get(key) || 0,
      created: createdBy.get(key) || 0,
      focusMin: Math.round(focusBy.get(key) || 0),
      habitRate: expected ? Math.round((done / expected) * 100) : null,
    }
  })
}

/* ------------------------------------------------------------------ */
/* Habits                                                              */
/* ------------------------------------------------------------------ */

export function habitStats(habits, habitLogs, range, today = todayKey(), weekStartsMonday = true) {
  const logsBy = new Map()
  for (const l of habitLogs) {
    if (!logsBy.has(l.habitId)) logsBy.set(l.habitId, [])
    logsBy.get(l.habitId).push(l)
  }
  const rows = habits
    .filter((h) => h.status !== 'archived' || (h.archivedAt && h.archivedAt >= range.from))
    .map((h) => {
      const logs = logsBy.get(h.id) || []
      const r = completionRate(h, logs, range.from, range.to, today, weekStartsMonday)
      return { habit: h, ...r, current: currentStreak(h, logs, today, weekStartsMonday), longest: longestStreak(h, logs, today, weekStartsMonday) }
    })
  const done = rows.reduce((s, r) => s + r.done, 0)
  const expected = rows.reduce((s, r) => s + r.expected, 0)
  return { rows, overall: expected ? done / expected : null, done, expected }
}

/* ------------------------------------------------------------------ */
/* Goals                                                               */
/* ------------------------------------------------------------------ */

export function goalStats(goals, milestones, tasks, range, today = todayKey()) {
  const active = goals.filter((g) => g.status === 'active')
  const completedInRange = goals.filter((g) => g.status === 'completed' && g.completedAt && inRange(keyOf(g.completedAt), range))
  const completedAll = goals.filter((g) => g.status === 'completed').length
  const decided = goals.filter((g) => g.status !== 'archived' || g.completedAt).length
  const msDoneInRange = milestones.filter((m) => m.done && m.doneAt && inRange(keyOf(m.doneAt), range)).length
  const msTotal = milestones.filter((m) => goals.some((g) => g.id === m.goalId && g.status !== 'archived')).length
  const msDone = milestones.filter((m) => m.done && goals.some((g) => g.id === m.goalId && g.status !== 'archived')).length
  const withState = active.map((g) => ({ goal: g, progress: computeGoalProgress(g, milestones, tasks), deadline: deadlineState(g, today) }))
  return {
    active: active.length,
    completedInRange: completedInRange.length,
    completionRate: decided ? completedAll / decided : null,
    milestonesDoneInRange: msDoneInRange,
    milestoneProgress: msTotal ? msDone / msTotal : null,
    msDone,
    msTotal,
    delayed: withState.filter((x) => x.deadline?.kind === 'overdue'),
    upcoming: withState.filter((x) => x.deadline && x.deadline.kind !== 'overdue' && x.deadline.days <= 30).sort((a, b) => a.goal.deadline.localeCompare(b.goal.deadline)),
    rows: withState,
  }
}

/* ------------------------------------------------------------------ */
/* Time distribution                                                   */
/* ------------------------------------------------------------------ */

/**
 * Recorded focus minutes by task category, scheduled planner minutes by
 * category, and the estimated minutes of tasks completed in the range.
 */
export function timeByCategory({ tasks, sessions, blocks }, range) {
  const taskById = new Map(tasks.map((t) => [t.id, t]))
  const cat = (taskId) => taskById.get(taskId)?.category || (taskId ? 'Uncategorised' : 'No task linked')
  const recorded = new Map()
  for (const s of focusOnly(sessions)) {
    if (!inRange(keyOf(s.endedAt), range)) continue
    const c = cat(s.taskId)
    recorded.set(c, (recorded.get(c) || 0) + (s.seconds || 0) / 60)
  }
  const scheduled = new Map()
  for (const key of daysIn(range.from, range.to)) {
    for (const b of blocksForDate(blocks, key)) {
      const c = b.kind === 'task' ? cat(b.taskId) : b.kind === 'break' ? 'Breaks' : 'Commitments'
      scheduled.set(c, (scheduled.get(c) || 0) + (b.endMin - b.startMin))
    }
  }
  const estimated = new Map()
  for (const t of tasks) {
    if (t.parentId || t.status !== 'done' || !t.completedAt || !t.estimateMinutes) continue
    if (!inRange(keyOf(t.completedAt), range)) continue
    const c = t.category || 'Uncategorised'
    estimated.set(c, (estimated.get(c) || 0) + Number(t.estimateMinutes))
  }
  const toRows = (m) => [...m.entries()].map(([category, minutes]) => ({ category, minutes: Math.round(minutes) })).sort((a, b) => b.minutes - a.minutes)
  return { recorded: toRows(recorded), scheduled: toRows(scheduled), estimated: toRows(estimated) }
}

/**
 * Estimated vs recorded time for tasks completed in the range that have both
 * an estimate and at least one linked focus session.
 */
export function estimateAccuracy(tasks, sessions, range) {
  const focusByTask = new Map()
  for (const s of focusOnly(sessions)) if (s.taskId) focusByTask.set(s.taskId, (focusByTask.get(s.taskId) || 0) + (s.seconds || 0) / 60)
  const rows = tasks
    .filter((t) => !t.parentId && t.status === 'done' && t.completedAt && inRange(keyOf(t.completedAt), range) && t.estimateMinutes && focusByTask.get(t.id))
    .map((t) => ({ task: t, estimated: Number(t.estimateMinutes), recorded: Math.round(focusByTask.get(t.id)) }))
  const est = rows.reduce((s, r) => s + r.estimated, 0)
  const rec = rows.reduce((s, r) => s + r.recorded, 0)
  return { rows, estimated: est, recorded: rec, ratio: est ? rec / est : null }
}

/* ------------------------------------------------------------------ */
/* Insights — each one states the data it is based on                  */
/* ------------------------------------------------------------------ */

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`)

export function insights(data, range, today = todayKey(), weekStartsMonday = true) {
  const out = []
  const { tasks, sessions, habits, habitLogs, goals, milestones } = data

  const byDay = completionsByWeekday(tasks, range)
  const totalDone = byDay.reduce((a, b) => a + b, 0)
  if (totalDone >= 5) {
    const best = byDay.indexOf(Math.max(...byDay))
    out.push({ id: 'best-day', tone: 'accent', title: `${WEEKDAY[best]} is your most productive day`, basis: `${byDay[best]} of ${totalDone} tasks completed in this period were finished on a ${WEEKDAY[best]}.` })
  }

  const hs = habitStats(habits, habitLogs, range, today, weekStartsMonday)
  const consistent = hs.rows.filter((r) => r.expected >= 3 && r.rate !== null).sort((a, b) => b.rate - a.rate)
  if (consistent.length && consistent[0].rate >= 0.6) {
    const top = consistent[0]
    out.push({ id: 'habit', tone: 'ok', title: `"${top.habit.name}" is your most consistent habit`, basis: `${top.done} of ${top.expected} scheduled check-ins completed (${Math.round(top.rate * 100)}%).` })
  }
  if (consistent.length) {
    const weakest = consistent[consistent.length - 1]
    if ((consistent.length > 1 || weakest.rate < 0.6) && weakest.rate < 0.5) {
      out.push({ id: 'habit-weak', tone: 'warn', title: `"${weakest.habit.name}" needs attention`, basis: `Only ${weakest.done} of ${weakest.expected} scheduled check-ins completed (${Math.round(weakest.rate * 100)}%).` })
    }
  }

  const cur = focusStats(sessions, range)
  const prevRange = previousRange(range)
  const prev = focusStats(sessions, prevRange)
  if (cur.totalMin > 0 && prev.totalMin > 0) {
    const change = (cur.totalMin - prev.totalMin) / prev.totalMin
    if (Math.abs(change) >= 0.1) {
      out.push({
        id: 'focus-trend',
        tone: change > 0 ? 'ok' : 'warn',
        title: `Focus time is ${change > 0 ? 'up' : 'down'} ${Math.round(Math.abs(change) * 100)}%`,
        basis: `${fmtMin(cur.totalMin)} recorded this period vs ${fmtMin(prev.totalMin)} in the previous ${diffDays(range.to, range.from) + 1} days.`,
      })
    }
  }

  const hours = focusByHour(sessions, range)
  const focusTotal = hours.reduce((a, b) => a + b, 0)
  if (focusTotal >= 60) {
    const peak = hours.indexOf(Math.max(...hours))
    const label = new Date(2000, 0, 1, peak).toLocaleTimeString(undefined, { hour: 'numeric' })
    out.push({ id: 'peak-hour', tone: 'accent', title: `You focus most around ${label}`, basis: `${fmtMin(hours[peak])} of ${fmtMin(focusTotal)} recorded focus fell in that hour.` })
  }

  const postponed = tasks.filter((t) => t.status === 'active' && (t.postponeCount || 0) >= 2).sort((a, b) => b.postponeCount - a.postponeCount)
  if (postponed.length) {
    out.push({
      id: 'postponed',
      tone: 'warn',
      title: `${postponed.length} task${postponed.length === 1 ? ' keeps' : 's keep'} getting postponed`,
      basis: postponed.slice(0, 3).map((t) => `"${t.title}" (${t.postponeCount}×)`).join(', ') + '. Consider breaking them down or dropping them.',
    })
  }

  const gs = goalStats(goals, milestones, tasks, range, today)
  for (const x of gs.upcoming.filter((u) => u.deadline.days <= 14 && u.progress.pct < 50).slice(0, 2)) {
    out.push({ id: `goal-${x.goal.id}`, tone: 'warn', title: `"${x.goal.title}" is due soon`, basis: `${x.deadline.label} and ${Math.round(x.progress.pct)}% complete.` })
  }
  for (const x of gs.delayed.slice(0, 2)) {
    out.push({ id: `goal-late-${x.goal.id}`, tone: 'danger', title: `"${x.goal.title}" is past its deadline`, basis: `${x.deadline.label}, ${Math.round(x.progress.pct)}% complete.` })
  }

  const acc = estimateAccuracy(tasks, sessions, range)
  if (acc.rows.length >= 3 && acc.ratio) {
    out.push({
      id: 'estimates',
      tone: Math.abs(acc.ratio - 1) < 0.2 ? 'ok' : 'accent',
      title: acc.ratio > 1.2 ? 'Tasks take longer than you estimate' : acc.ratio < 0.8 ? 'You finish faster than you estimate' : 'Your estimates are accurate',
      basis: `${acc.rows.length} completed tasks with linked focus sessions: ${fmtMin(acc.estimated)} estimated vs ${fmtMin(acc.recorded)} recorded.`,
    })
  }

  return out
}
