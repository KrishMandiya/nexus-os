import { addBlock, db } from './db.js'
import { addDaysKey, dateKey, diffDays, minutesFromTimeInput, parseKey, todayKey } from './date.js'
import { uid } from './utils.js'
import { PRIORITY_META } from './tasks.js'

/* ------------------------------------------------------------------ */
/* Time helpers (minutes from midnight)                                */
/* ------------------------------------------------------------------ */

export const SNAP_MIN = 5
export const DEFAULT_BLOCK_MIN = 30
const PROBE = new Date(2000, 0, 1)

export function minToTime(min) {
  const m = Math.max(0, Math.min(1439, Math.round(min)))
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

export function formatMin(min, hour12 = true) {
  PROBE.setHours(0, 0, 0, 0)
  PROBE.setMinutes(Math.round(min))
  return PROBE.toLocaleTimeString(
    undefined,
    hour12 ? { hour: 'numeric', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit', hour12: false },
  )
}

export function snap(min, step = SNAP_MIN) {
  return Math.round(min / step) * step
}

export function dayBounds(settings) {
  const start = minutesFromTimeInput(settings.workStart) ?? 9 * 60
  const end = minutesFromTimeInput(settings.workEnd) ?? 18 * 60
  return { start, end: Math.max(start + 60, end) }
}

/**
 * Visible window of the timeline. The full day is the default; working hours
 * and a custom window only change what is *shown*, never stored records.
 */
export function viewBounds(settings) {
  const view = settings.plannerView || 'full'
  if (view === 'work') return dayBounds(settings)
  if (view === 'custom') {
    const start = minutesFromTimeInput(settings.plannerCustomStart) ?? 7 * 60
    const end = minutesFromTimeInput(settings.plannerCustomEnd) ?? 22 * 60
    return { start, end: Math.max(start + 60, end) }
  }
  return { start: 0, end: 24 * 60 }
}

/* ------------------------------------------------------------------ */
/* Recurrence                                                          */
/* ------------------------------------------------------------------ */

export function weekdayOf(key) {
  const d = parseKey(key)
  return d ? d.getDay() : 0
}

/** Does a repeating block (anchored on block.date) occur on `key`? */
export function blockOccursOn(block, key) {
  if (!block.repeat) return block.date === key
  if (block.date > key) return false
  if ((block.exceptDates || []).includes(key)) return false
  if (block.repeat === 'daily') return true
  if (block.repeat === 'weekdays') {
    const day = weekdayOf(key)
    return day >= 1 && day <= 5
  }
  if (block.repeat === 'weekly') return weekdayOf(block.date) === weekdayOf(key)
  return block.date === key
}

/**
 * Is a block done on `key`? A task block follows its task, so completing or
 * reopening the task anywhere (Command Center, Tasks, drawer) shows here too.
 */
export function isBlockDone(block, task, key) {
  if (block.kind === 'task' && task) {
    return task.recurrence?.freq ? (task.doneDates || []).includes(key) : task.status === 'done'
  }
  if (block.repeat) return (block.doneDates || []).includes(key)
  return Boolean(block.done)
}

/** Does a recurring task occur on `key`? Anchored on due date, else creation date. */
export function taskOccursOn(task, key) {
  const rec = task.recurrence
  if (!rec || !rec.freq) return false
  const anchor = task.due || dateKey(new Date(task.createdAt || Date.now()))
  if (anchor > key) return false
  const interval = Math.max(1, Number(rec.interval) || 1)
  const gap = diffDays(key, anchor)
  if (gap < 0) return false
  if (rec.freq === 'daily') return gap % interval === 0
  if (rec.freq === 'weekdays') {
    const day = weekdayOf(key)
    return day >= 1 && day <= 5
  }
  if (rec.freq === 'weekly') return gap % (7 * interval) === 0
  return false
}

/** Effective (visible) blocks for one date, sorted by start. */
export function blocksForDate(blocks, key) {
  return blocks
    .filter((b) => blockOccursOn(b, key))
    .map((b) => ({ ...b, isOccurrence: Boolean(b.repeat) && b.date !== key }))
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
}

/* ------------------------------------------------------------------ */
/* Conflicts & free slots                                              */
/* ------------------------------------------------------------------ */

export function overlaps(a, b) {
  return a.startMin < b.endMin && b.startMin < a.endMin
}

/** Returns [{a, b}] pairs of overlapping blocks. */
export function findConflicts(effectiveBlocks) {
  const sorted = [...effectiveBlocks].sort((x, y) => x.startMin - y.startMin)
  const out = []
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      if (sorted[j].startMin >= sorted[i].endMin) break
      out.push({ a: sorted[i], b: sorted[j] })
    }
  }
  return out
}

