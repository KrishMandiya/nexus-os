import { useSyncExternalStore } from 'react'
import { db } from './db.js'
import { chime } from './audio.js'
import { formatClock } from './utils.js'

/**
 * Persistent focus engine.
 *
 * All timing is timestamp-based (never interval counting), so the timer stays
 * accurate through route changes, tab throttling and page refreshes:
 *  - running  -> `endsAt` epoch drives the countdown
 *  - paused   -> `remainingSec` is frozen; paused time is never counted
 *  - refresh  -> state is restored from localStorage; a phase that ended while
 *                the app was closed is recorded with its true end time and the
 *                engine goes idle (no phantom phases run while away).
 *
 * State is stored per account ("scope") and kept consistent across tabs via
 * the `storage` event, so pausing in one tab pauses everywhere.
 *
 * Session ids are deterministic (`fs_<phaseStartedAt>`): if two tabs both
 * notice the same phase ending, they write the same record instead of two.
 */

const DEFAULT_SETTINGS = {
  pomodoroMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  longBreakEvery: 4,
  autoStartBreaks: true,
  focusNotifications: true,
}

/**
 * Pomodoros per long-break cycle, bounded to the range Settings allows (2-12).
 * The stored value may come from a restored backup or another device, and the
 * Focus Room renders one dot per pomodoro, so it must never be unbounded. Only
 * number and string values are converted (that cannot throw); anything else,
 * or a non-finite result, falls back to the default.
 */
export function longBreakCycle(value) {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(n) ? Math.min(12, Math.max(2, Math.round(n))) : DEFAULT_SETTINGS.longBreakEvery
}

function defaultState() {
  return {
    v: 2,
    mode: 'pomodoro', // 'pomodoro' | 'custom' | 'stopwatch'
    phase: 'focus', // 'focus' | 'shortBreak' | 'longBreak'
    status: 'idle', // 'idle' | 'running' | 'paused'
    durationSec: DEFAULT_SETTINGS.pomodoroMin * 60,
    customMin: 25,
    endsAt: null, // epoch ms while running (countdown modes)
    remainingSec: DEFAULT_SETTINGS.pomodoroMin * 60, // while paused/idle
    accumSec: 0, // seconds banked before the current running stretch (pauses excluded)
    lastResumedAt: null,
    swElapsedSec: 0, // stopwatch
    swStartedAt: null,
    phaseStartedAt: null,
    completedFocus: 0, // pomodoros finished in the current cycle
    taskId: null,
    taskTitle: null,
  }
}

let scope = 'local'
let settings = { ...DEFAULT_SETTINGS }
let state = defaultState()
const listeners = new Set()
const phaseEndCallbacks = new Set()
const errorCallbacks = new Set()
let tickTimer = null
let snapshot = null

const stateKey = () => `nexus.focus.state.${scope}`
const pendingKey = () => `nexus.focus.pending.${scope}`

function loadState() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(stateKey()))
    if (raw && raw.v === 2) return { ...defaultState(), ...raw }
  } catch {
    /* corrupted state — start fresh */
  }
  return defaultState()
}

function persist() {
  try {
    window.localStorage.setItem(stateKey(), JSON.stringify(state))
  } catch {
    /* storage full/unavailable — timer still works in-memory */
  }
}

function reportError(message, err) {
  console.error(`[nexus-focus] ${message}`, err)
  for (const cb of errorCallbacks) {
    try {
      cb(message)
    } catch {
      /* listener errors must not break the engine */
    }
  }
}

/* ------------------------------------------------------------------ */
/* Session recording                                                   */
/* ------------------------------------------------------------------ */

function readPending() {
  try {
    return JSON.parse(window.localStorage.getItem(pendingKey())) || []
  } catch {
    return []
  }
}

function writePending(list) {
  try {
    if (list.length) window.localStorage.setItem(pendingKey(), JSON.stringify(list))
    else window.localStorage.removeItem(pendingKey())
  } catch {
    /* ignore */
  }
}

/**
 * Saves a session. If the database is unavailable (e.g. the phase ended while
 * signed out), the session is parked in localStorage and flushed later.
 */
async function recordSession({ kind, startedAt, endedAt, seconds, taskId }) {
  if (!seconds || seconds < 1) return
  const record = {
    id: `fs_${Math.round(startedAt ?? endedAt)}`,
    taskId: taskId ?? null,
    kind, // 'focus' | 'break'
    startedAt: Math.round(startedAt ?? endedAt),
    endedAt: Math.round(endedAt),
    seconds: Math.round(seconds),
  }
  if (!db) {
    writePending([...readPending().filter((r) => r.id !== record.id), record])
    return
  }
  try {
    await db.focusSessions.put(record)
  } catch (err) {
    writePending([...readPending().filter((r) => r.id !== record.id), record])
    reportError('A focus session could not be saved yet; it will be retried.', err)
  }
}

