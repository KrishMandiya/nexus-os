import { habitsForToday, isDayDone, logsByDate } from './habits.js'
import { dateKey, diffDays, lastNDays, startOfWeek, todayKey } from './date.js'
import { taskOccursOn } from './planner.js'

// A repeating task's due date is only the anchor of its series: it is never
// "overdue" and shows up on the days it occurs, until done for that day.
const isRecurring = (t) => Boolean(t.recurrence?.freq)

/** Done-ness as the user sees it: a repeating task is "done" when today's occurrence is ticked. */
export function isTaskDone(t, today = todayKey()) {
  return isRecurring(t) ? (t.doneDates || []).includes(today) : t.status === 'done'
}

export const PRIORITY_META = {
  urgent: { label: 'Urgent', tone: 'danger', rank: 4 },
  high: { label: 'High', tone: 'warn', rank: 3 },
  medium: { label: 'Medium', tone: 'info', rank: 2 },
  low: { label: 'Low', tone: 'neutral', rank: 1 },
}

export function isActive(t) {
  return t.status !== 'done' && t.status !== 'archived'
}

export function isDoneOn(t, key) {
  if (t.status !== 'done' || !t.completedAt) return false
  return dateKey(new Date(t.completedAt)) === key
}

/** Tasks that belong to "today": due today, overdue and still open, or completed today. */
export function todaysTasks(tasks, today = todayKey()) {
  return tasks.filter((t) => {
    if (isRecurring(t)) return isActive(t) && taskOccursOn(t, today) && !(t.doneDates || []).includes(today)
    if (isDoneOn(t, today)) return true
    if (!t.due) return false
    return diffDays(t.due, today) <= 0 && isActive(t)
  })
}


export function sortByPriority(tasks) {
  return [...tasks].sort((a, b) => {
    const pa = PRIORITY_META[a.priority]?.rank ?? 2
    const pb = PRIORITY_META[b.priority]?.rank ?? 2
    if (pb !== pa) return pb - pa
    if (a.due && b.due) return a.due.localeCompare(b.due)
    if (a.due) return -1
    if (b.due) return 1
    return (a.createdAt || 0) - (b.createdAt || 0)
  })
}

/**
 * Transparent rule-based daily score. Only components with real data are used,
 * and their weights are renormalised so the score is never inflated.
 */
export function productivityScore({ tasks, focusSessions = [], habits = [], habitLogs = [], settings }, today = todayKey()) {
  const weekStartsMonday = settings?.weekStartsMonday !== false
  const parts = []

  const todays = todaysTasks(tasks, today)
  if (todays.length > 0) {
    const done = todays.filter((t) => t.status === 'done').length
    parts.push({
      id: 'tasks',
      label: 'Tasks due today',
      weight: 45,
      ratio: done / todays.length,
      detail: `${done}/${todays.length} completed`,
    })
  }

  const priorityTasks = todays.filter((t) => (PRIORITY_META[t.priority]?.rank ?? 0) >= 3)
  if (priorityTasks.length > 0) {
    const done = priorityTasks.filter((t) => t.status === 'done').length
    parts.push({
      id: 'priority',
      label: 'High-priority tasks',
      weight: 25,
      ratio: done / priorityTasks.length,
      detail: `${done}/${priorityTasks.length} completed`,
    })
  }

  const targetMin = Number(settings?.dailyFocusTargetMin) || 0
  if (targetMin > 0) {
    const minutes = focusSessions
      .filter((s) => s.endedAt && dateKey(new Date(s.endedAt)) === today && s.kind !== 'break')
      .reduce((sum, s) => sum + (s.seconds || 0) / 60, 0)
    parts.push({
      id: 'focus',
      label: 'Focus target',
      weight: 20,
      ratio: Math.min(1, minutes / targetMin),
      detail: `${Math.round(minutes)}m of ${targetMin}m`,
    })
  }

  const scheduled = habitsForToday(habits, habitLogs, today, weekStartsMonday)
  if (scheduled.length > 0) {
    const done = scheduled.filter((h) => isDayDone(h, logsByDate(habitLogs.filter((l) => l.habitId === h.id)), today)).length
    parts.push({
      id: 'habits',
      label: 'Habits',
      weight: 10,
      ratio: done / scheduled.length,
      detail: `${done}/${scheduled.length} completed`,
    })
  }

  const totalWeight = parts.reduce((s, p) => s + p.weight, 0)
  const score = totalWeight === 0 ? null : (parts.reduce((s, p) => s + p.ratio * p.weight, 0) / totalWeight) * 100
  return { score: score === null ? null : Math.round(score), parts, totalWeight }
}

export function weeklyTaskSeries(tasks, days = 7, today = todayKey()) {
  return lastNDays(days, new Date(`${today}T00:00:00`)).map((d) => {
    const key = dateKey(d)
    const completed = tasks.filter((t) => (isRecurring(t) ? (t.doneDates || []).includes(key) : isDoneOn(t, key))).length
    const created = tasks.filter((t) => dateKey(new Date(t.createdAt)) === key).length
    return {
      key,
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      completed,
      created,
    }
  })
}

export function weekProgress(tasks, today = todayKey(), weekStartsMonday = true) {
  const d = new Date(`${today}T00:00:00`)
  const startKey = weekStartsMonday ? dateKey(startOfWeek(d)) : dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()))
  const scoped = tasks.filter((t) => t.due && diffDays(t.due, startKey) >= 0 && diffDays(t.due, startKey) <= 6)
  const done = scoped.filter((t) => t.status === 'done').length
  return { total: scoped.length, done, pct: scoped.length ? (done / scoped.length) * 100 : 0 }
}

export function upcomingDeadlines(tasks, withinDays = 14, today = todayKey()) {
  return tasks
    .filter((t) => isActive(t) && !isRecurring(t) && t.due && diffDays(t.due, today) >= 0 && diffDays(t.due, today) <= withinDays)
    .sort((a, b) => a.due.localeCompare(b.due) || (PRIORITY_META[b.priority]?.rank ?? 0) - (PRIORITY_META[a.priority]?.rank ?? 0))
}

export function overdueTasks(tasks, today = todayKey()) {
  return tasks
    .filter((t) => isActive(t) && !isRecurring(t) && t.due && diffDays(t.due, today) < 0)
    .sort((a, b) => a.due.localeCompare(b.due))
}

export function focusMinutesOn(focusSessions, key) {
  return focusSessions
    .filter((s) => s.endedAt && s.kind !== 'break' && dateKey(new Date(s.endedAt)) === key)
    .reduce((sum, s) => sum + (s.seconds || 0) / 60, 0)
}