export function conflictsWith(block, effectiveBlocks) {
  return effectiveBlocks.filter((b) => b.id !== block.id && overlaps(b, block))
}

/** Gaps inside [dayStart, dayEnd] not covered by busy intervals. */
export function freeSlots(effectiveBlocks, dayStart, dayEnd) {
  const busy = effectiveBlocks
    .map((b) => ({ startMin: Math.max(b.startMin, dayStart), endMin: Math.min(b.endMin, dayEnd) }))
    .filter((b) => b.endMin > b.startMin)
    .sort((a, b) => a.startMin - b.startMin)
  const slots = []
  let cursor = dayStart
  for (const b of busy) {
    if (b.startMin > cursor) slots.push({ startMin: cursor, endMin: b.startMin })
    cursor = Math.max(cursor, b.endMin)
  }
  if (cursor < dayEnd) slots.push({ startMin: cursor, endMin: dayEnd })
  return slots
}

/* ------------------------------------------------------------------ */
/* Candidate tasks                                                     */
/* ------------------------------------------------------------------ */

export function estimateOf(task) {
  const est = Number(task.estimateMinutes)
  return est > 0 ? est : DEFAULT_BLOCK_MIN
}


/** Minutes of a non-recurring task already covered by task blocks on any date. */
export function scheduledMinutesFor(blocks, taskId) {
  return blocks
    .filter((b) => b.kind === 'task' && b.taskId === taskId && !b.repeat)
    .reduce((sum, b) => sum + (b.endMin - b.startMin), 0)
}

/** Minutes of a task's blocks on one date (occurrences of repeating blocks included). */
export function scheduledMinutesOn(blocks, taskId, key) {
  return blocksForDate(blocks, key)
    .filter((b) => b.kind === 'task' && b.taskId === taskId)
    .reduce((sum, b) => sum + (b.endMin - b.startMin), 0)
}

/**
 * Work left for a task. One-off tasks: estimate minus everything scheduled
 * for it. Repeating tasks: each occurrence needs its own time, so it is the
 * estimate minus what is scheduled on that particular date (`key`).
 */
export function remainingMinutes(task, blocks, key) {
  if (task.recurrence?.freq) {
    return key ? Math.max(0, estimateOf(task) - scheduledMinutesOn(blocks, task.id, key)) : estimateOf(task)
  }
  return Math.max(0, estimateOf(task) - scheduledMinutesFor(blocks, task.id))
}

/**
 * Active tasks worth scheduling on `key`:
 * due that day or overdue, or recurring and occurring that day,
 * excluding ones completed for that date or already fully scheduled.
 * Partially scheduled tasks stay eligible with their remaining minutes.
 */
export function candidateTasks(tasks, blocks, key, { includeNoDue = true } = {}) {
  return tasks.filter((t) => {
    if (t.status !== 'active' || t.parentId) return false
    if ((t.doneDates || []).includes(key)) return false
    if (remainingMinutes(t, blocks, key) <= 0) return false
    const recurring = Boolean(t.recurrence?.freq)
    if (recurring) return taskOccursOn(t, key)
    if (t.due) return t.due <= key
    return includeNoDue
  })
}

/** Remaining (unscheduled) work in minutes for a date. */
export function remainingWorkMinutes(tasks, blocks, key) {
  return candidateTasks(tasks, blocks, key).reduce((sum, t) => sum + remainingMinutes(t, blocks, key), 0)
}

/* ------------------------------------------------------------------ */
/* Explainable auto-planning engine                                    */
/* ------------------------------------------------------------------ */

function urgencyScore(task, key) {
  const today = todayKey()
  const priority = PRIORITY_META[task.priority]?.rank ?? 2
  let score = priority * 100
  if (task.due) {
    const untilDue = diffDays(task.due, key)
    if (untilDue < 0) score += 5000 + Math.min(60, -untilDue) * 10 // overdue: most urgent
    else score += Math.max(0, 60 - untilDue * 8)
  }
  if (task.due === today || (!task.due && task.postponeCount > 0)) score += 50
  return score
}

function taskReasons(task, key) {
  const reasons = []
  const priority = PRIORITY_META[task.priority]?.rank ?? 2
  if (priority >= 4) reasons.push('Urgent priority')
  else if (priority === 3) reasons.push('High priority')
  if (task.due) {
    const delta = diffDays(task.due, key)
    if (delta < 0) reasons.push(`Overdue by ${Math.abs(delta)} day${delta === -1 ? '' : 's'}`)
    else if (delta === 0) reasons.push('Due this day')
    else if (delta === 1) reasons.push('Due the next day')
    else reasons.push(`Due in ${delta} days`)
  }
  if (task.recurrence?.freq) reasons.push(`Recurring (${task.recurrence.freq})`)
  if (task.postponeCount > 0) reasons.push(`Postponed ${task.postponeCount}×`)
  return reasons
}

