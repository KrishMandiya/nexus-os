import Dexie from 'dexie'
import { installOutbox } from './sync/outbox.js'
import { uid } from './utils.js'
import { todayKey } from './date.js'

/**
 * Local database (IndexedDB via Dexie).
 *
 * Every signed-in account gets its own database (`nexus-os.<uid>`); without
 * Firebase configured the app runs in local-only mode on `nexus-os.local`.
 * Keeping accounts in separate databases means switching accounts on a shared
 * device can never mix records.
 *
 * All primary keys are string ids (`id`). They are generated on the device
 * that creates the record, so the same id identifies the record everywhere
 * once it is synchronised. A few ids are deterministic on purpose so two
 * devices that create "the same" record converge instead of duplicating it:
 *   - habitLogs:  `${habitId}_${YYYY-MM-DD}`  (one log per habit per day)
 *   - journal:    `YYYY-MM-DD`                (one entry per day)
 *   - settings:   the setting key
 *
 * Writes from the UI go through the outbox middleware (./sync/outbox.js),
 * which stamps `updatedAt` and queues the change for cloud sync in the same
 * IndexedDB transaction.
 */

export const SCHEMA_VERSION = 1

/** Tables that mirror Firestore collections under users/{uid}/. */
export const SYNCED_TABLES = [
  'settings',
  'tasks',
  'timeBlocks',
  'focusSessions',
  'habits',
  'habitLogs',
  'goals',
  'milestones',
  'goalLogs',
  'notes',
  'journal',
]

const SCHEMA = {
  settings: 'id',
  tasks: 'id, status, due, priority, category, parentId, goalId, createdAt, completedAt',
  timeBlocks: 'id, date, taskId',
  focusSessions: 'id, taskId, kind, startedAt, endedAt',
  habits: 'id, status, createdAt',
  habitLogs: 'id, habitId, date, [habitId+date]',
  goals: 'id, status, deadline, createdAt',
  milestones: 'id, goalId, order',
  goalLogs: 'id, goalId, at',
  notes: 'id, category, archived, pinned, updatedAt, *tags',
  journal: 'id, date, mood, updatedAt, *tags',
  // Sync bookkeeping — never synchronised themselves.
  _outbox: 'key, table, updatedAt',
  _meta: 'key',
  _conflicts: 'id, table, recordId, at',
}

export let db = null
let currentName = null

export function databaseNameFor(accountId) {
  return accountId ? `nexus-os.${accountId}` : 'nexus-os.local'
}

/** Opens (or reuses) the database for an account and makes it the active `db`. */
export function openDatabase(name, { queue = true } = {}) {
  if (db && currentName === name) return db
  if (db) db.close()
  const instance = new Dexie(name)
  instance.version(SCHEMA_VERSION).stores(SCHEMA)
  installOutbox(instance, new Set(SYNCED_TABLES), { queue })
  db = instance
  currentName = name
  return db
}

/** Swaps the active database instance (used by tests that simulate several devices). */
export function setActiveDatabase(instance) {
  const previous = db
  db = instance
  currentName = instance?.name ?? null
  return previous
}

export function closeDatabase() {
  if (db) db.close()
  db = null
  currentName = null
}

export async function deleteDatabase(name) {
  if (currentName === name) closeDatabase()
  await Dexie.delete(name)
}

/**
 * The Phase 1–2 builds used a single `nexus-os` database filled with
 * development dummy data. It is not migrated (fresh start by design) and is
 * removed once so it does not linger in the browser profile.
 */
export async function removeLegacyDatabase() {
  try {
    if (window.localStorage.getItem('nexus.legacyRemoved') === '1') return
    const names = Dexie.getDatabaseNames ? await Dexie.getDatabaseNames() : []
    if (names.includes('nexus-os')) await Dexie.delete('nexus-os')
    for (const key of ['nexus.section', 'nexus.focus.state']) window.localStorage.removeItem(key)
    window.localStorage.setItem('nexus.legacyRemoved', '1')
  } catch (err) {
    console.warn('[nexus] Could not remove the legacy development database:', err?.message)
  }
}

/* ------------------------------------------------------------------ */
/* Settings (account-wide; device-only prefs live in lib/devicePrefs)  */
/* ------------------------------------------------------------------ */

