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
 * The engine is a module singleton, so navigating away from the Focus Room
 * keeps everything running.
 */

const STATE_KEY = 'nexus.focus.state'

const DEFAULT_SETTINGS = {
  pomodoroMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  longBreakEvery: 4,
}

function defaultState() {
  return {
    v: 1,
    mode: 'pomodoro', // 'pomodoro' | 'custom' | 'stopwatch'
    phase: 'focus', // 'focus' | 'shortBreak' | 'longBreak'
    status: 'idle', // 'idle' | 'running' | 'paused'
    durationSec: DEFAULT_SETTINGS.pomodoroMin * 60,
    endsAt: null, // epoch ms while running (countdown modes)
    remainingSec: DEFAULT_SETTINGS.pomodoroMin * 60, // while paused
    accumSec: 0, // focused seconds banked before the current running stretch
    lastResumedAt: null,
    swElapsedSec: 0, // stopwatch
    swStartedAt: null,
    phaseStartedAt: null,
    completedFocus: 0, // pomodoros finished in the current cycle
    taskId: null,
    taskTitle: null,
  }
}

let settings = { ...DEFAULT_SETTINGS }
let state = defaultState()
let listeners = new Set()
let phaseEndCallbacks = new Set()
let tickTimer = null
let snapshot = null

function loadState() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STATE_KEY))
    if (raw && raw.v === 1) return { ...defaultState(), ...raw }
  } catch {
    /* corrupted state — start fresh */
  }
  return defaultState()
}

function persist() {
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(state))
  } catch {
    /* storage full/unavailable — timer still works in-memory */
  }
}