async function flushPendingSessions() {
  const pending = readPending()
  if (!pending.length || !db) return
  try {
    await db.focusSessions.bulkPut(pending)
    writePending([])
  } catch (err) {
    reportError('Saved focus sessions could not be written to the database.', err)
  }
}

/* ------------------------------------------------------------------ */
/* Derived values                                                      */
/* ------------------------------------------------------------------ */

function focusedSoFar(now) {
  if (state.status === 'running' && state.lastResumedAt) return state.accumSec + (now - state.lastResumedAt) / 1000
  return state.accumSec
}

function stopwatchElapsed(now) {
  if (state.status === 'running' && state.swStartedAt) return state.swElapsedSec + (now - state.swStartedAt) / 1000
  return state.swElapsedSec
}

function buildSnapshot() {
  const now = Date.now()
  let remainingSec = state.remainingSec
  let elapsedSec = 0
  if (state.mode === 'stopwatch') {
    elapsedSec = stopwatchElapsed(now)
  } else {
    remainingSec = state.status === 'running' && state.endsAt ? Math.max(0, (state.endsAt - now) / 1000) : state.remainingSec
    elapsedSec = state.durationSec - remainingSec
  }
  const progress =
    state.mode === 'stopwatch' ? 0 : state.durationSec > 0 ? Math.min(1, Math.max(0, elapsedSec / state.durationSec)) : 0
  return { ...state, remainingSec, elapsedSec, progress, focusedSec: focusedSoFar(now), now }
}

function emit() {
  snapshot = buildSnapshot()
  updateTitle()
  for (const fn of listeners) fn()
}

function commit() {
  persist()
  emit()
}

function ensureTick() {
  const needTick = state.status === 'running'
  if (needTick && !tickTimer) tickTimer = setInterval(tick, 250)
  else if (!needTick && tickTimer) {
    clearInterval(tickTimer)
    tickTimer = null
  }
}

/* ------------------------------------------------------------------ */
/* Phase lifecycle                                                     */
/* ------------------------------------------------------------------ */

const breakSeconds = (phase) => (phase === 'longBreak' ? settings.longBreakMin : settings.shortBreakMin) * 60
const breakAfter = (completed) => (completed % settings.longBreakEvery === 0 ? 'longBreak' : 'shortBreak')
const idleFocusDuration = () => (state.mode === 'custom' ? Math.max(1, state.customMin) * 60 : settings.pomodoroMin * 60)

function startRunningPhase(phase, durationSec, now) {
  state.phase = phase
  state.durationSec = durationSec
  state.remainingSec = durationSec
  state.status = 'running'
  state.endsAt = now + durationSec * 1000
  state.accumSec = 0
  state.lastResumedAt = now
  state.phaseStartedAt = now
}

function goIdle(phase = 'focus') {
  state.phase = phase
  state.status = 'idle'
  state.durationSec = phase === 'focus' ? idleFocusDuration() : breakSeconds(phase)
  state.remainingSec = state.durationSec
  state.accumSec = 0
  state.endsAt = null
  state.lastResumedAt = null
  state.phaseStartedAt = null
}

function notify(title, body) {
  if (!settings.focusNotifications) return
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      new Notification(title, { body, tag: 'nexus-focus', silent: false })
    }
  } catch {
    /* notifications unsupported in this context */
  }
}

/** A countdown phase reached its end (either live or while the app was closed). */
function finishPhase(now, { recovered = false } = {}) {
  const kind = state.phase === 'focus' ? 'focus' : 'break'
  recordSession({
    kind,
    startedAt: state.phaseStartedAt ?? state.endsAt - state.durationSec * 1000,
    endedAt: state.endsAt,
    seconds: state.durationSec,
    taskId: kind === 'focus' ? state.taskId : null,
  })
  const endedPhase = state.phase
  if (!recovered) chime(kind)

  if (state.mode === 'pomodoro' && endedPhase === 'focus') {
    state.completedFocus += 1
    const next = breakAfter(state.completedFocus)
    // A break that would have "run" while the app was closed is not faked.
    if (recovered || !settings.autoStartBreaks) goIdle(recovered ? 'focus' : next)
    else startRunningPhase(next, breakSeconds(next), now)
    if (!recovered) notify('Focus session complete', settings.autoStartBreaks ? 'Break started.' : 'Time for a break.')
  } else {
    goIdle('focus')
    if (!recovered) notify(kind === 'focus' ? 'Focus session complete' : 'Break over', kind === 'focus' ? 'Nice work.' : 'Ready for the next session?')
  }

  for (const cb of phaseEndCallbacks) {
    try {
      cb({ phase: endedPhase, recovered })
    } catch {
      /* listener error must not break the engine */
    }
  }
  // Persist immediately: a refresh during an auto-started break must restore
  // the break, not replay the finished focus phase.
  commit()
}