/**
 * Greedy, fully local scheduling for one day. Never touches existing blocks —
 * it only proposes new placements into free slots, each with human-readable
 * reasons. Breaks are inserted when work would otherwise run too long.
 * `simulated` carries placements already proposed for this day by planRange.
 */
function planDay({ key, candidates, blocks, simulated, settings, fromMin = 0, breakEveryMin = 120, breakMin = 10 }) {
  const { start, end } = dayBounds(settings)
  const dayStart = Math.max(start, snap(fromMin))
  const effective = [...blocksForDate(blocks, key), ...simulated.filter((s) => s.date === key)]
  const placed = []
  const breaks = []
  const unplaced = []

  const currentSlots = () => freeSlots([...effective, ...placed, ...breaks], dayStart, end)

  // Minutes of continuous work since the last break end (or day start).
  const lastBreakEnd = () => {
    const prior = [...effective, ...breaks].filter((b) => b.kind === 'break' && b.endMin <= end)
    return prior.length ? Math.max(...prior.map((b) => b.endMin)) : dayStart
  }
  const largestSlot = () =>
    currentSlots().reduce((max, s) => (!max || s.endMin - s.startMin > max.endMin - max.startMin ? s : max), null)

  for (const { task, duration, reasons: baseReasons } of candidates) {
    const slots = currentSlots()
    let chosen = null
    for (const slot of slots) {
      if (slot.endMin - slot.startMin >= duration) {
        chosen = slot
        break
      }
    }
    if (!chosen) {
      const largest = largestSlot()
      unplaced.push({
        task,
        duration,
        reason: largest
          ? `Needs ${duration}m but the largest free slot on ${key} is ${formatMin(largest.startMin)}–${formatMin(largest.endMin)} (${largest.endMin - largest.startMin}m)`
          : `No free time left between ${formatMin(dayStart)} and ${formatMin(end)} on ${key}`,
      })
      continue
    }

    let startMin = snap(chosen.startMin)
    const reasons = [...baseReasons, `Fits the ${chosen.endMin - chosen.startMin}m free slot ${formatMin(chosen.startMin)}–${formatMin(chosen.endMin)}`]

    // Insert a break first if work has been continuous for too long.
    const continuousBefore = startMin - lastBreakEnd()
    if (breakMin > 0 && continuousBefore + duration > breakEveryMin && chosen.endMin - chosen.startMin >= duration + breakMin) {
      breaks.push({
        date: key,
        startMin,
        endMin: startMin + breakMin,
        reason: `${Math.round((continuousBefore + duration) / 5) * 5}m of continuous work would exceed ${breakEveryMin}m — a ${breakMin}m break keeps focus realistic`,
      })
      startMin += breakMin
      reasons.push(`Placed after a ${breakMin}m rest break`)
    }

    if (startMin + duration > chosen.endMin) {
      breaks.pop()
      const largest = largestSlot()
      unplaced.push({
        task,
        duration,
        reason: largest
          ? `Needs ${duration}m plus a rest break but the largest free slot on ${key} is ${formatMin(largest.startMin)}–${formatMin(largest.endMin)}`
          : `No free time left on ${key} once a rest break is included`,
      })
      continue
    }

    placed.push({ date: key, kind: 'task', taskId: task.id, title: task.title, startMin, endMin: startMin + duration, reasons, task })
  }
  return { placed, breaks, unplaced }
}

/** Would `duration` minutes fit on `key` given real blocks plus this plan's proposals? */
function dayHasRoom(blocks, simulated, key, duration, settings) {
  const { start, end } = dayBounds(settings)
  const effective = [...blocksForDate(blocks, key), ...simulated.filter((s) => s.date === key)]
  return freeSlots(effective, start, end).some((s) => s.endMin - s.startMin >= duration)
}

/**
 * Multi-day, explainable planning over [startKey, startKey + days - 1].
 * Tasks land on their due day inside the horizon; a task is pulled earlier
 * only when its due day provably has no room, and never before startKey.
 * Tasks without a deadline fill leftover capacity, ranked last.
 * Existing blocks are treated as immovable commitments.
 */
