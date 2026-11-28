import Dexie from 'dexie'

/**
 * Single Dexie database for the whole app.
 * The schema is declared up-front so later phases add features without
 * risky migrations over existing user data.
 */
export const db = new Dexie('nexus-os')

db.version(1).stores({
  // &key  -> unique primary key (settings are a key/value store)
  settings: '&key',
  tasks:
    '++id, title, status, due, dueTime, priority, category, parentId, createdAt, updatedAt, completedAt, scheduledStart, demo, [status+due], [status+priority]',
  focusSessions: '++id, taskId, kind, startedAt, endedAt, seconds, demo',
  habits: '++id, name, archived, createdAt, demo',
  habitLogs: '++id, &[habitId+date], habitId, date',
  goals: '++id, title, horizon, status, createdAt, deadline, demo',
  notes: '++id, title, pinned, category, createdAt, updatedAt, demo, *tags',
  journal: '++id, &date, createdAt, mood',
  xpEvents: '++id, kind, at, amount, demo',
  achievements: '&key',
})

// Phase 2: adds a new table only — existing records are untouched.
db.version(2).stores({
  timeBlocks: '++id, date, startMin, endMin, kind, taskId, repeat, done, createdAt, updatedAt, demo',
})

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export const DEFAULT_SETTINGS = {
  onboarded: false,
  userName: '',
  theme: 'dark', // 'dark' | 'light' | 'system'
  accent: '99 102 241', // "r g b"
  sidebarCollapsed: false,
  dailyFocusTargetMin: 120,
  pomodoroMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  longBreakEvery: 4,
  workStart: '09:00',
  workEnd: '18:00',
  plannerView: 'full', // 'full' | 'work' | 'custom'
  plannerCustomStart: '07:00',
  plannerCustomEnd: '22:00',
  hour12: true,
  weekStartsMonday: true,
  widgets: null, // null = defaults
  demoDataLoaded: false,
}

export async function getSetting(key, fallback) {
  const row = await db.settings.get(key)
  return row ? row.value : fallback
}

export async function setSetting(key, value) {
  await db.settings.put({ key, value, updatedAt: Date.now() })
}

export async function getAllSettings() {
  const rows = await db.settings.toArray()
  const out = {}
  for (const row of rows) out[row.key] = row.value
  return { ...DEFAULT_SETTINGS, ...out }
}

/* ------------------------------------------------------------------ */
/* Task factory                                                        */
/* ------------------------------------------------------------------ */

export const PRIORITIES = [
  { id: 'urgent', label: 'Urgent', weight: 4 },
  { id: 'high', label: 'High', weight: 3 },
  { id: 'medium', label: 'Medium', weight: 2 },
  { id: 'low', label: 'Low', weight: 1 },
]

export const PRIORITY_WEIGHT = Object.fromEntries(PRIORITIES.map((p) => [p.id, p.weight]))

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
    scheduledStart: null, // epoch ms (planner, Phase 2)
    scheduledEnd: null,
    estimateMinutes: null,
    recurrence: null, // { freq: 'daily'|'weekly'|'weekdays', interval: 1 }
    doneDates: [], // completion dates for recurring tasks ('YYYY-MM-DD')
    parentId: null,
    subtaskIds: [],
    postponeCount: 0,
    postponedFrom: null,
    completedAt: null,
    demo: false,
    createdAt: now,
    updatedAt: now,
    ...partial,
  }
}

export async function addTask(data) {
  const task = makeTask(data)
  if (!task.title.trim()) throw new Error('A task needs a title.')
  const id = await db.tasks.add(task)
  if (task.parentId) {
    const parent = await db.tasks.get(task.parentId)
    if (parent) {
      await db.tasks.update(parent.id, {
        subtaskIds: [...(parent.subtaskIds || []), id],
        updatedAt: Date.now(),
      })
    }
  }
  return id
}

export async function updateTask(id, changes) {
  return db.tasks.update(id, { ...changes, updatedAt: Date.now() })
}

export async function deleteTask(id) {
  return db.transaction('rw', db.tasks, async () => {
    const task = await db.tasks.get(id)
    if (!task) return 0
    const childIds = (task.subtaskIds || []).filter(Boolean)
    await db.tasks.bulkDelete([id, ...childIds])
    if (task.parentId) {
      const parent = await db.tasks.get(task.parentId)
      if (parent) {
        await db.tasks.update(parent.id, {
          subtaskIds: (parent.subtaskIds || []).filter((cid) => cid !== id),
          updatedAt: Date.now(),
        })
      }
    }
    return childIds.length + 1
  })
}

export async function setTaskDone(id, done) {
  const changes = done ? { status: 'done', completedAt: Date.now() } : { status: 'active', completedAt: null }
  return updateTask(id, changes)
}

/* ------------------------------------------------------------------ */
/* Time blocks (Phase 2 planner)                                       */
/* ------------------------------------------------------------------ */

export function makeBlock(partial = {}) {
  const now = Date.now()
  return {
    date: null, // 'YYYY-MM-DD' (for repeating blocks: first occurrence)
    startMin: 9 * 60, // minutes from midnight
    endMin: 9 * 60 + 30,
    kind: 'task', // 'task' | 'commitment' | 'break'
    taskId: null,
    title: '', // used by commitments/breaks; task blocks read the task title
    notes: '',
    repeat: null, // null | 'daily' | 'weekdays' | 'weekly'
    exceptDates: [], // dates a repeating block skips
    doneDates: [], // completion dates for repeating blocks
    done: false,
    demo: false,
    createdAt: now,
    updatedAt: now,
    ...partial,
  }
}

export async function addBlock(data) {
  return db.timeBlocks.add(makeBlock(data))
}

export async function updateBlock(id, changes) {
  return db.timeBlocks.update(id, { ...changes, updatedAt: Date.now() })
}

export async function deleteBlock(id) {
  return db.timeBlocks.delete(id)
}

/* ------------------------------------------------------------------ */
/* Backup / restore (Phase 6 uses the same primitives)                 */
/* ------------------------------------------------------------------ */

export const TABLE_NAMES = [
  'settings',
  'tasks',
  'timeBlocks',
  'focusSessions',
  'habits',
  'habitLogs',
  'goals',
  'notes',
  'journal',
  'xpEvents',
  'achievements',
]

export async function exportAllData() {
  const payload = { app: 'NEXUS OS', version: 1, exportedAt: new Date().toISOString(), data: {} }
  for (const name of TABLE_NAMES) payload.data[name] = await db.table(name).toArray()
  return payload
}

export async function importAllData(payload, { replace = false } = {}) {
  if (!payload || typeof payload !== 'object' || !payload.data) {
    throw new Error('This file is not a NEXUS OS backup.')
  }
  await db.transaction('rw', TABLE_NAMES.map((n) => db.table(n)), async () => {
    for (const name of TABLE_NAMES) {
      const rows = payload.data[name]
      if (!Array.isArray(rows)) continue
      if (replace) await db.table(name).clear()
      await db.table(name).bulkPut(rows)
    }
  })
}

export async function clearDemoData() {
  await db.transaction('rw', TABLE_NAMES.map((n) => db.table(n)), async () => {
    for (const name of TABLE_NAMES) {
      const table = db.table(name)
      if (table.schema.fields.some((f) => f.name === 'demo')) {
        // Booleans are not valid IndexedDB keys, so the `demo` index is empty;
        // query by value instead of where('demo').equals(true).
        await table.filter((row) => row.demo === true || row.demo === 1).delete()
      }
    }
    await setSetting('demoDataLoaded', false)
  })
}
