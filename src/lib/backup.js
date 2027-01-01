import { SCHEMA_VERSION, SYNCED_TABLES, db } from './db.js'

/**
 * Backup and restore.
 *
 * A backup is a single JSON file with every synced table. Restoring goes
 * through the normal write path, so restored records are also uploaded to the
 * cloud and reach the account's other devices.
 *
 *  merge   — adds records that are missing and replaces older versions;
 *            never removes anything and never overwrites a newer record.
 *  replace — deletes all current records (on every device, via sync) and
 *            loads the backup.
 */

export const BACKUP_FORMAT = 2
const MAX_RECORDS_PER_TABLE = 100000
const MAX_STRING = 250000

export async function exportAllData() {
  const data = {}
  for (const name of SYNCED_TABLES) data[name] = await db.table(name).toArray()
  return { app: 'NEXUS OS', format: BACKUP_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), data }
}

export function backupFileName(date = new Date()) {
  return `nexus-os-backup-${date.toISOString().slice(0, 10)}.json`
}

export function downloadJson(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v)
const str = (v, max = MAX_STRING) => typeof v === 'string' && v.length <= max
const optStr = (v, max) => v == null || str(v, max)
const dateKey = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const optDate = (v) => v == null || dateKey(v)
const num = (v) => typeof v === 'number' && Number.isFinite(v)
const optNum = (v) => v == null || num(v)
// Ids the app creates (UUIDs, dates, `<habitId>_<date>`, setting keys) only use
// these characters. Anything else (e.g. "/") is not a valid cloud document id.
const validId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(v)
const bool = (v) => typeof v === 'boolean'
const int = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max
const timeOfDay = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v)

/**
 * Account settings (DEFAULT_SETTINGS in db.js) with the type and range the
 * app's own inputs allow (sections/Settings.jsx, onboarding). The app uses
 * these values as they are, so a restored file may not bring in other types
 * or sizes. Keys this version does not know are not restored.
 */
const SETTING_VALUES = {
  onboarded: bool,
  userName: (v) => str(v, 200),
  dailyFocusTargetMin: int(0, 960),
  pomodoroMin: int(1, 180),
  shortBreakMin: int(1, 60),
  longBreakMin: int(1, 90),
  longBreakEvery: int(2, 12),
  autoStartBreaks: bool,
  workStart: timeOfDay,
  workEnd: timeOfDay,
  hour12: bool,
  weekStartsMonday: bool,
  widgets: (v) => v === null || (isObj(v) && Object.keys(v).length <= 50 && Object.values(v).every(bool)),
  habitRemindersEnabled: bool,
  focusNotifications: bool,
}

/** Per-table record checks. Each returns an error string or null. */
const CHECKS = {
  settings: (r) => (!Object.hasOwn(SETTING_VALUES, r.id) ? 'unknown setting' : !SETTING_VALUES[r.id](r.value) ? 'setting with an invalid value' : null),
  tasks: (r) => (!str(r.title, 300) || !r.title.trim() ? 'task without a valid title' : !optDate(r.due) ? 'task with an invalid due date' : !optNum(r.estimateMinutes) ? 'task with an invalid estimate' : null),
  timeBlocks: (r) => (!dateKey(r.date) || !num(r.startMin) || !num(r.endMin) || r.endMin <= r.startMin ? 'time block with invalid times' : null),
  focusSessions: (r) => (!num(r.startedAt) || !num(r.endedAt) || !num(r.seconds) || r.seconds < 0 ? 'focus session with invalid times' : null),
  habits: (r) => (!str(r.name, 120) || !r.name.trim() ? 'habit without a name' : null),
  habitLogs: (r) => (!str(r.habitId, 200) || !dateKey(r.date) ? 'habit log with an invalid habit or date' : null),
  goals: (r) => (!str(r.title, 200) || !r.title.trim() ? 'goal without a title' : !optDate(r.deadline) ? 'goal with an invalid deadline' : null),
  milestones: (r) => (!str(r.goalId, 200) || !str(r.title, 300) ? 'milestone without a goal or title' : null),
  goalLogs: (r) => (!str(r.goalId, 200) || !num(r.at) ? 'goal history entry with invalid data' : null),
  notes: (r) => (!optStr(r.title, 300) || !optStr(r.body) ? 'note with invalid text' : null),
  journal: (r) => (!dateKey(r.id) || r.date !== r.id ? 'journal entry with an invalid date' : null),
}

/**
 * Checks a parsed backup file. Returns { ok, counts, errors, skipped } where
 * invalid records are listed and excluded rather than failing the whole file.
 */
export function validateBackup(payload) {
  if (!isObj(payload) || payload.app !== 'NEXUS OS' || !isObj(payload.data)) {
    return { ok: false, errors: ['This file is not a NEXUS OS backup.'], counts: {}, clean: null }
  }
  if (payload.format !== BACKUP_FORMAT) {
    return {
      ok: false,
      errors: ['This backup was made by an older development build (numeric record ids) and cannot be restored into this version.'],
      counts: {},
      clean: null,
    }
  }
  const errors = []
  const counts = {}
  const clean = {}
  let skipped = 0
  for (const name of SYNCED_TABLES) {
    const rows = payload.data[name]
    if (rows === undefined) continue
    if (!Array.isArray(rows)) {
      errors.push(`"${name}" is not a list.`)
      continue
    }
    if (rows.length > MAX_RECORDS_PER_TABLE) {
      errors.push(`"${name}" has more records than this version supports.`)
      continue
    }
    const seen = new Set()
    clean[name] = []
    for (const row of rows) {
      const problem = !isObj(row) || !validId(row.id) ? 'record without a valid id' : seen.has(row.id) ? 'duplicate record id' : CHECKS[name](row)
      if (problem) {
        skipped += 1
        if (errors.length < 20) errors.push(`${name}: ${problem}`)
        continue
      }
      seen.add(row.id)
      const { serverUpdatedAt: _s, deleted: _d, ...rest } = row
      clean[name].push(rest)
    }
    counts[name] = clean[name].length
  }
  return { ok: true, counts, errors, skipped, clean }
}

export async function importBackup(clean, { mode = 'merge' } = {}) {
  const tables = SYNCED_TABLES.filter((n) => Array.isArray(clean[n]))
  let written = 0
  let keptNewer = 0
  await db.transaction('rw', SYNCED_TABLES.map((n) => db.table(n)), async () => {
    if (mode === 'replace') {
      for (const name of SYNCED_TABLES) await db.table(name).clear()
    }
    for (const name of tables) {
      const table = db.table(name)
      let rows = clean[name]
      if (mode === 'merge' && rows.length) {
        const existing = await table.bulkGet(rows.map((r) => r.id))
        rows = rows.filter((r, i) => {
          const cur = existing[i]
          if (cur && (cur.updatedAt || 0) >= (r.updatedAt || 0)) {
            keptNewer += 1
            return false
          }
          return true
        })
      }
      if (rows.length) await table.bulkPut(rows)
      written += rows.length
    }
  })
  return { written, keptNewer }
}

/** Deletes every record in the account (propagates to other devices). Keeps onboarding done. */
export async function eraseAllData() {
  await db.transaction('rw', [...SYNCED_TABLES.map((n) => db.table(n)), db._conflicts], async () => {
    for (const name of SYNCED_TABLES) await db.table(name).clear()
    await db._conflicts.clear()
    await db.settings.put({ id: 'onboarded', value: true })
  })
}