export const DEFAULT_SETTINGS = {
  onboarded: false,
  userName: '',
  dailyFocusTargetMin: 120,
  pomodoroMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  longBreakEvery: 4,
  autoStartBreaks: true,
  workStart: '09:00',
  workEnd: '18:00',
  hour12: true,
  weekStartsMonday: true,
  widgets: null, // null = defaults
  habitRemindersEnabled: false,
  focusNotifications: true,
}

export async function setSetting(key, value) {
  await db.settings.put({ id: key, value })
}


/* ------------------------------------------------------------------ */
/* Tasks                                                               */
/* ------------------------------------------------------------------ */

export const PRIORITIES = [
  { id: 'urgent', label: 'Urgent', weight: 4 },
  { id: 'high', label: 'High', weight: 3 },
  { id: 'medium', label: 'Medium', weight: 2 },
  { id: 'low', label: 'Low', weight: 1 },
]


/** Fields a task may carry. Anything else (UI-only helpers) is dropped on save. */
const TASK_FIELDS = [
  'id', 'title', 'notes', 'status', 'priority', 'category', 'tags', 'due', 'dueTime',
  'estimateMinutes', 'recurrence', 'doneDates', 'parentId', 'subtaskIds', 'goalId',
  'postponeCount', 'postponedFrom', 'completedAt', 'createdAt', 'updatedAt',
]

function pick(obj, fields) {
  const out = {}
  for (const f of fields) if (obj[f] !== undefined) out[f] = obj[f]
  return out
}

export function makeTask(partial = {}) {
  const now = Date.now()
  return {
    title: '',
    notes: '',
    status: 'active', // 'active' | 'done' | 'archived'
    priority: 'medium',
    category: '',
    tags: [],
    due: null, // 'YYYY-MM-DD'
    dueTime: null, // 'HH:MM'
    estimateMinutes: null,
    recurrence: null, // { freq: 'daily'|'weekly'|'weekdays', interval: 1 }
    doneDates: [], // completion dates for recurring tasks
    parentId: null,
    subtaskIds: [],
    goalId: null,
    postponeCount: 0,
    postponedFrom: null,
    completedAt: null,
    createdAt: now,
    ...pick(partial, TASK_FIELDS),
    id: partial.id || uid(),
  }
}

export function validateTask(task) {
  const title = String(task.title || '').trim()
  if (!title) throw new Error('A task needs a title.')
  if (title.length > 300) throw new Error('Keep the title under 300 characters.')
  if (task.due && !/^\d{4}-\d{2}-\d{2}$/.test(task.due)) throw new Error('The due date is not valid.')
  if (task.dueTime && !/^\d{2}:\d{2}$/.test(task.dueTime)) throw new Error('The due time is not valid.')
  if (task.estimateMinutes != null) {
    const est = Number(task.estimateMinutes)
    if (!Number.isFinite(est) || est < 1 || est > 1440) throw new Error('The estimate must be between 1 and 1440 minutes.')
  }
  if (String(task.notes || '').length > 20000) throw new Error('Notes are limited to 20,000 characters.')
}

export async function addTask(data) {
  const task = makeTask({ ...data, title: String(data.title || '').trim() })
  validateTask(task)
  return db.transaction('rw', db.tasks, async () => {
    await db.tasks.add(task)
    if (task.parentId) {
      const parent = await db.tasks.get(task.parentId)
      if (parent) {
        await db.tasks.update(parent.id, { subtaskIds: [...new Set([...(parent.subtaskIds || []), task.id])] })
      }
    }
    return task.id
  })
}

/** Applies a partial update. Unknown keys are ignored so UI helpers never leak into storage. */
export async function updateTask(id, changes) {
  const clean = pick(changes, TASK_FIELDS.filter((f) => f !== 'id' && f !== 'createdAt' && f !== 'updatedAt'))
  if ('title' in clean) clean.title = String(clean.title).trim()
  const current = await db.tasks.get(id)
  if (!current) throw new Error('This task no longer exists.')
  validateTask({ ...current, ...clean })
  return db.tasks.update(id, clean)
}

/**
 * Deletes a task, its subtasks and the planner blocks that scheduled them.
 * Focus sessions keep their history (the task id simply stops resolving).
 */
export async function deleteTask(id) {
  return db.transaction('rw', db.tasks, db.timeBlocks, async () => {
    const task = await db.tasks.get(id)
    if (!task) return 0
    const childIds = (await db.tasks.where('parentId').equals(id).primaryKeys()).filter(Boolean)
    const ids = [id, ...childIds]
    await db.tasks.bulkDelete(ids)
    await db.timeBlocks.where('taskId').anyOf(ids).delete()
    if (task.parentId) {
      const parent = await db.tasks.get(task.parentId)
      if (parent) {
        await db.tasks.update(parent.id, { subtaskIds: (parent.subtaskIds || []).filter((cid) => cid !== id) })
      }
    }
    return ids.length
  })
}

