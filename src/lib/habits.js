import { db } from './db.js'
import { addDaysKey, parseKey, todayKey } from './date.js'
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
/* Bounded calendar walks                                              */
/* ------------------------------------------------------------------ */

// The streak and consistency maths below walk the calendar. A habit can come
// from a backup file or another device without passing validateHabit, so the
// walks count days as whole numbers (never by comparing key strings), accept
// only real 'YYYY-MM-DD' dates, and skip every stretch where nothing can change
// (paused or archived time, days without a check-in). Their work grows with the
// habit's own records, never with how long ago it started.

const DAY_MS = 86400000

/** 'YYYY-MM-DD' (years 1000–9999) → days since 1970-01-01, or null if it is not a real date. */
function dayNumber(key) {
  const m = typeof key === 'string' ? /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(key) : null
  if (!m) return null
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const d = new Date(t)
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? t / DAY_MS : null
}

const LAST_DAY = dayNumber('9999-12-31')

/** Day number → the same 'YYYY-MM-DD' key dateKey gives for that calendar day. */
function dayKey(n) {
  const d = new Date(n * DAY_MS)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/** 0 = Sunday, like Date#getDay (1970-01-01 was a Thursday). */
const weekdayOf = (n) => (((n + 4) % 7) + 7) % 7

const weekStartOf = (n, weekStartsMonday) => n - (weekStartsMonday ? (weekdayOf(n) + 6) % 7 : weekdayOf(n))

/**
 * What the walks need, checked once per call: start and today as day numbers,
 * the weekdays the schedule can fall on, and the paused time (pauses plus the
 * archived tail) merged into sorted [from, to) spans with open days between
 * them. null when one of the habit's dates is not a real date — only a damaged
 * or crafted record has one — and the maths then reports nothing for it.
 */
function walkPlan(habit, today) {
  const start = dayNumber(habit.startDate)
  const end = dayNumber(today)
  const ranges = habit.pausedRanges || []
  if (start == null || end == null || !Array.isArray(ranges)) return null
  const s = habit.schedule || { type: 'daily' }
  const weekdays = [0, 1, 2, 3, 4, 5, 6].filter((d) => s.type !== 'days' || (s.days || []).includes(d))
  const spans = ranges.map((r) => [dayNumber(r?.from), r?.to == null ? Infinity : dayNumber(r.to)])
  if (habit.archivedAt) spans.push([dayNumber(habit.archivedAt), Infinity])
  if (spans.some(([from, to]) => from == null || to == null)) return null
  const paused = []
  for (const [from, to] of spans.filter(([from, to]) => to > from).sort((a, b) => a[0] - b[0])) {
    const last = paused[paused.length - 1]
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else paused.push([from, to])
  }
  return { start, end, weekdays, paused }
}

/** The paused span holding day n, or null (binary search). */
function pausedAt(plan, n) {
  let lo = 0
  let hi = plan.paused.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const [from, to] = plan.paused[mid]
    if (n < from) hi = mid - 1
    else if (n >= to) lo = mid + 1
    else return plan.paused[mid]
  }
  return null
}

/** isScheduledDay on a day number. */
const scheduledOn = (plan, n) => n >= plan.start && !pausedAt(plan, n) && plan.weekdays.includes(weekdayOf(n))

/** The first day from n on that is not paused (Infinity if a pause never ends). */
const openDayFrom = (plan, n) => pausedAt(plan, n)?.[1] ?? n

/** The last day up to n that is not paused. */
const openDayBefore = (plan, n) => {
  const span = pausedAt(plan, n)
  return span ? span[0] - 1 : n
}

/**
 * Sorted day numbers in [from, to] (inside years 1000–9999) whose check-ins
 * meet the target. Reads whichever is shorter: the days or the log.
 */
function doneDays(habit, byDate, from, to) {
  const out = []
  if (to - from < byDate.size) {
    for (let n = from; n <= to; n += 1) if (isDayDone(habit, byDate, dayKey(n))) out.push(n)
    return out
  }
  const fromKey = dayKey(from)
  const toKey = dayKey(to)
  for (const key of byDate.keys()) {
    if (!(key >= fromKey && key <= toKey)) continue
    const n = dayNumber(key)
    if (n != null && isDayDone(habit, byDate, key)) out.push(n)
  }
  return out.sort((a, b) => a - b)
}

/** weekSummary on a day number. */
function weekAt(plan, habit, byDate, weekStart) {
  let eligible = 0
  let done = 0
  for (let n = weekStart; n < weekStart + 7; n += 1) {
    if (!scheduledOn(plan, n)) continue
    eligible += 1
    if (isDayDone(habit, byDate, dayKey(n))) done += 1
  }
  const target = Math.min(Math.max(1, habit.schedule?.timesPerWeek || 1), eligible)
  return { eligible, done, target, met: eligible > 0 && done >= target, inProgress: plan.end >= weekStart && plan.end <= weekStart + 6 }
}

