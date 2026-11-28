import { db } from './db.js'
import { addDaysKey, dateKey, diffDays, parseKey, todayKey } from './date.js'
import { uid } from './utils.js'

/**
 * Habits — data model and all streak / consistency maths.
 *
 * habit = {
 *   id, name, description, category, icon, color,
 *   kind: 'build' | 'quit',             // "quit" habits are checked off on days you avoided it
 *   schedule: { type: 'daily' }
 *           | { type: 'days', days: [0..6] }          // specific weekdays (0 = Sunday)
 *           | { type: 'weekly', timesPerWeek: 1..7 }  // any days, N per week
 *   dailyTarget: 1..50,                  // check-ins needed for a day to count (e.g. 8 glasses)
 *   unit: '',                            // optional label for the target ("glasses")
 *   startDate: 'YYYY-MM-DD',
 *   status: 'active' | 'paused' | 'archived',
 *   pausedRanges: [{ from, to|null }],   // [from, to) — days inside are neither done nor missed
 *   archivedAt: 'YYYY-MM-DD' | null,
 *   reminder: { enabled, time: 'HH:MM' },
 * }
 * habitLog = { id: `${habitId}_${date}`, habitId, date, count, note }
 *
 * All dates are local calendar keys, so a timezone change never moves a
 * completion to another day.
 */

