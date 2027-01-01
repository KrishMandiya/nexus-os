import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'framer-motion'
import {
  Bell,
  CircleStop,
  Expand,
  Gauge,
  Headphones,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Target,
  Timer,
  Volume2,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { db } from '../lib/db.js'
import { dateKey, formatTime, lastNDays, todayKey } from '../lib/date.js'
import {
  longBreakCycle,
  pauseFocus,
  resetFocus,
  resumeFocus,
  setCustomMinutes,
  setFocusMode,
  setFocusTask,
  skipPhase,
  startFocus,
  stopFocusEarly,
  stopStopwatch,
  useFocus,
} from '../lib/focus.js'
import { SOUNDS, getAmbientSnapshot, playAmbient, setAmbientVolume, subscribeAmbient, toggleAmbient } from '../lib/audio.js'
import { HISTORY_DAYS, groupSessionsByDay } from '../lib/sessions.js'
import { cn, formatClock, formatMinutes } from '../lib/utils.js'
import { useSettings } from '../store/SettingsContext.jsx'
import { useToast } from '../store/ToastContext.jsx'
import { Badge, ProgressBar } from '../components/ui/Display.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Panel } from '../components/ui/Panel.jsx'
import { SegmentedControl, Select } from '../components/ui/Field.jsx'

const MODES = [
  { value: 'pomodoro', label: 'Pomodoro' },
  { value: 'custom', label: 'Custom' },
  { value: 'stopwatch', label: 'Stopwatch' },
]

const PRESETS = [10, 15, 25, 45, 60, 90]

const PHASE_META = {
  focus: { label: 'Focus', color: 'rgb(var(--c-accent))', tone: 'accent' },
  shortBreak: { label: 'Short break', color: 'rgb(var(--c-ok))', tone: 'ok' },
  longBreak: { label: 'Long break', color: 'rgb(var(--c-ok))', tone: 'ok' },
}

function useAmbient() {
  return useSyncExternalStore(subscribeAmbient, getAmbientSnapshot)
}

function useViewport() {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight })
  const [size, setSize] = useState(read)
  useEffect(() => {
    const onResize = () => setSize(read())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return size
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

function TimerRing({ progress, phase, status, size = 320 }) {
  const stroke = 10
  const r = (size - stroke * 2 - 16) / 2
  const c = 2 * Math.PI * r
  const color = PHASE_META[phase]?.color || 'rgb(var(--c-accent))'
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="focus-ring" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={color} stopOpacity="1" />
            <stop offset="100%" stopColor="rgb(var(--c-info))" stopOpacity="0.75" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--c-line) / 0.08)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#focus-ring)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - c * progress}
          style={{ transition: 'stroke-dashoffset 300ms linear' }}
        />
      </svg>
      {status === 'running' && (
        <motion.div
          className="pointer-events-none absolute inset-4 rounded-full"
          style={{ boxShadow: `0 0 60px -12px ${color}`, background: 'transparent' }}
          animate={{ opacity: [0.25, 0.55, 0.25] }}
          transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
    </div>
  )
}

export default function Focus() {
  const { settings } = useSettings()
  const toast = useToast()
  const f = useFocus()
  const ambient = useAmbient()
  const viewport = useViewport()
  const [zen, setZen] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const customMin = f.customMin || 25
  const setCustomMin = setCustomMinutes
  const [notifyPermission, setNotifyPermission] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission))
  const shellRef = useRef(null)

  // The last 30 days: feeds the 7-day stats and the date-wise history.
  const sessions = useLiveQuery(() => db.focusSessions.where('endedAt').above(Date.now() - (HISTORY_DAYS + 1) * 86400000).toArray(), [])
  // All tasks (not only active) so history can still name tasks completed since.
  const tasks = useLiveQuery(() => db.tasks.toArray(), [])

  const askNotifications = async () => {
    try {
      const result = await Notification.requestPermission()
      setNotifyPermission(result)
      if (result === 'granted') toast.success('Notifications on', { description: 'You will be notified when a session ends while NEXUS is in the background.' })
      else toast.info('Notifications are blocked', { description: 'You can allow them later in your browser’s site settings.' })
    } catch {
      toast.error('This browser does not support notifications here.')
    }
  }

  // Fullscreen <-> zen sync
  useEffect(() => {
    const onChange = () => {
      const active = Boolean(document.fullscreenElement)
      setIsFullscreen(active)
      if (!active) setZen(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
        setZen(false)
      } else {
        await shellRef.current?.requestFullscreen()
        setZen(true)
      }
    } catch {
      toast.error('Fullscreen is not available in this browser context.')
    }
  }

  /* ---------------- real stats ---------------- */

  const stats = useMemo(() => {
    const list = sessions || []
    const today = todayKey()
    const focusSessions = list.filter((s) => s.kind !== 'break')
    const todays = focusSessions.filter((s) => dateKey(new Date(s.endedAt)) === today)
    const todayMin = todays.reduce((sum, s) => sum + (s.seconds || 0) / 60, 0)
    const week = lastNDays(7).map((d) => {
      const key = dateKey(d)
      const mins = focusSessions
        .filter((s) => dateKey(new Date(s.endedAt)) === key)
        .reduce((sum, s) => sum + (s.seconds || 0) / 60, 0)
      return { key, label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), mins: Math.round(mins) }
    })
    const avgMin = todays.length ? todayMin / todays.length : 0
    return {
      todayMin: Math.round(todayMin),
      todayCount: todays.length,
      avgMin: Math.round(avgMin),
      week,
      weekMin: Math.round(week.reduce((s, d) => s + d.mins, 0)),
    }
  }, [sessions])

  const taskMap = useMemo(() => new Map((tasks || []).map((t) => [t.id, t])), [tasks])
  const activeTasks = useMemo(() => (tasks || []).filter((t) => t.status === 'active' && !t.parentId), [tasks])
  const phaseMeta = PHASE_META[f.phase] || PHASE_META.focus
  const displaySec = f.mode === 'stopwatch' ? Math.floor(f.elapsedSec) : Math.ceil(f.remainingSec)
  const cycleLength = longBreakCycle(settings.longBreakEvery)
  const cycleDone = f.completedFocus % cycleLength
  const running = f.status !== 'idle'
  // A focus phase that is still running counts live; it is saved as a session when it ends.
  const liveSec = running && f.phase === 'focus' ? (f.mode === 'stopwatch' ? f.elapsedSec : f.focusedSec) : 0
  const liveMin = Math.floor(liveSec / 60)
  const todayMin = stats.todayMin + liveMin
  const week = stats.week.map((d, i) => (i === stats.week.length - 1 ? { ...d, mins: d.mins + liveMin } : d))
  const weekMin = stats.weekMin + liveMin
  const weekMax = Math.max(30, ...week.map((d) => d.mins))
  // Date-wise history; a running phase sits at the top of Today and counts in its total.
  const history = useMemo(() => {
    const today = todayKey()
    const days = groupSessionsByDay(sessions || [], today)
    if (!running) return days
    if (days[0]?.key !== today) days.unshift({ key: today, label: 'Today', sessions: [], focusSec: 0, focusCount: 0 })
    days[0] = { ...days[0], live: true, focusSec: days[0].focusSec + liveMin * 60 }
    return days
  }, [sessions, running, liveMin])
  // Sized by both width and height so the controls under the ring always fit.
  const ringSize = zen
    ? clamp(Math.round(Math.min(viewport.w, viewport.h) * 0.55), 280, 420)
    : clamp(Math.min(viewport.w - (viewport.w < 1024 ? 320 : 640), viewport.h - 400), 200, 320)

  const start = () => {
    const task = f.taskId ? taskMap.get(f.taskId) || { id: f.taskId, title: f.taskTitle } : null
    startFocus({
      mode: f.mode,
      minutes: f.mode === 'custom' ? customMin : null,
      taskId: task?.id ?? null,
      taskTitle: task?.title ?? null,
    })
  }

  return (
    <div ref={shellRef} className={cn('flex h-full flex-col overflow-hidden', (zen || isFullscreen) && 'bg-app')}>
      {/* Top controls */}
      {!zen && (
        <div className="flex flex-wrap items-center gap-2 px-5 pt-5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Timer size={14} />
            </span>
            <p className="text-[0.8125rem] font-semibold tracking-tight text-ink">Focus Room</p>
          </div>
          <Badge tone={running ? phaseMeta.tone : 'neutral'} dot>
            {running ? (f.mode === 'stopwatch' ? 'Stopwatch running' : phaseMeta.label) : 'Idle'}
          </Badge>
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setZen(true)} title="Distraction-free mode">
              <Minimize size={13} /> Zen
            </Button>
            <Button variant="ghost" size="sm" onClick={toggleFullscreen} title="Fullscreen (distraction-free)">
              <Expand size={13} /> Fullscreen
            </Button>
          </div>
        </div>
      )}
      {zen && (
        <div className="absolute right-4 top-4 z-30 flex gap-1.5">
          <Button variant="ghost" size="iconSm" onClick={() => setZen(false)} title="Exit zen mode" aria-label="Exit zen mode">
            <Minimize size={13} />
          </Button>
          {document.fullscreenElement && (
            <Button variant="ghost" size="iconSm" onClick={toggleFullscreen} title="Exit fullscreen" aria-label="Exit fullscreen">
              <RotateCcw size={13} />
            </Button>
          )}
        </div>
      )}

      <div className={cn('flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 no-scrollbar sm:p-5 lg:flex-row lg:overflow-hidden', zen && 'items-center justify-center overflow-hidden p-0')}>
        {/* Stage */}
        <div className="flex shrink-0 flex-col items-center gap-6 py-1 [&>:first-child]:mt-auto [&>:last-child]:mb-auto lg:min-h-0 lg:min-w-0 lg:flex-1 lg:shrink lg:overflow-y-auto lg:no-scrollbar">
          {/* Mode selection (idle only) */}
          {!running && !zen && (
            <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col items-center gap-3">
              <SegmentedControl value={f.mode} onChange={setFocusMode} options={MODES} />
              {f.mode === 'custom' && (
                <div className="flex items-center gap-1.5">
                  {PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCustomMin(m)}
                      className={cn(
                        'h-7 rounded-lg border px-2.5 font-mono text-2xs tabular-nums transition-colors',
                        customMin === m ? 'border-accent/40 bg-accent-soft text-accent' : 'hairline text-muted hover:text-ink',
                      )}
                    >
                      {m}m
                    </button>
                  ))}
                  <input
                    type="number"
                    min="1"
                    max="240"
                    aria-label="Custom focus minutes"
                    value={customMin}
                    onChange={(e) => setCustomMin(Math.max(1, Math.min(240, Number(e.target.value) || 1)))}
                    className="h-7 w-16 rounded-lg border hairline bg-sunken/60 px-2 text-center font-mono text-2xs tabular-nums text-ink focus:border-accent/55 focus:outline-none"
                  />
                </div>
              )}
            </motion.div>
          )}

          {/* Ring */}
          <div className="relative flex items-center justify-center">
            <TimerRing
              progress={f.mode === 'stopwatch' ? 0 : f.progress}
              phase={running || f.status === 'paused' ? f.phase : 'focus'}
              status={f.status}
              size={ringSize}
            />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              {f.mode === 'stopwatch' && !running && f.status === 'idle' ? (
                <Gauge size={30} className="mb-2 text-faint" strokeWidth={1.6} />
              ) : null}
              <p
                className={cn(
                  'font-mono font-semibold tabular-nums tracking-tight text-ink',
                  zen ? 'text-7xl' : 'text-6xl',
                )}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatClock(displaySec)}
              </p>
              <p className="mt-2 text-2xs font-medium uppercase tracking-[0.18em] text-muted">
                {f.mode === 'stopwatch'
                  ? running || f.elapsedSec > 0
                    ? 'Stopwatch'
                    : 'Counting up'
                  : f.status === 'paused'
                    ? `${phaseMeta.label} · paused`
                    : running
                      ? phaseMeta.label
                      : f.mode === 'custom'
                        ? `${customMin} minute focus`
                        : `${settings.pomodoroMin} minute focus`}
              </p>
              {f.taskId && f.taskTitle && (
                <p className="mt-1.5 max-w-[15rem] truncate text-2xs text-faint">on “{f.taskTitle}”</p>
              )}
              {f.endsAt && f.status === 'running' && (
                <p className="mt-1 font-mono text-[0.625rem] tabular-nums text-faint">ends {formatTime(new Date(f.endsAt))}</p>
              )}
            </div>
          </div>

          {/* Pomodoro cycle dots */}
          {f.mode === 'pomodoro' && !zen && (
            <div className="flex items-center gap-1.5">
              {Array.from({ length: cycleLength }).map((_, i) => (
                <span
                  key={i}
                  className={cn('h-1.5 w-1.5 rounded-full transition-colors', i < cycleDone || (cycleDone === 0 && f.completedFocus > 0 && f.phase === 'longBreak') ? 'bg-accent' : 'bg-line/20')}
                  title={`Pomodoro ${i + 1} of ${cycleLength}`}
                />
              ))}
              <span className="ml-1.5 text-[0.625rem] text-faint">{f.completedFocus} pomodoro{f.completedFocus === 1 ? '' : 's'} this cycle</span>
            </div>
          )}

          {/* Controls */}
          <div className="flex items-center gap-2.5">
            {!running ? (
              <Button variant="primary" size="lg" onClick={start} className="min-w-36 justify-center text-sm">
                <Play size={16} /> Start {f.mode === 'stopwatch' ? 'stopwatch' : f.phase !== 'focus' ? 'break' : 'focus'}
              </Button>
            ) : (
              <>
                {f.status === 'running' ? (
                  <Button variant="secondary" size="lg" onClick={pauseFocus} aria-label="Pause timer">
                    <Pause size={16} /> Pause
                  </Button>
                ) : (
                  <Button variant="primary" size="lg" onClick={resumeFocus} aria-label="Resume timer">
                    <Play size={16} /> Resume
                  </Button>
                )}
                {f.mode === 'pomodoro' && (
                  <Button variant="ghost" size="iconLg" onClick={skipPhase} title="Skip to next phase (partial time is saved)" aria-label="Skip phase">
                    <SkipForward size={16} />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="iconLg"
                  onClick={f.mode === 'stopwatch' ? stopStopwatch : stopFocusEarly}
                  title="Stop and save focused time"
                  aria-label="Stop timer"
                >
                  <CircleStop size={16} />
                </Button>
                <Button variant="ghost" size="iconLg" onClick={resetFocus} title="Reset (discards this phase)" aria-label="Reset timer">
                  <RotateCcw size={16} />
                </Button>
              </>
            )}
          </div>

          {/* Task association + ambient (compact row, hidden in zen) */}
          {!zen && (
            <div className="flex w-full max-w-md flex-wrap items-center justify-center gap-2">
              <Select
                aria-label="Focus on task"
                value={f.taskId ?? ''}
                onChange={(e) => {
                  const t = activeTasks.find((x) => x.id === e.target.value)
                  setFocusTask(t || null)
                }}
                className="h-8 w-auto max-w-[14rem] text-2xs"
              >
                <option value="">No specific task</option>
                {f.taskId && !activeTasks.some((t) => t.id === f.taskId) && <option value={f.taskId}>{f.taskTitle || 'Previous task'}</option>}
                {activeTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </Select>
              {notifyPermission === 'default' && settings.focusNotifications && (
                <Button variant="ghost" size="sm" onClick={askNotifications} title="Get a notification when a session ends in the background">
                  <Bell size={13} /> Notify me
                </Button>
              )}
              <div className="flex flex-wrap items-center justify-center gap-1 rounded-xl border hairline bg-sunken/50 p-1">
                <button
                  type="button"
                  onClick={toggleAmbient}
                  aria-label={ambient.playing ? 'Stop ambient sound' : 'Play ambient sound'}
                  className={cn('rounded-lg p-1.5 transition-colors', ambient.playing ? 'bg-accent-soft text-accent' : 'text-faint hover:text-ink')}
                >
                  <Headphones size={14} />
                </button>
                {SOUNDS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => playAmbient(s.id)}
                    title={s.description}
                    className={cn(
                      'rounded-lg px-2 py-1.5 text-2xs font-medium transition-colors',
                      ambient.playing && ambient.sound === s.id ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink',
                    )}
                  >
                    {s.label.split(' ')[0]}
                  </button>
                ))}
                <span className="flex items-center gap-1 px-1">
                  <Volume2 size={12} className="text-faint" />
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={ambient.volume}
                    aria-label="Ambient volume"
                    onChange={(e) => setAmbientVolume(Number(e.target.value))}
                    className="h-1 w-16 cursor-pointer accent-[rgb(var(--c-accent))]"
                  />
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Right rail — real data only */}
        {!zen && (
          <div className="flex w-full shrink-0 flex-col gap-4 lg:w-80 lg:overflow-y-auto lg:no-scrollbar">
            <Panel className="p-4">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.07em] text-muted">
                  <Target size={12} /> Daily target
                </p>
                <span className="font-mono text-2xs tabular-nums text-faint">
                  {todayMin}/{settings.dailyFocusTargetMin}m
                </span>
              </div>
              <ProgressBar
                className="mt-2.5"
                value={settings.dailyFocusTargetMin ? (todayMin / settings.dailyFocusTargetMin) * 100 : 0}
                tone={todayMin >= settings.dailyFocusTargetMin ? 'ok' : 'gradient'}
              />
              <p className="mt-2 text-2xs text-faint">
                {todayMin >= settings.dailyFocusTargetMin
                  ? 'Target reached. Anything more is a bonus.'
                  : `${formatMinutes(settings.dailyFocusTargetMin - todayMin)} to go — adjust the target in Settings.`}
              </p>
            </Panel>

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Today', value: formatMinutes(todayMin) },
                { label: 'Sessions', value: stats.todayCount },
                { label: '7 days', value: formatMinutes(weekMin) },
              ].map((s) => (
                <Panel key={s.label} className="px-2 py-2.5 text-center">
                  <p className="font-mono text-base font-semibold tabular-nums text-ink">{s.value}</p>
                  <p className="mt-0.5 text-[0.5625rem] uppercase tracking-[0.07em] text-faint">{s.label}</p>
                </Panel>
              ))}
            </div>

            <Panel className="p-4">
              <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Last 7 days</p>
              <div className="mt-3 flex h-20 items-end justify-between gap-1.5">
                {week.map((d) => (
                  <div key={d.key} className="flex flex-1 flex-col items-center gap-1">
                    <div className="flex h-16 w-full items-end overflow-hidden rounded-md bg-sunken/60">
                      <motion.div
                        className="w-full rounded-md bg-accent/70"
                        initial={{ height: 0 }}
                        animate={{ height: `${Math.max(d.mins > 0 ? 6 : 0, (d.mins / weekMax) * 100)}%` }}
                        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                        title={`${d.mins}m on ${d.key}`}
                      />
                    </div>
                    <span className="text-[0.5625rem] text-faint">{d.label}</span>
                  </div>
                ))}
              </div>
            </Panel>

            <Panel className="flex max-h-[32rem] min-h-[20rem] flex-1 flex-col p-4 lg:max-h-none">
              <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Session history</p>
              {history.length === 0 ? (
                <p className="mt-3 text-2xs leading-relaxed text-faint">
                  Finished sessions appear here, grouped by day, with start/end times and the task they belonged to.
                </p>
              ) : (
                <div className="mt-2.5 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
                  {history.map((day) => (
                    <section key={day.key} aria-label={day.label}>
                      <div className="sticky top-0 z-10 flex items-baseline justify-between gap-2 bg-surface pb-1.5">
                        <h3 className="text-2xs font-semibold text-ink">{day.label}</h3>
                        <span className="font-mono text-[0.5625rem] tabular-nums text-faint">
                          {formatMinutes(day.focusSec / 60)} · {day.focusCount} session{day.focusCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <ul className="space-y-1">
                        {day.live && (
                          <li className="flex items-center gap-2 rounded-lg border border-accent/30 bg-accent-soft px-2.5 py-1.5">
                            <span className={cn('h-1.5 w-1.5 shrink-0 animate-pulse rounded-full', f.phase === 'focus' ? 'bg-accent' : 'bg-ok')} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-2xs font-medium text-ink">{f.phase === 'focus' ? f.taskTitle || 'Focus session' : 'Break'}</p>
                              <p className="font-mono text-[0.5625rem] tabular-nums text-faint">
                                {f.phaseStartedAt ? formatTime(new Date(f.phaseStartedAt)) : ''} → {f.status === 'paused' ? 'paused' : 'now'}
                              </p>
                            </div>
                            <span className="shrink-0 font-mono text-2xs tabular-nums text-accent">
                              {formatClock(Math.floor(f.mode === 'stopwatch' ? f.elapsedSec : f.focusedSec))}
                            </span>
                          </li>
                        )}
                        {day.sessions.map((s) => {
                          const isBreak = s.kind === 'break'
                          const task = s.taskId ? taskMap.get(s.taskId) : null
                          return (
                            <li key={s.id} className={cn('flex items-center gap-2 rounded-lg bg-sunken/40 px-2.5 py-1.5', isBreak && 'opacity-60')}>
                              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', isBreak ? 'bg-ok' : 'bg-accent')} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-2xs font-medium text-ink">
                                  {isBreak ? 'Break' : task?.title || (s.taskId ? 'Deleted task' : 'Focus session')}
                                </p>
                                <p className="font-mono text-[0.5625rem] tabular-nums text-faint">
                                  {formatTime(new Date(s.startedAt))} → {formatTime(new Date(s.endedAt))}
                                </p>
                              </div>
                              <span className="shrink-0 font-mono text-2xs tabular-nums text-muted">
                                {(s.seconds || 0) < 60 ? `${s.seconds || 0}s` : formatMinutes((s.seconds || 0) / 60)}
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        )}
      </div>
    </div>
  )
}