function recordSession({ kind, startedAt, endedAt, seconds, taskId }) {
  if (!seconds || seconds < 1) return Promise.resolve()
  return db.focusSessions
    .add({
      taskId: taskId ?? null,
      kind,
      startedAt: startedAt ?? endedAt,
      endedAt,
      seconds: Math.round(seconds),
      demo: false,
    })
    .catch(() => undefined)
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

function commit() {
  persist()
  snapshot = buildSnapshot()
  updateTitle()
  for (const fn of listeners) fn()
}

function ensureTick() {
  const needTick = state.status === 'running'
  if (needTick && !tickTimer) {
    tickTimer = setInterval(tick, 250)
  } else if (!needTick && tickTimer) {
    clearInterval(tickTimer)
    tickTimer = null
  }
}

/* ------------------------------------------------------------------ */
/* Phase lifecycle                                                     */
/* ------------------------------------------------------------------ */

function nextBreakPhase() {
  return (state.completedFocus + 1) % settings.longBreakEvery === 0 ? 'longBreak' : 'shortBreak'
}

function breakSeconds(phase) {
  return (phase === 'longBreak' ? settings.longBreakMin : settings.shortBreakMin) * 60
}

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

/** A countdown phase reached its end (either live or while the app was closed). */
function finishPhase(now, { recovered = false } = {}) {
  const kind = state.phase === 'focus' ? 'focus' : 'break'
  recordSession({
    kind,
    startedAt: state.phaseStartedAt,
    endedAt: state.endsAt,
    seconds: state.durationSec,
    taskId: kind === 'focus' ? state.taskId : null,
  })
  const endedPhase = state.phase
  chime(kind)

  if (state.mode === 'pomodoro' && endedPhase === 'focus') {
    state.completedFocus += 1
    if (recovered) {
      // The break would have "run" while the app was closed — don't fake it.
      state.phase = 'focus'
      state.status = 'idle'
      state.durationSec = settings.pomodoroMin * 60
      state.remainingSec = state.durationSec
      state.accumSec = 0
      state.endsAt = null
      state.lastResumedAt = null
      state.phaseStartedAt = null
    } else {
      const phase = nextBreakPhaseAfterIncrement()
      startRunningPhase(phase, breakSeconds(phase), now)
    }
  } else {
    state.phase = 'focus'
    state.status = 'idle'
    state.durationSec = state.mode === 'pomodoro' ? settings.pomodoroMin * 60 : state.durationSec
    state.remainingSec = state.durationSec
    state.accumSec = 0
    state.endsAt = null
    state.lastResumedAt = null
    state.phaseStartedAt = null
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

function nextBreakPhaseAfterIncrement() {
  return state.completedFocus % settings.longBreakEvery === 0 ? 'longBreak' : 'shortBreak'
}

function tick() {
  const now = Date.now()
  if (state.status === 'running' && state.mode !== 'stopwatch' && state.endsAt && now >= state.endsAt) {
    finishPhase(now)
  }
  snapshot = buildSnapshot()
  updateTitle()
  for (const fn of listeners) fn()
}

/** The countdown follows you in the tab title, in every section. */
function updateTitle() {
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
/* Recovery after refresh/close                                        */
/* ------------------------------------------------------------------ */

function recover() {
  state = loadState()
  const now = Date.now()
  if (state.status === 'running' && state.mode !== 'stopwatch' && state.endsAt && now >= state.endsAt) {
    finishPhase(state.endsAt, { recovered: true })
  }
  // Clamp a paused remaining that somehow exceeds the duration.
  if (state.status === 'paused') state.remainingSec = Math.min(state.remainingSec, state.durationSec)
  persist()
  snapshot = buildSnapshot()
  ensureTick()
}

recover()

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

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

/** Feed current app settings so idle durations stay in sync. */
export function configureFocus(next) {
  const prev = settings
  settings = { ...DEFAULT_SETTINGS, ...next }
  const changed =
    prev.pomodoroMin !== settings.pomodoroMin ||
    prev.shortBreakMin !== settings.shortBreakMin ||
    prev.longBreakMin !== settings.longBreakMin ||
    prev.longBreakEvery !== settings.longBreakEvery
  if (changed && state.status === 'idle' && state.mode === 'pomodoro') {
    state.durationSec = settings.pomodoroMin * 60
    state.remainingSec = state.durationSec
    commit()
  }
}

export function startFocus({ mode = 'pomodoro', minutes = null, taskId = null, taskTitle = null } = {}) {
  const now = Date.now()
  state.mode = mode
  state.taskId = taskId
  state.taskTitle = taskTitle
  state.completedFocus = mode === 'pomodoro' ? state.completedFocus : 0
  if (mode === 'stopwatch') {
    state.phase = 'focus'
    state.status = 'running'
    state.swElapsedSec = 0
    state.swStartedAt = now
    state.phaseStartedAt = now
    state.accumSec = 0
  } else if (mode === 'custom') {
    const secs = Math.max(1, Math.round((minutes || 25) * 60))
    startRunningPhase('focus', secs, now)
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
  if (state.mode === 'stopwatch') {
    state.swStartedAt = now
  } else {
    state.endsAt = now + state.remainingSec * 1000
    state.lastResumedAt = now
  }
  state.status = 'running'
  commit()
  ensureTick()
}

/** Reset the current phase without recording anything. */
export function resetFocus() {
  state.status = 'idle'
  state.endsAt = null
  state.lastResumedAt = null
  state.accumSec = 0
  state.phaseStartedAt = null
  state.swStartedAt = null
  state.swElapsedSec = 0
  if (state.mode === 'stopwatch') {
    state.mode = 'pomodoro'
    state.phase = 'focus'
  }
  state.durationSec = state.mode === 'custom' ? state.durationSec : settings.pomodoroMin * 60
  state.remainingSec = state.durationSec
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
  state.status = 'idle'
  state.endsAt = null
  state.lastResumedAt = null
  state.accumSec = 0
  state.phaseStartedAt = null
  state.phase = 'focus'
  state.durationSec = settings.pomodoroMin * 60
  state.remainingSec = state.durationSec
  commit()
  ensureTick()
}

/** Stop the stopwatch and bank the elapsed time as a focus session. */
export function stopStopwatch() {
  if (state.mode !== 'stopwatch') return
  const now = Date.now()
  const elapsed = Math.floor(stopwatchElapsed(now))
  if (elapsed >= 1) {
    recordSession({
      kind: 'focus',
      startedAt: state.phaseStartedAt || now - elapsed * 1000,
      endedAt: now,
      seconds: elapsed,
      taskId: state.taskId,
    })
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
  if (state.status === 'idle') return
  const now = Date.now()
  const focused = Math.floor(focusedSoFar(now))
  recordSession({
    kind: state.phase === 'focus' ? 'focus' : 'break',
    startedAt: state.phaseStartedAt || now,
    endedAt: now,
    seconds: focused,
    taskId: state.phase === 'focus' ? state.taskId : null,
  })
  if (state.mode === 'pomodoro' && state.phase === 'focus') {
    startRunningPhase(nextBreakPhase(), breakSeconds(nextBreakPhase()), now)
  } else {
    state.status = 'idle'
    state.phase = 'focus'
    state.endsAt = null
    state.lastResumedAt = null
    state.accumSec = 0
    state.phaseStartedAt = null
    state.durationSec = settings.pomodoroMin * 60
    state.remainingSec = state.durationSec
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
    state.durationSec = 0
    state.remainingSec = 0
  } else {
    state.durationSec = settings.pomodoroMin * 60
    state.remainingSec = state.durationSec
  }
  commit()
}