export const HABIT_ICONS = ['activity', 'book', 'droplet', 'dumbbell', 'brain', 'moon', 'sun', 'heart', 'pen', 'leaf', 'coffee', 'music', 'shield', 'star', 'code', 'wallet']
export const HABIT_COLORS = ['#6366f1', '#8b5cf6', '#3b82f6', '#06b6d4', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#f43f5e', '#ec4899']

export const logId = (habitId, date) => `${habitId}_${date}`

/* ------------------------------------------------------------------ */
/* Scheduling                                                          */
/* ------------------------------------------------------------------ */

export function weekStartKey(key, weekStartsMonday = true) {
  const d = parseKey(key)
  const shift = weekStartsMonday ? (d.getDay() + 6) % 7 : d.getDay()
  return addDaysKey(key, -shift)
}

export function isPausedOn(habit, key) {
  if (habit.archivedAt && key >= habit.archivedAt) return true
  return (habit.pausedRanges || []).some((r) => key >= r.from && (r.to == null || key < r.to))
}

/** Is the habit expected (or, for weekly targets, eligible) on this day? */
export function isScheduledDay(habit, key) {
  if (!habit.startDate || key < habit.startDate) return false
  if (isPausedOn(habit, key)) return false
  const s = habit.schedule || { type: 'daily' }
  if (s.type === 'days') return (s.days || []).includes(parseKey(key).getDay())
  return true // daily, and weekly (any day counts toward the week)
}

export function isWeekly(habit) {
  return habit.schedule?.type === 'weekly'
}

export function targetFor(habit) {
  return Math.max(1, Number(habit.dailyTarget) || 1)
}

export function logsByDate(logs) {
  const map = new Map()
  for (const l of logs) map.set(l.date, l)
  return map
}

export function isDayDone(habit, byDate, key) {
  return (byDate.get(key)?.count || 0) >= targetFor(habit)
}

/**
 * Status of one calendar day for display:
 * 'done' | 'missed' | 'pending' (today, not done yet) | 'unscheduled' | 'paused' | 'future' | 'before' | 'optional' (weekly habit day not done)
 */
export function dayStatus(habit, byDate, key, today = todayKey()) {
  if (key > today) return 'future'
  if (!habit.startDate || key < habit.startDate) return 'before'
  if (isPausedOn(habit, key)) return 'paused'
  if (isDayDone(habit, byDate, key)) return 'done'
  if (!isScheduledDay(habit, key)) return 'unscheduled'
  if (key === today) return 'pending'
  return isWeekly(habit) ? 'optional' : 'missed'
}

/* ------------------------------------------------------------------ */
/* Weekly-target helpers                                               */
/* ------------------------------------------------------------------ */

function weekSummary(habit, byDate, weekStart, today) {
  let eligible = 0
  let done = 0
  for (let i = 0; i < 7; i += 1) {
    const key = addDaysKey(weekStart, i)
    if (!isScheduledDay(habit, key)) continue
    eligible += 1
    if (isDayDone(habit, byDate, key)) done += 1
  }
  const target = Math.min(Math.max(1, habit.schedule?.timesPerWeek || 1), eligible)
  const weekEnd = addDaysKey(weekStart, 6)
  return { eligible, done, target, met: eligible > 0 && done >= target, inProgress: today >= weekStart && today <= weekEnd }
}

/* ------------------------------------------------------------------ */
/* Streaks                                                             */
/* ------------------------------------------------------------------ */

/**
 * Current streak. Days for daily / weekday habits, weeks for weekly targets.
 * Rest days and paused days are skipped (they neither extend nor break a
 * streak). Today only counts once it is done — not doing it *yet* never
 * breaks the streak.
 */
export function currentStreak(habit, logs, today = todayKey(), weekStartsMonday = true) {
  const byDate = logsByDate(logs)
  if (!habit.startDate || today < habit.startDate) return 0
  if (isWeekly(habit)) {
    let streak = 0
    let week = weekStartKey(today, weekStartsMonday)
    const firstWeek = weekStartKey(habit.startDate, weekStartsMonday)
    while (week >= firstWeek) {
      const w = weekSummary(habit, byDate, week, today)
      if (w.eligible === 0) {
        week = addDaysKey(week, -7)
        continue
      }
      if (w.met) streak += 1
      else if (!w.inProgress) break
      week = addDaysKey(week, -7)
    }
    return streak
  }
  let streak = 0
  for (let key = today; key >= habit.startDate; key = addDaysKey(key, -1)) {
    if (!isScheduledDay(habit, key)) continue
    if (isDayDone(habit, byDate, key)) streak += 1
    else if (key !== today) break
  }
  return streak
}

export function longestStreak(habit, logs, today = todayKey(), weekStartsMonday = true) {
  const byDate = logsByDate(logs)
  if (!habit.startDate || today < habit.startDate) return 0
  let best = 0
  let run = 0
  if (isWeekly(habit)) {
    for (let week = weekStartKey(habit.startDate, weekStartsMonday); week <= today; week = addDaysKey(week, 7)) {
      const w = weekSummary(habit, byDate, week, today)
      if (w.eligible === 0) continue
      if (w.met) best = Math.max(best, (run += 1))
      else if (!w.inProgress) run = 0
    }
    return best
  }
  for (let key = habit.startDate; key <= today; key = addDaysKey(key, 1)) {
    if (!isScheduledDay(habit, key)) continue
    if (isDayDone(habit, byDate, key)) best = Math.max(best, (run += 1))
    else if (key !== today) run = 0
  }
  return best
}

/* ------------------------------------------------------------------ */
/* Consistency                                                         */
/* ------------------------------------------------------------------ */

/**
 * Completion rate over [fromKey, toKey] (clamped to start date and today).
 * Daily / weekday habits: completed scheduled days ÷ scheduled days.
 * Weekly habits: Σ min(done, target) ÷ Σ target over the weeks in range;
 * the current week only counts what is already done.
 * Today counts only if it is already done. Returns { done, expected, rate|null }.
 */
export function completionRate(habit, logs, fromKey, toKey, today = todayKey(), weekStartsMonday = true) {
  const byDate = logsByDate(logs)
  const start = habit.startDate > fromKey ? habit.startDate : fromKey
  const end = toKey < today ? toKey : today
  if (!habit.startDate || end < start) return { done: 0, expected: 0, rate: null }

  if (isWeekly(habit)) {
    let done = 0
    let expected = 0
    for (let week = weekStartKey(start, weekStartsMonday); week <= end; week = addDaysKey(week, 7)) {
      const w = weekSummary(habit, byDate, week, today)
      if (w.eligible === 0) continue
      const capped = Math.min(w.done, w.target)
      if (w.inProgress && !w.met) {
        done += capped
        expected += capped // unfinished current week neither helps nor hurts
        continue
      }
      done += capped
      expected += w.target
    }
    return { done, expected, rate: expected ? done / expected : null }
  }

  let done = 0
  let expected = 0
  for (let key = start; key <= end; key = addDaysKey(key, 1)) {
    if (!isScheduledDay(habit, key)) continue
    const isDone = isDayDone(habit, byDate, key)
    if (key === today && !isDone) continue
    expected += 1
    if (isDone) done += 1
  }
  return { done, expected, rate: expected ? done / expected : null }
}

/** Is the habit due on `key` and not done yet? (Used by Today lists and reminders.) */
export function isDueToday(habit, logs, key = todayKey(), weekStartsMonday = true) {
  if (habit.status !== 'active' || !isScheduledDay(habit, key)) return false
  const byDate = logsByDate(logs)
  if (isDayDone(habit, byDate, key)) return false
  if (isWeekly(habit)) {
    const w = weekSummary(habit, byDate, weekStartKey(key, weekStartsMonday), key)
    return !w.met
  }
  return true
}

/** Habits that should appear on today's list (scheduled, or weekly with the target not yet met). */
export function habitsForToday(habits, logs, key = todayKey(), weekStartsMonday = true) {
  return habits.filter((h) => {
    if (h.status !== 'active' || !isScheduledDay(h, key)) return false
    if (!isWeekly(h)) return true
    const hl = logs.filter((l) => l.habitId === h.id)
    const byDate = logsByDate(hl)
    if (isDayDone(h, byDate, key)) return true
    return !weekSummary(h, byDate, weekStartKey(key, weekStartsMonday), key).met
  })
}

export function weekProgress(habit, logs, key = todayKey(), weekStartsMonday = true) {
  return weekSummary(habit, logsByDate(logs), weekStartKey(key, weekStartsMonday), key)
}

export function scheduleLabel(habit) {
  const s = habit.schedule || { type: 'daily' }
  if (s.type === 'days') {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    const days = [...(s.days || [])].sort()
    if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return 'Weekdays'
    if (days.length === 2 && days.includes(0) && days.includes(6)) return 'Weekends'
    return days.map((d) => names[d]).join(', ')
  }
  if (s.type === 'weekly') return `${s.timesPerWeek || 1}× per week`
  return 'Every day'
}

/* ------------------------------------------------------------------ */
/* CRUD                                                                */
/* ------------------------------------------------------------------ */

export function validateHabit(h) {
  const name = String(h.name || '').trim()
  if (!name) throw new Error('Give the habit a name.')
  if (name.length > 120) throw new Error('Keep the name under 120 characters.')
  if (String(h.description || '').length > 2000) throw new Error('The description is limited to 2,000 characters.')
  const s = h.schedule || {}
  if (!['daily', 'days', 'weekly'].includes(s.type)) throw new Error('Choose how often this habit happens.')
  if (s.type === 'days' && !(s.days || []).length) throw new Error('Pick at least one day of the week.')
  if (s.type === 'weekly' && !(s.timesPerWeek >= 1 && s.timesPerWeek <= 7)) throw new Error('Times per week must be between 1 and 7.')
  const target = Number(h.dailyTarget)
  if (!Number.isInteger(target) || target < 1 || target > 50) throw new Error('The daily target must be a whole number from 1 to 50.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.startDate || '')) throw new Error('Choose a valid start date.')
  if (h.reminder?.enabled && !/^\d{2}:\d{2}$/.test(h.reminder.time || '')) throw new Error('Choose a reminder time.')
}

const HABIT_FIELDS = ['name', 'description', 'category', 'icon', 'color', 'kind', 'schedule', 'dailyTarget', 'unit', 'startDate', 'reminder']

export function makeHabit(partial = {}) {
  return {
    id: uid(),
    name: '',
    description: '',
    category: '',
    icon: 'activity',
    color: HABIT_COLORS[0],
    kind: 'build',
    schedule: { type: 'daily' },
    dailyTarget: 1,
    unit: '',
    startDate: todayKey(),
    status: 'active',
    pausedRanges: [],
    archivedAt: null,
    reminder: { enabled: false, time: '08:00' },
    order: Date.now(),
    ...Object.fromEntries(HABIT_FIELDS.filter((f) => partial[f] !== undefined).map((f) => [f, partial[f]])),
  }
}

export async function addHabit(data) {
  const habit = makeHabit({ ...data, name: String(data.name || '').trim() })
  validateHabit(habit)
  await db.habits.add(habit)
  return habit.id
}

export async function updateHabit(id, changes) {
  const clean = Object.fromEntries(HABIT_FIELDS.filter((f) => changes[f] !== undefined).map((f) => [f, changes[f]]))
  if ('name' in clean) clean.name = String(clean.name).trim()
  const current = await db.habits.get(id)
  if (!current) throw new Error('This habit no longer exists.')
  validateHabit({ ...current, ...clean })
  await db.habits.update(id, clean)
}

export async function pauseHabit(id, from = todayKey()) {
  const h = await db.habits.get(id)
  if (!h || h.status !== 'active') return
  await db.habits.update(id, { status: 'paused', pausedRanges: [...(h.pausedRanges || []), { from, to: null }] })
}

export async function resumeHabit(id, on = todayKey()) {
  const h = await db.habits.get(id)
  if (!h || h.status !== 'paused') return
  const ranges = (h.pausedRanges || []).map((r) => (r.to == null ? { ...r, to: on } : r)).filter((r) => r.to > r.from)
  await db.habits.update(id, { status: 'active', pausedRanges: ranges })
}

export async function archiveHabit(id, on = todayKey()) {
  const h = await db.habits.get(id)
  if (!h) return
  const ranges = (h.pausedRanges || []).map((r) => (r.to == null ? { ...r, to: on } : r)).filter((r) => r.to > r.from)
  await db.habits.update(id, { status: 'archived', archivedAt: on, pausedRanges: ranges })
}

export async function unarchiveHabit(id, on = todayKey()) {
  const h = await db.habits.get(id)
  if (!h || h.status !== 'archived') return
  // The archived period becomes a pause so it is not counted as missed.
  const ranges = h.archivedAt && h.archivedAt < on ? [...(h.pausedRanges || []), { from: h.archivedAt, to: on }] : h.pausedRanges || []
  await db.habits.update(id, { status: 'active', archivedAt: null, pausedRanges: ranges })
}

/** Deletes the habit and all of its check-ins. */
export async function deleteHabit(id) {
  await db.transaction('rw', db.habits, db.habitLogs, async () => {
    await db.habitLogs.where('habitId').equals(id).delete()
    await db.habits.delete(id)
  })
}

/**
 * Sets the number of check-ins for a day. 0 removes the log. One log per
 * habit per day (deterministic id), so double clicks or two devices never
 * create duplicates.
 */
export async function setHabitCount(habit, date, count, today = todayKey()) {
  if (date > today) throw new Error('You cannot check in a future day.')
  if (date < habit.startDate) throw new Error('That day is before this habit started.')
  if (isPausedOn(habit, date)) throw new Error('The habit was paused on that day.')
  const value = Math.max(0, Math.min(targetFor(habit) * 4, Math.round(count)))
  const id = logId(habit.id, date)
  if (value === 0) {
    await db.habitLogs.delete(id)
    return
  }
  const existing = await db.habitLogs.get(id)
  await db.habitLogs.put({ id, habitId: habit.id, date, count: value, note: existing?.note || '' })
}

/**
 * Adds `delta` check-ins atomically (reads the stored count inside the
 * transaction), so rapid taps never lose increments to stale UI state.
 */
export async function incrementHabitCount(habit, date, delta, today = todayKey()) {
  if (date > today) throw new Error('You cannot check in a future day.')
  if (date < habit.startDate) throw new Error('That day is before this habit started.')
  if (isPausedOn(habit, date)) throw new Error('The habit was paused on that day.')
  const id = logId(habit.id, date)
  await db.transaction('rw', db.habitLogs, async () => {
    const existing = await db.habitLogs.get(id)
    const value = Math.max(0, Math.min(targetFor(habit) * 4, (existing?.count || 0) + delta))
    if (value === 0) {
      if (existing) await db.habitLogs.delete(id)
      return
    }
    await db.habitLogs.put({ id, habitId: habit.id, date, count: value, note: existing?.note || '' })
  })
}

/** One-tap toggle: complete the day (full target) or undo it. */
export async function toggleHabitDay(habit, date, today = todayKey()) {
  const existing = await db.habitLogs.get(logId(habit.id, date))
  const done = (existing?.count || 0) >= targetFor(habit)
  await setHabitCount(habit, date, done ? 0 : targetFor(habit), today)
  return !done
}

export function daysBetween(fromKey, toKey) {
  const out = []
  for (let k = fromKey; k <= toKey; k = addDaysKey(k, 1)) out.push(k)
  return out
}

export { dateKey, diffDays }