/** How many days in [a, b] fall on one of `weekdays`. */
function countWeekdays(weekdays, a, b) {
  const days = b - a + 1
  let count = Math.floor(days / 7) * weekdays.length
  for (let i = 0; i < days % 7; i += 1) if (weekdays.includes(weekdayOf(a + i))) count += 1
  return count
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
  const plan = walkPlan(habit, today)
  if (!plan) return 0
  if (isWeekly(habit)) {
    let streak = 0
    let week = weekStartOf(plan.end, weekStartsMonday)
    const firstWeek = weekStartOf(plan.start, weekStartsMonday)
    while (week >= firstWeek) {
      const w = weekAt(plan, habit, byDate, week)
      if (w.eligible === 0) {
        // Paused all week: step over the whole pause at once.
        week = weekStartOf(openDayBefore(plan, week - 1), weekStartsMonday)
        continue
      }
      if (w.met) streak += 1
      else if (!w.inProgress) break
      week -= 7
    }
    return streak
  }
  if (!plan.weekdays.length) return 0 // no day is ever scheduled
  let streak = 0
  for (let n = plan.end; n >= plan.start; n -= 1) {
    const span = pausedAt(plan, n)
    if (span) {
      n = span[0] // the loop then steps to the day before the pause
      continue
    }
    if (!plan.weekdays.includes(weekdayOf(n))) continue
    if (isDayDone(habit, byDate, dayKey(n))) streak += 1
    else if (n !== plan.end) break
  }
  return streak
}

export function longestStreak(habit, logs, today = todayKey(), weekStartsMonday = true) {
  const byDate = logsByDate(logs)
  if (!habit.startDate || today < habit.startDate) return 0
  const plan = walkPlan(habit, today)
  if (!plan) return 0
  // A weekly target also counts check-ins later in the current week.
  const lastDay = isWeekly(habit) ? Math.min(weekStartOf(plan.end, weekStartsMonday) + 6, LAST_DAY) : plan.end
  const done = doneDays(habit, byDate, plan.start, lastDay)
  let next = 0
  // With no run going, nothing changes before the next completed day: jump to it.
  const nextDone = (n) => {
    while (next < done.length && done[next] < n) next += 1
    return next < done.length ? done[next] : null
  }
  let best = 0
  let run = 0
  if (isWeekly(habit)) {
    for (let week = weekStartOf(plan.start, weekStartsMonday); week <= plan.end; week += 7) {
      if (run === 0) {
        const d = nextDone(week)
        if (d == null) break
        week = weekStartOf(d, weekStartsMonday)
        if (week > plan.end) break
      }
      const w = weekAt(plan, habit, byDate, week)
      if (w.eligible === 0) {
        // Paused all week: step over the whole pause at once.
        const open = openDayFrom(plan, week + 7)
        if (open === Infinity) break
        week = weekStartOf(open, weekStartsMonday) - 7
        continue
      }
      if (w.met) best = Math.max(best, (run += 1))
      else if (!w.inProgress) run = 0
    }
    return best
  }
  for (let n = plan.start; n <= plan.end; n += 1) {
    if (run === 0) {
      const d = nextDone(n)
      if (d == null || d > plan.end) break
      n = d
    }
    const span = pausedAt(plan, n)
    if (span) {
      n = span[1] - 1 // the loop then steps to the day the pause ends
      continue
    }
    if (!plan.weekdays.includes(weekdayOf(n))) continue
    if (isDayDone(habit, byDate, dayKey(n))) best = Math.max(best, (run += 1))
    else if (n !== plan.end) run = 0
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
  const plan = walkPlan(habit, today)
  const s = dayNumber(start)
  const e = dayNumber(end)
  if (!plan || s == null || e == null) return { done: 0, expected: 0, rate: null }

  if (isWeekly(habit)) {
    // Weeks holding the start, a pause edge, a check-in or today are summed one
    // by one. Every other week in range is open all week with no check-in (its
    // full target expected) or paused all week (nothing), so each run of them
    // between two such weeks is counted in one step.
    const first = weekStartOf(s, weekStartsMonday)
    const last = weekStartOf(e, weekStartsMonday)
    const checkIns = doneDays(habit, byDate, Math.max(first, plan.start), Math.min(last + 6, LAST_DAY))
    const marks = [plan.start, plan.end, ...checkIns, ...plan.paused.flat()].filter(Number.isFinite)
    const summed = [...new Set(marks.map((n) => weekStartOf(n, weekStartsMonday)))].filter((w) => w >= first && w <= last).sort((a, b) => a - b)
    const fullTarget = Math.min(Math.max(1, habit.schedule?.timesPerWeek || 1), 7)
    let done = 0
    let expected = 0
    let week = first
    for (const ws of [...summed, last + 7]) {
      if (ws > week && !pausedAt(plan, week)) expected += ((ws - week) / 7) * fullTarget
      if (ws > last) break
      week = ws + 7
      const w = weekAt(plan, habit, byDate, ws)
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

  // Scheduled days in [s, e]: counted per open stretch between the pauses.
  let expected = 0
  let n = s
  for (const [from, to] of plan.paused) {
    if (to <= n) continue
    if (from > e) break
    if (from > n) expected += countWeekdays(plan.weekdays, n, from - 1)
    n = to
    if (n > e) break
  }
  if (n <= e) expected += countWeekdays(plan.weekdays, n, e)
  let done = 0
  for (const d of doneDays(habit, byDate, s, e)) if (scheduledOn(plan, d)) done += 1
  if (e === plan.end && scheduledOn(plan, e) && !isDayDone(habit, byDate, today)) expected -= 1 // today, not done yet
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