function tick() {
  const now = Date.now()
  if (state.status === 'running' && state.mode !== 'stopwatch' && state.endsAt && now >= state.endsAt) finishPhase(now)
  emit()
  ensureTick()
}

/** The countdown follows you in the tab title, in every section. */
function updateTitle() {
  if (typeof document === 'undefined') return
  if (state.status !== 'idle') {
    const sec =
      state.mode === 'stopwatch'
        ? Math.floor(stopwatchElapsed(Date.now()))
        : Math.ceil(Math.max(0, state.endsAt ? (state.endsAt - Date.now()) / 1000 : state.remainingSec))
    const label = state.status === 'paused' ? 'paused' : state.phase === 'focus' ? 'Focus' : 'Break'
    document.title = `${formatClock(sec)} · ${label} — NEXUS OS`
  } else if (/ — NEXUS OS$/.test(document.title)) {
    document.title = 'NEXUS OS'
  }
}

/* ------------------------------------------------------------------ */
/* Recovery after refresh/close and cross-tab sync                     */
/* ------------------------------------------------------------------ */

function recover() {
  state = loadState()
  if (state.status === 'running' && state.mode !== 'stopwatch' && state.endsAt && Date.now() >= state.endsAt) {
    finishPhase(state.endsAt, { recovered: true })
  }
  if (state.status === 'paused') state.remainingSec = Math.min(state.remainingSec, state.durationSec)
  persist()
  snapshot = buildSnapshot()
  ensureTick()
  for (const fn of listeners) fn()
}

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('storage', (e) => {
    if (e.key !== stateKey() || e.newValue === null) return
    try {
      const next = JSON.parse(e.newValue)
      if (next?.v === 2) {
        state = { ...defaultState(), ...next }
        snapshot = buildSnapshot()
        ensureTick()
        updateTitle()
        for (const fn of listeners) fn()
      }
    } catch {
      /* ignore malformed state from another tab */
    }
  })
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/** Switches the engine to an account's timer state (called when the workspace opens). */
export function setFocusScope(nextScope) {
  scope = nextScope || 'local'
  recover()
  flushPendingSessions()
}