export function planRange({ startKey, days = 7, tasks, blocks, settings, fromMin = 0, breakEveryMin = 120, breakMin = 10 }) {
  const horizon = Math.max(1, Math.min(14, Math.round(days) || 1))
  const keys = Array.from({ length: horizon }, (_, i) => addDaysKey(startKey, i))
  const lastKey = keys[keys.length - 1]
  const simulated = []
  const placedIds = new Set()
  const dayResults = []

  const seen = new Set()
  const existingConflicts = []
  for (const k of keys) {
    for (const c of findConflicts(blocksForDate(blocks, k))) {
      const id = `${c.a.id}-${c.b.id}`
      if (!seen.has(id)) {
        seen.add(id)
        existingConflicts.push(c)
      }
    }
  }

  const daySpan = dayBounds(settings).end - dayBounds(settings).start
  // One-off tasks are placed once in the horizon; repeating tasks are
  // considered separately on every day they occur (see below).
  const pool = tasks
    .filter((t) => t.status === 'active' && !t.parentId && !t.recurrence?.freq && remainingMinutes(t, blocks) > 0)
    .map((t) => ({ task: t, duration: Math.min(remainingMinutes(t, blocks), daySpan) }))
  const repeating = tasks.filter((t) => t.status === 'active' && !t.parentId && t.recurrence?.freq)
  const unplacedRepeating = []

  const rank = (a, b, key) => urgencyScore(b.task, key) - urgencyScore(a.task, key) || a.duration - b.duration

  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]
    const occurrences = repeating
      .filter((t) => taskOccursOn(t, key) && !(t.doneDates || []).includes(key) && remainingMinutes(t, blocks, key) > 0)
      .map((t) => ({ task: t, duration: Math.min(remainingMinutes(t, blocks, key), daySpan) }))
    const dueNow = [...occurrences, ...pool.filter(({ task }) => !placedIds.has(task.id) && Boolean(task.due) && task.due <= key)]
    // Pull forward only when the due day inside the horizon provably cannot fit the task.
    const pulled = pool.filter(({ task, duration }) => {
      if (placedIds.has(task.id) || !task.due || task.recurrence?.freq) return false
      if (task.due <= key || task.due > lastKey) return false
      return !dayHasRoom(blocks, simulated, task.due, duration, settings)
    })
    const filler = pool.filter(({ task }) => !placedIds.has(task.id) && !task.due && !task.recurrence?.freq)
    const candidates = [
      ...dueNow.sort((a, b) => rank(a, b, key)).map((c) => ({ ...c, reasons: taskReasons(c.task, key) })),
      ...pulled.sort((a, b) => rank(a, b, key)).map((c) => ({ ...c, reasons: [...taskReasons(c.task, key), `Due ${c.task.due} has no room — pulled forward`] })),
      ...filler.sort((a, b) => rank(a, b, key)).map((c) => ({ ...c, reasons: ['No deadline — fills leftover capacity'] })),
    ]
    const res = planDay({ key, candidates, blocks, simulated, settings, fromMin: i === 0 ? fromMin : 0, breakEveryMin, breakMin })
    simulated.push(...res.placed, ...res.breaks)
    res.placed.forEach((p) => !p.task.recurrence?.freq && placedIds.add(p.taskId))
    for (const u of res.unplaced) if (u.task.recurrence?.freq) unplacedRepeating.push({ ...u, date: key })
    dayResults.push({ key, placed: res.placed, breaks: res.breaks, unplaced: res.unplaced })
  }

  const unplaced = [...unplacedRepeating]
  for (const { task, duration } of pool) {
    if (placedIds.has(task.id)) continue
    if (task.due && task.due > lastKey) {
      unplaced.push({
        task,
        duration,
        reason: `Due ${task.due}, beyond this ${horizon}-day horizon (ends ${lastKey}). Open that date or widen the horizon to schedule it.`,
      })
      continue
    }
    const dayHit = dayResults.flatMap((d) => d.unplaced).find((u) => u.task.id === task.id)
    unplaced.push({ task, duration, reason: dayHit ? dayHit.reason : `No free slot of ${duration}m on any day up to ${lastKey}` })
  }

  return {
    startKey,
    lastKey,
    horizon,
    days: dayResults.map((d) => ({ key: d.key, placements: d.placed, breaks: d.breaks })),
    unplaced,
    existingConflicts,
    totals: {
      candidates: pool.length + repeating.length,
      placedMinutes: simulated.filter((s) => s.kind === 'task').reduce((s, p) => s + (p.endMin - p.startMin), 0),
      unplacedMinutes: unplaced.reduce((s, u) => s + u.duration, 0),
    },
  }
}