/**
 * Completes or reopens a task. For a repeating task only the occurrence on
 * `onDate` (default today) is ticked — the series itself stays active.
 */
export async function setTaskDone(id, done, onDate = todayKey()) {
  const task = await db.tasks.get(id)
  if (!task) return
  await db.transaction('rw', db.tasks, db.goalLogs, async () => {
    if (task.recurrence?.freq) {
      const dates = new Set(task.doneDates || [])
      if (done) dates.add(onDate)
      else dates.delete(onDate)
      await db.tasks.update(id, { doneDates: [...dates].sort() })
      return
    }
    await db.tasks.update(id, done ? { status: 'done', completedAt: Date.now() } : { status: 'active', completedAt: null })
    if (task.goalId) {
      await db.goalLogs.add({
        id: uid(),
        goalId: task.goalId,
        at: Date.now(),
        kind: done ? 'task-completed' : 'task-reopened',
        refId: id,
        label: task.title,
      })
    }
  })
}

/* ------------------------------------------------------------------ */
/* Time blocks (planner)                                               */
/* ------------------------------------------------------------------ */

const BLOCK_FIELDS = [
  'id', 'date', 'startMin', 'endMin', 'kind', 'taskId', 'title', 'notes', 'repeat',
  'exceptDates', 'doneDates', 'done', 'locked', 'createdAt',
]

export function makeBlock(partial = {}) {
  return {
    date: null, // 'YYYY-MM-DD' (for repeating blocks: first occurrence)
    startMin: 9 * 60, // minutes from midnight
    endMin: 9 * 60 + 30,
    kind: 'task', // 'task' | 'commitment' | 'break'
    taskId: null,
    title: '', // commitments/breaks; task blocks read the task title
    notes: '',
    repeat: null, // null | 'daily' | 'weekdays' | 'weekly'
    exceptDates: [], // dates a repeating block skips
    doneDates: [], // completion dates for repeating blocks
    done: false,
    locked: false, // a locked block can't be dragged or resized on the timeline
    createdAt: Date.now(),
    ...pick(partial, BLOCK_FIELDS),
    id: partial.id || uid(),
  }
}

export function validateBlock(b) {
  if (!b.date || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) throw new Error('A block needs a valid date.')
  if (!Number.isInteger(b.startMin) || !Number.isInteger(b.endMin)) throw new Error('Block times must be whole minutes.')
  if (b.startMin < 0 || b.endMin > 1440) throw new Error('A block must stay inside one day.')
  if (b.endMin - b.startMin < 5) throw new Error('A block needs at least 5 minutes.')
  if (b.kind === 'task' && !b.taskId) throw new Error('Pick a task for this block.')
  if (b.kind !== 'task' && !String(b.title || '').trim()) throw new Error('Give this block a title.')
}

export async function addBlock(data) {
  const block = makeBlock(data)
  validateBlock(block)
  await db.timeBlocks.add(block)
  return block.id
}

export async function updateBlock(id, changes) {
  const clean = pick(changes, BLOCK_FIELDS.filter((f) => f !== 'id' && f !== 'createdAt'))
  const current = await db.timeBlocks.get(id)
  if (!current) throw new Error('This block no longer exists.')
  validateBlock({ ...current, ...clean })
  return db.timeBlocks.update(id, clean)
}

export async function deleteBlock(id) {
  return db.timeBlocks.delete(id)
}

/**
 * Turns one occurrence of a repeating block into a standalone block with new
 * times, and excludes that date from the series.
 */
export async function detachOccurrence(seriesId, date, times) {
  return db.transaction('rw', db.timeBlocks, async () => {
    const base = await db.timeBlocks.get(seriesId)
    if (!base) throw new Error('This repeating block no longer exists.')
    const single = makeBlock({
      ...base,
      id: undefined,
      date,
      repeat: null,
      exceptDates: [],
      doneDates: [],
      done: false,
      createdAt: Date.now(),
      ...times,
    })
    validateBlock(single)
    await db.timeBlocks.add(single)
    await db.timeBlocks.update(seriesId, { exceptDates: [...new Set([...(base.exceptDates || []), date])] })
    return single.id
  })
}