export function subscribeFocus(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function getFocusSnapshot() {
  if (!snapshot) snapshot = buildSnapshot()
  return snapshot
}

export function useFocus() {
  return useSyncExternalStore(subscribeFocus, getFocusSnapshot)
}

export function onPhaseEnd(cb) {
  phaseEndCallbacks.add(cb)
  return () => phaseEndCallbacks.delete(cb)
}

export function onFocusError(cb) {
  errorCallbacks.add(cb)
  return () => errorCallbacks.delete(cb)
}

/** Feed current app settings so idle durations stay in sync. */
export function configureFocus(next) {
  const prev = settings
  settings = { ...DEFAULT_SETTINGS, ...next }
  settings.longBreakEvery = longBreakCycle(settings.longBreakEvery)
  const changed = ['pomodoroMin', 'shortBreakMin', 'longBreakMin', 'longBreakEvery'].some((k) => prev[k] !== settings[k])
  if (changed && state.status === 'idle' && state.mode === 'pomodoro') {
    state.durationSec = state.phase === 'focus' ? settings.pomodoroMin * 60 : breakSeconds(state.phase)
    state.remainingSec = state.durationSec
    commit()
  }
}

export function startFocus({ mode = state.mode, minutes = null, taskId = state.taskId, taskTitle = state.taskTitle } = {}) {
  if (state.status !== 'idle') return
  const now = Date.now()
  state.mode = mode
  state.taskId = taskId ?? null
  state.taskTitle = taskTitle ?? null
  if (mode !== 'pomodoro') state.completedFocus = 0
  if (mode === 'stopwatch') {
    state.phase = 'focus'
    state.status = 'running'
    state.swElapsedSec = 0
    state.swStartedAt = now
    state.phaseStartedAt = now
    state.accumSec = 0
  } else if (mode === 'custom') {
    state.customMin = Math.max(1, Math.min(240, Math.round(minutes || state.customMin || 25)))
    startRunningPhase('focus', state.customMin * 60, now)
  } else if (state.phase !== 'focus') {
    // A break is waiting (auto-start breaks disabled): start it.
    startRunningPhase(state.phase, breakSeconds(state.phase), now)
  } else {
    startRunningPhase('focus', settings.pomodoroMin * 60, now)
  }
  commit()
  ensureTick()
}

export function pauseFocus() {
  if (state.status !== 'running') return
  const now = Date.now()
  if (state.mode === 'stopwatch') {
    if (state.swStartedAt) state.swElapsedSec += (now - state.swStartedAt) / 1000
    state.swStartedAt = null
  } else {
    if (state.lastResumedAt) state.accumSec += (now - state.lastResumedAt) / 1000
    state.remainingSec = Math.max(0, state.endsAt ? (state.endsAt - now) / 1000 : state.remainingSec)
    state.endsAt = null
    state.lastResumedAt = null
  }
  state.status = 'paused'
  commit()
  ensureTick()
}

export function resumeFocus() {
  if (state.status !== 'paused') return
  const now = Date.now()
  if (state.mode === 'stopwatch') state.swStartedAt = now
  else {
    state.endsAt = now + state.remainingSec * 1000
    state.lastResumedAt = now
  }
  state.status = 'running'
  commit()
  ensureTick()
}

/** Reset the current phase without recording anything. */
export function resetFocus() {
  state.swStartedAt = null
  state.swElapsedSec = 0
  if (state.mode === 'stopwatch') state.mode = 'pomodoro'
  goIdle('focus')
  commit()
  ensureTick()
}

/**
 * Stop a countdown early. The focused time so far (pauses excluded) is saved
 * as a session if it was at least a minute.
 */
export function stopFocusEarly() {
  if (state.status === 'idle') return
  const now = Date.now()
  const focused = Math.floor(focusedSoFar(now))
  if (state.mode !== 'stopwatch' && focused >= 60) {
    recordSession({
      kind: state.phase === 'focus' ? 'focus' : 'break',
      startedAt: state.phaseStartedAt || now - focused * 1000,
      endedAt: now,
      seconds: focused,
      taskId: state.phase === 'focus' ? state.taskId : null,
    })
  }
  goIdle('focus')
  commit()
  ensureTick()
}

/** Stop the stopwatch and bank the elapsed time as a focus session. */
export function stopStopwatch() {
  if (state.mode !== 'stopwatch' || state.status === 'idle') return
  const now = Date.now()
  const elapsed = Math.floor(stopwatchElapsed(now))
  if (elapsed >= 1) {
    recordSession({ kind: 'focus', startedAt: state.phaseStartedAt || now - elapsed * 1000, endedAt: now, seconds: elapsed, taskId: state.taskId })
  }
  state.status = 'idle'
  state.swStartedAt = null
  state.swElapsedSec = 0
  state.phaseStartedAt = null
  state.accumSec = 0
  commit()
  ensureTick()
}

/** Skip the rest of the current phase (partial time is recorded, no cycle credit). */
export function skipPhase() {
  const now = Date.now()
  if (state.status === 'idle') {
    // Skipping a waiting break returns to focus.
    if (state.phase !== 'focus') {
      goIdle('focus')
      commit()
    }
    return
  }
  const focused = Math.floor(focusedSoFar(now))
  recordSession({
    kind: state.phase === 'focus' ? 'focus' : 'break',
    startedAt: state.phaseStartedAt || now - focused * 1000,
    endedAt: now,
    seconds: focused,
    taskId: state.phase === 'focus' ? state.taskId : null,
  })
  if (state.mode === 'pomodoro' && state.phase === 'focus') {
    const next = breakAfter(state.completedFocus + 1)
    startRunningPhase(next, breakSeconds(next), now)
  } else {
    goIdle('focus')
  }
  commit()
  ensureTick()
}

export function setFocusTask(task) {
  state.taskId = task?.id ?? null
  state.taskTitle = task?.title ?? null
  commit()
}

export function setFocusMode(mode) {
  if (state.status !== 'idle') return
  state.mode = mode
  if (mode === 'stopwatch') {
    state.phase = 'focus'
    state.durationSec = 0
    state.remainingSec = 0
  } else {
    goIdle('focus')
  }
  commit()
}

export function setCustomMinutes(minutes) {
  state.customMin = Math.max(1, Math.min(240, Math.round(Number(minutes) || 1)))
  if (state.status === 'idle' && state.mode === 'custom') {
    state.durationSec = state.customMin * 60
    state.remainingSec = state.durationSec
  }
  commit()
}