/**
 * Writes a proposed plan into the database. Re-checks every placement against
 * the *current* blocks at apply time and skips anything that would overlap —
 * existing schedules are never overwritten or removed.
 */
export async function applyPlan(plan) {
  const current = await db.timeBlocks.toArray()
  const applied = []
  const skipped = []
  const staged = []
  const items = []
  const dayList = plan.days || [{ key: plan.key, placements: plan.placements || [], breaks: plan.breaks || [] }]
  for (const day of dayList) {
    for (const b of day.breaks || []) items.push({ ...b, date: day.key, kind: 'break' })
    for (const p of day.placements || []) items.push({ ...p, date: day.key, kind: p.kind || 'task' })
  }
  for (const item of items) {
    const candidate = { startMin: item.startMin, endMin: item.endMin }
    const effective = [...blocksForDate(current, item.date), ...staged.filter((s) => s.date === item.date)]
    const clash = effective.find((b) => overlaps(b, candidate))
    if (clash) {
      skipped.push({ item, reason: `Now overlaps "${clash.title || 'existing block'}" (${formatMin(clash.startMin)}–${formatMin(clash.endMin)}) on ${item.date}` })
      continue
    }
    staged.push({ ...candidate, date: item.date })
    const id = await addBlock({
      date: item.date,
      startMin: item.startMin,
      endMin: item.endMin,
      kind: item.kind,
      taskId: item.taskId ?? null,
      title: item.kind === 'task' ? '' : item.kind === 'break' ? 'Break' : item.title || '',
    })
    applied.push({ ...item, id })
  }
  return { applied, skipped }
}

/* ------------------------------------------------------------------ */
/* Day summary                                                         */
/* ------------------------------------------------------------------ */

export function daySummary(blocks, tasks, key, bounds) {
  const { start, end } = bounds
  const effective = blocksForDate(blocks, key)
  const within = effective.filter((b) => b.endMin > start && b.startMin < end)
  const scheduledMin = within.reduce((s, b) => s + (Math.min(b.endMin, end) - Math.max(b.startMin, start)), 0)
  return {
    effective,
    scheduledMin,
    freeMin: Math.max(0, end - start - scheduledMin),
    remainingMin: remainingWorkMinutes(tasks, blocks, key),
    conflicts: findConflicts(effective),
    taskBlocks: within.filter((b) => b.kind === 'task'),
    breakBlocks: within.filter((b) => b.kind === 'break'),
  }
}

/** Completing a block: recurring blocks/tasks log the date, single ones flip done. */
export async function completeBlock(block, task, key = block.date) {
  return db.transaction('rw', db.timeBlocks, db.tasks, db.goalLogs, async () => {
    const base = await db.timeBlocks.get(block.id)
    if (!base) return
    if (base.repeat) {
      await db.timeBlocks.update(base.id, { doneDates: [...new Set([...(base.doneDates || []), key])] })
    } else {
      await db.timeBlocks.update(base.id, { done: true })
    }
    if (block.kind === 'task' && task) {
      const current = await db.tasks.get(task.id)
      if (!current) return
      if (current.recurrence?.freq) {
        await db.tasks.update(current.id, { doneDates: [...new Set([...(current.doneDates || []), key])] })
      } else if (current.status !== 'done') {
        await db.tasks.update(current.id, { status: 'done', completedAt: Date.now() })
        if (current.goalId) {
          await db.goalLogs.add({ id: uid(), goalId: current.goalId, at: Date.now(), kind: 'task-completed', refId: current.id, label: current.title })
        }
      }
    }
  })
}

export async function uncompleteBlock(block, task, key = block.date) {
  return db.transaction('rw', db.timeBlocks, db.tasks, db.goalLogs, async () => {
    const base = await db.timeBlocks.get(block.id)
    if (!base) return
    if (base.repeat) {
      await db.timeBlocks.update(base.id, { doneDates: (base.doneDates || []).filter((d) => d !== key) })
    } else {
      await db.timeBlocks.update(base.id, { done: false })
    }
    if (block.kind === 'task' && task) {
      const current = await db.tasks.get(task.id)
      if (!current) return
      if (current.recurrence?.freq) {
        await db.tasks.update(current.id, { doneDates: (current.doneDates || []).filter((d) => d !== key) })
      } else if (current.status === 'done') {
        await db.tasks.update(current.id, { status: 'active', completedAt: null })
        if (current.goalId) {
          await db.goalLogs.add({ id: uid(), goalId: current.goalId, at: Date.now(), kind: 'task-reopened', refId: current.id, label: current.title })
        }
      }
    }
  })
}
