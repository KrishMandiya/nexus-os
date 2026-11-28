import { useLiveQuery } from 'dexie-react-hooks'
import {
  Archive, ArchiveRestore, ArrowLeft, Check, ChevronLeft, ChevronRight, Flame, Minus, Pause, Pencil, Play, Plus, Repeat2, Trash2, Trophy,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { db } from '../lib/db.js'
import { addDaysKey, dateKey, formatShortDate, parseKey, todayKey } from '../lib/date.js'
import {
  archiveHabit, completionRate, currentStreak, dayStatus, deleteHabit, habitsForToday, isWeekly, logsByDate,
  incrementHabitCount, longestStreak, pauseHabit, resumeHabit, scheduleLabel, targetFor, toggleHabitDay, unarchiveHabit,
  weekProgress, weekStartKey,
} from '../lib/habits.js'
import { cn } from '../lib/utils.js'
import { useSettings } from '../store/SettingsContext.jsx'
import { useToast } from '../store/ToastContext.jsx'
import { Badge, EmptyState, ProgressBar, ProgressRing } from '../components/ui/Display.jsx'
import { Button } from '../components/ui/Button.jsx'
import { SegmentedControl } from '../components/ui/Field.jsx'
import { Panel, PanelHeader } from '../components/ui/Panel.jsx'
import { ConfirmDialog } from '../components/ui/Modal.jsx'
import HabitForm from '../components/habits/HabitForm.jsx'
import HabitIcon from '../components/habits/HabitIcon.jsx'

const STATUS_STYLE = {
  done: 'bg-ok text-white',
  missed: 'bg-danger/25 text-danger',
  pending: 'border border-dashed border-accent/60 text-accent',
  optional: 'bg-line/[0.07] text-faint',
  unscheduled: 'bg-transparent text-faint/60',
  paused: 'bg-warn/15 text-warn',
  future: 'bg-transparent text-faint/40',
  before: 'bg-transparent text-faint/30',
}

const STATUS_LABEL = {
  done: 'Completed',
  missed: 'Missed',
  pending: 'Due today',
  optional: 'Not done (weekly target)',
  unscheduled: 'Rest day',
  paused: 'Paused',
  future: 'Future',
  before: 'Before start',
}

function useHabitData() {
  return useLiveQuery(async () => {
    const [habits, logs] = await Promise.all([db.habits.toArray(), db.habitLogs.toArray()])
    return { habits: habits.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), logs }
  }, [])
}

export default function Habits({ param, onNavigate }) {
  const data = useHabitData()
  if (!data) {
    return (
      <div className="mx-auto max-w-6xl space-y-3 p-4 sm:p-5">
        <div className="skeleton h-32 w-full rounded-2xl" />
        <div className="skeleton h-64 w-full rounded-2xl" />
      </div>
    )
  }
  const habit = param ? data.habits.find((h) => h.id === param) : null
  if (param && !habit) {
    return (
      <div className="mx-auto max-w-3xl p-5">
        <EmptyState icon={Repeat2} title="Habit not found" description="It may have been deleted on another device." action={<Button size="sm" onClick={() => onNavigate('habits')}>Back to habits</Button>} />
      </div>
    )
  }
  return habit ? <HabitDetail habit={habit} logs={data.logs.filter((l) => l.habitId === habit.id)} allHabits={data.habits} onNavigate={onNavigate} /> : <HabitOverview {...data} onNavigate={onNavigate} />
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function HabitOverview({ habits, logs, onNavigate }) {
  const { settings } = useSettings()
  const toast = useToast()
  const weekStartsMonday = settings.weekStartsMonday !== false
  const today = todayKey()
  const [tab, setTab] = useState('active')
  const [formOpen, setFormOpen] = useState(false)

  const logsFor = useMemo(() => {
    const map = new Map()
    for (const l of logs) {
      if (!map.has(l.habitId)) map.set(l.habitId, [])
      map.get(l.habitId).push(l)
    }
    return (id) => map.get(id) || []
  }, [logs])

  const todays = useMemo(() => habitsForToday(habits, logs, today, weekStartsMonday), [habits, logs, today, weekStartsMonday])
  const doneToday = todays.filter((h) => (logsByDate(logsFor(h.id)).get(today)?.count || 0) >= targetFor(h)).length
  const categories = [...new Set(habits.map((h) => h.category).filter(Boolean))].sort()
  const listed = habits.filter((h) => h.status === tab)
  const weekDays = Array.from({ length: 7 }, (_, i) => addDaysKey(today, i - 6))

  const counts = { active: habits.filter((h) => h.status === 'active').length, paused: habits.filter((h) => h.status === 'paused').length, archived: habits.filter((h) => h.status === 'archived').length }

  const toggle = async (h, date = today) => {
    try {
      const nowDone = await toggleHabitDay(h, date, today)
      if (nowDone && date === today) toast.success('Checked off', { description: h.name })
    } catch (err) {
      toast.error('Could not update the habit', { description: err.message })
    }
  }
  const bump = async (h, delta) => {
    try {
      await incrementHabitCount(h, today, delta, today)
    } catch (err) {
      toast.error('Could not update the habit', { description: err.message })
    }
  }

  // 30-day consistency across all active habits (from real logs).
  const monthRate = useMemo(() => {
    let done = 0
    let expected = 0
    for (const h of habits.filter((x) => x.status !== 'archived')) {
      const r = completionRate(h, logsFor(h.id), addDaysKey(today, -29), today, today, weekStartsMonday)
      done += r.done
      expected += r.expected
    }
    return expected ? done / expected : null
  }, [habits, logsFor, today, weekStartsMonday])

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-5">
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="flex items-center gap-5 p-5 lg:col-span-1">
          <ProgressRing value={todays.length ? (doneToday / todays.length) * 100 : 0} size={104} stroke={9}>
            <span className="font-mono text-2xl font-semibold tabular-nums text-ink">{todays.length ? `${doneToday}/${todays.length}` : '—'}</span>
            <span className="text-[0.5625rem] font-semibold uppercase tracking-[0.14em] text-faint">today</span>
          </ProgressRing>
          <div className="min-w-0 space-y-1.5">
            <p className="text-[0.8125rem] font-semibold text-ink">
              {todays.length === 0 ? 'Nothing scheduled today' : doneToday === todays.length ? 'All done for today' : `${todays.length - doneToday} remaining today`}
            </p>
            <p className="text-2xs leading-relaxed text-muted">
              30-day consistency: <span className="font-mono font-semibold text-ink">{monthRate === null ? '—' : `${Math.round(monthRate * 100)}%`}</span>
            </p>
            <Button variant="primary" size="sm" onClick={() => setFormOpen(true)}>
              <Plus size={14} /> New habit
            </Button>
          </div>
        </Panel>

        <Panel className="lg:col-span-2">
          <PanelHeader title="Today" subtitle={new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} icon={Check} />
          <div className="grid gap-1.5 px-3 pb-3 pt-2 sm:grid-cols-2">
            {todays.length === 0 && (
              <p className="col-span-full px-1 py-4 text-2xs text-faint">{habits.length ? 'No habits are due today. Rest days and paused habits are not shown.' : 'Create your first habit to start tracking.'}</p>
            )}
            {todays.map((h) => {
              const count = logsByDate(logsFor(h.id)).get(today)?.count || 0
              const target = targetFor(h)
              const done = count >= target
              const streak = currentStreak(h, logsFor(h.id), today, weekStartsMonday)
              const wk = isWeekly(h) ? weekProgress(h, logsFor(h.id), today, weekStartsMonday) : null
              return (
                <div key={h.id} className={cn('flex items-center gap-2.5 rounded-xl border px-2.5 py-2', done ? 'border-ok/30 bg-ok/[0.08]' : 'hairline bg-sunken/40')}>
                  {target > 1 ? (
                    <div className="flex items-center gap-1">
                      <button type="button" aria-label={`Remove one check-in for ${h.name}`} disabled={count === 0} onClick={() => bump(h, -1)} className="rounded-md p-1.5 text-faint hover:bg-line/10 hover:text-ink disabled:opacity-30">
                        <Minus size={13} />
                      </button>
                      <span className="min-w-[2.5rem] text-center font-mono text-2xs tabular-nums text-ink">
                        {count}/{target}
                      </span>
                      <button type="button" aria-label={`Add one check-in for ${h.name}`} onClick={() => bump(h, 1)} className="rounded-md p-1.5 text-accent hover:bg-accent-soft">
                        <Plus size={13} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-pressed={done}
                      aria-label={done ? `Undo ${h.name} for today` : `Mark ${h.name} done for today`}
                      onClick={() => toggle(h)}
                      className={cn('relative flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 transition-colors before:absolute before:-inset-2 before:content-[""]', done ? 'border-ok bg-ok text-white' : '')}
                      style={!done ? { borderColor: h.color } : undefined}
                    >
                      {done && <Check size={13} strokeWidth={3} />}
                    </button>
                  )}
                  <button type="button" onClick={() => onNavigate('habits', h.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                    <HabitIcon habit={h} size={13} />
                    <span className="min-w-0">
                      <span className={cn('block truncate text-[0.8125rem]', done ? 'text-muted line-through' : 'text-ink')}>{h.name}</span>
                      <span className="block truncate text-[0.625rem] text-faint">
                        {wk ? `${wk.done}/${wk.target} this week` : scheduleLabel(h)}
                        {h.unit && target > 1 ? ` · ${h.unit}` : ''}
                      </span>
                    </span>
                  </button>
                  {streak > 0 && (
                    <span className="flex shrink-0 items-center gap-0.5 font-mono text-2xs tabular-nums text-warn" title={`Current streak: ${streak} ${isWeekly(h) ? 'weeks' : 'days'}`}>
                      <Flame size={11} />
                      {streak}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </Panel>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { value: 'active', label: 'Active', count: counts.active },
              { value: 'paused', label: 'Paused', count: counts.paused },
              { value: 'archived', label: 'Archived', count: counts.archived },
            ]}
          />
          <p className="text-2xs text-faint">Tap a day to check in or undo. Future days are locked.</p>
        </div>
        {listed.length === 0 ? (
          <EmptyState
            icon={Repeat2}
            title={tab === 'active' ? 'No active habits' : tab === 'paused' ? 'No paused habits' : 'No archived habits'}
            description={tab === 'active' ? 'Build consistency one small action at a time.' : 'Habits you pause or archive appear here with their history intact.'}
            action={
              tab === 'active' && (
                <Button variant="subtleAccent" size="sm" onClick={() => setFormOpen(true)}>
                  <Plus size={13} /> New habit
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto px-2 pb-3 pt-3">
            <table className="w-full min-w-[34rem] border-separate border-spacing-y-1 text-left">
              <thead>
                <tr className="text-[0.625rem] uppercase tracking-[0.08em] text-faint">
                  <th className="px-2 font-semibold">Habit</th>
                  {weekDays.map((k) => (
                    <th key={k} className={cn('w-9 text-center font-semibold', k === today && 'text-accent')}>
                      {parseKey(k).toLocaleDateString(undefined, { weekday: 'narrow' })}
                      <span className="block font-mono font-normal normal-case tracking-normal">{parseKey(k).getDate()}</span>
                    </th>
                  ))}
                  <th className="w-16 px-2 text-right font-semibold">Streak</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((h) => {
                  const hl = logsFor(h.id)
                  const byDate = logsByDate(hl)
                  const streak = currentStreak(h, hl, today, weekStartsMonday)
                  return (
                    <tr key={h.id} className="group">
                      <td className="rounded-l-xl bg-sunken/40 px-2 py-1.5">
                        <button type="button" onClick={() => onNavigate('habits', h.id)} className="flex min-w-0 items-center gap-2 text-left">
                          <HabitIcon habit={h} size={12} />
                          <span className="min-w-0">
                            <span className="block truncate text-[0.8125rem] text-ink group-hover:text-accent">{h.name}</span>
                            <span className="block truncate text-[0.625rem] text-faint">{scheduleLabel(h)}</span>
                          </span>
                        </button>
                      </td>
                      {weekDays.map((k) => {
                        const status = dayStatus(h, byDate, k, today)
                        const clickable = !['future', 'before', 'paused'].includes(status) && h.status !== 'archived'
                        return (
                          <td key={k} className="bg-sunken/40 text-center">
                            <button
                              type="button"
                              disabled={!clickable}
                              onClick={() => toggle(h, k)}
                              title={`${formatShortDate(k)}: ${STATUS_LABEL[status]}`}
                              aria-label={`${h.name}, ${formatShortDate(k)}: ${STATUS_LABEL[status]}`}
                              className={cn('mx-auto flex h-7 w-7 items-center justify-center rounded-lg text-[0.625rem] transition-transform enabled:hover:scale-110 disabled:cursor-default', STATUS_STYLE[status])}
                            >
                              {status === 'done' ? <Check size={12} strokeWidth={3} /> : status === 'unscheduled' ? '·' : status === 'paused' ? <Pause size={10} /> : null}
                            </button>
                          </td>
                        )
                      })}
                      <td className="rounded-r-xl bg-sunken/40 px-2 text-right font-mono text-2xs tabular-nums text-muted">
                        {streak}
                        <span className="text-faint">{isWeekly(h) ? 'w' : 'd'}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <Legend />
          </div>
        )}
      </Panel>

      <HabitForm open={formOpen} onClose={() => setFormOpen(false)} categories={categories} onSaved={() => toast.success('Habit created')} />
    </div>
  )
}

function Legend() {
  return (
    <div className="mt-2 flex flex-wrap gap-3 px-2 text-[0.625rem] text-faint">
      {['done', 'missed', 'pending', 'unscheduled', 'paused', 'future'].map((s) => (
        <span key={s} className="inline-flex items-center gap-1">
          <span className={cn('inline-block h-3 w-3 rounded', STATUS_STYLE[s], s === 'unscheduled' || s === 'future' ? 'border hairline' : '')} />
          {STATUS_LABEL[s]}
        </span>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

function HabitDetail({ habit, logs, allHabits, onNavigate }) {
  const { settings } = useSettings()
  const toast = useToast()
  const weekStartsMonday = settings.weekStartsMonday !== false
  const today = todayKey()
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [editOpen, setEditOpen] = useState(false)
  const [confirm, setConfirm] = useState(null)

  const byDate = useMemo(() => logsByDate(logs), [logs])
  const stats = useMemo(() => {
    const week = completionRate(habit, logs, addDaysKey(today, -6), today, today, weekStartsMonday)
    const month30 = completionRate(habit, logs, addDaysKey(today, -29), today, today, weekStartsMonday)
    const all = completionRate(habit, logs, habit.startDate, today, today, weekStartsMonday)
    return {
      current: currentStreak(habit, logs, today, weekStartsMonday),
      longest: longestStreak(habit, logs, today, weekStartsMonday),
      week,
      month30,
      all,
      total: logs.filter((l) => l.count >= targetFor(habit)).length,
    }
  }, [habit, logs, today, weekStartsMonday])

  const unit = isWeekly(habit) ? 'weeks' : 'days'
  const categories = [...new Set(allHabits.map((h) => h.category).filter(Boolean))].sort()

  const run = async (fn, message) => {
    try {
      await fn()
      if (message) toast.success(message)
    } catch (err) {
      toast.error('Something went wrong', { description: err.message })
    }
  }

  // Month calendar grid
  const [y, m] = month.split('-').map(Number)
  const first = dateKey(new Date(y, m - 1, 1))
  const gridStart = weekStartKey(first, weekStartsMonday)
  const cells = Array.from({ length: 42 }, (_, i) => addDaysKey(gridStart, i))
  const monthLabel = new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const weekdayNames = Array.from({ length: 7 }, (_, i) => parseKey(addDaysKey(gridStart, i)).toLocaleDateString(undefined, { weekday: 'short' }))
  const shiftMonth = (delta) => {
    const d = new Date(y, m - 1 + delta, 1)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const monthStats = completionRate(habit, logs, first, dateKey(new Date(y, m, 0)), today, weekStartsMonday)
  const recent = [...logs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10)

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => onNavigate('habits')}>
          <ArrowLeft size={14} /> Habits
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil size={13} /> Edit
          </Button>
          {habit.status === 'active' && (
            <Button variant="secondary" size="sm" onClick={() => run(() => pauseHabit(habit.id), 'Habit paused — paused days never count as missed')}>
              <Pause size={13} /> Pause
            </Button>
          )}
          {habit.status === 'paused' && (
            <Button variant="secondary" size="sm" onClick={() => run(() => resumeHabit(habit.id), 'Habit resumed')}>
              <Play size={13} /> Resume
            </Button>
          )}
          {habit.status !== 'archived' ? (
            <Button variant="secondary" size="sm" onClick={() => setConfirm('archive')}>
              <Archive size={13} /> Archive
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => run(() => unarchiveHabit(habit.id), 'Habit restored')}>
              <ArchiveRestore size={13} /> Restore
            </Button>
          )}
          <Button variant="danger" size="sm" onClick={() => setConfirm('delete')}>
            <Trash2 size={13} /> Delete
          </Button>
        </div>
      </div>

      <Panel className="p-5">
        <div className="flex flex-wrap items-start gap-4">
          <HabitIcon habit={habit} size={22} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-ink">{habit.name}</h2>
              {habit.status !== 'active' && <Badge tone={habit.status === 'paused' ? 'warn' : 'neutral'}>{habit.status}</Badge>}
              {habit.kind === 'quit' && <Badge tone="info">Quit habit</Badge>}
              {habit.category && <Badge tone="neutral">#{habit.category}</Badge>}
            </div>
            <p className="mt-1 text-2xs text-muted">
              {scheduleLabel(habit)}
              {targetFor(habit) > 1 ? ` · ${targetFor(habit)} ${habit.unit || 'check-ins'} per day` : ''} · since {formatShortDate(habit.startDate)}
              {habit.reminder?.enabled ? ` · reminder ${habit.reminder.time}` : ''}
            </p>
            {habit.description && <p className="mt-2 whitespace-pre-wrap text-[0.8125rem] leading-relaxed text-muted">{habit.description}</p>}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Stat icon={Flame} label="Current streak" value={stats.current} sub={unit} tone="warn" />
          <Stat icon={Trophy} label="Longest streak" value={stats.longest} sub={unit} />
          <Stat label="Last 7 days" value={stats.week.rate === null ? '—' : `${Math.round(stats.week.rate * 100)}%`} sub={`${stats.week.done}/${stats.week.expected}`} />
          <Stat label="Last 30 days" value={stats.month30.rate === null ? '—' : `${Math.round(stats.month30.rate * 100)}%`} sub={`${stats.month30.done}/${stats.month30.expected}`} />
          <Stat label="All time" value={stats.all.rate === null ? '—' : `${Math.round(stats.all.rate * 100)}%`} sub={`${stats.total} completed days`} />
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <Panel className="p-4">
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
              <ChevronLeft size={15} />
            </Button>
            <div className="text-center">
              <p className="text-[0.8125rem] font-semibold text-ink">{monthLabel}</p>
              <p className="text-[0.625rem] text-faint">{monthStats.rate === null ? 'No scheduled days yet' : `${Math.round(monthStats.rate * 100)}% consistency`}</p>
            </div>
            <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => shiftMonth(1)} disabled={month >= today.slice(0, 7)}>
              <ChevronRight size={15} />
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[0.5625rem] font-semibold uppercase tracking-[0.06em] text-faint">
            {weekdayNames.map((n) => (
              <span key={n}>{n}</span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((k) => {
              const inMonth = k.slice(0, 7) === month
              const status = dayStatus(habit, byDate, k, today)
              const clickable = inMonth && !['future', 'before', 'paused'].includes(status) && habit.status !== 'archived'
              return (
                <button
                  key={k}
                  type="button"
                  disabled={!clickable}
                  onClick={() => run(() => toggleHabitDay(habit, k, today))}
                  title={`${formatShortDate(k)}: ${STATUS_LABEL[status]}`}
                  aria-label={`${formatShortDate(k)}: ${STATUS_LABEL[status]}`}
                  className={cn(
                    'flex aspect-square items-center justify-center rounded-lg font-mono text-[0.6875rem] tabular-nums transition-transform enabled:hover:scale-105 disabled:cursor-default',
                    inMonth ? STATUS_STYLE[status] : 'text-faint/25',
                    k === today && 'ring-1 ring-accent',
                  )}
                >
                  {parseKey(k).getDate()}
                </button>
              )
            })}
          </div>
          <Legend />
        </Panel>

        <Panel>
          <PanelHeader title="Recent check-ins" subtitle="From your actual habit log" icon={Check} />
          <div className="px-4 pb-4 pt-2">
            {recent.length === 0 ? (
              <p className="text-2xs text-faint">No check-ins yet.</p>
            ) : (
              <ul className="space-y-1">
                {recent.map((l) => (
                  <li key={l.id} className="flex items-center justify-between rounded-lg bg-sunken/40 px-2.5 py-1.5 text-2xs">
                    <span className="text-ink">{parseKey(l.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                    <span className={cn('font-mono tabular-nums', l.count >= targetFor(habit) ? 'text-ok' : 'text-warn')}>
                      {l.count}/{targetFor(habit)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {isWeekly(habit) && (
              <div className="mt-3">
                <p className="text-[0.625rem] text-faint">This week</p>
                {(() => {
                  const w = weekProgress(habit, logs, today, weekStartsMonday)
                  return (
                    <>
                      <ProgressBar value={w.target ? (Math.min(w.done, w.target) / w.target) * 100 : 0} size="sm" className="mt-1" tone={w.met ? 'ok' : 'accent'} />
                      <p className="mt-1 text-2xs text-muted">
                        {w.done} of {w.target} done
                      </p>
                    </>
                  )
                })()}
              </div>
            )}
          </div>
        </Panel>
      </div>

      <HabitForm open={editOpen} onClose={() => setEditOpen(false)} habit={habit} categories={categories} onSaved={() => toast.success('Habit updated')} />
      <ConfirmDialog
        open={confirm === 'archive'}
        onClose={() => setConfirm(null)}
        tone="accent"
        title="Archive this habit?"
        message="It stops appearing in your daily list. Its history and statistics are kept, and you can restore it at any time."
        confirmLabel="Archive"
        onConfirm={() => run(() => archiveHabit(habit.id), 'Habit archived')}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title="Delete this habit?"
        message={`"${habit.name}" and all ${logs.length} check-in${logs.length === 1 ? '' : 's'} will be permanently deleted on every device. Archive it instead if you want to keep the history.`}
        confirmLabel="Delete habit"
        onConfirm={async () => {
          await deleteHabit(habit.id)
          toast.success('Habit deleted')
          onNavigate('habits')
        }}
      />
    </div>
  )
}

function Stat({ icon: Icon, label, value, sub, tone }) {
  return (
    <div className="rounded-xl border hairline bg-sunken/50 px-3 py-2.5">
      <p className="flex items-center gap-1 text-[0.5625rem] font-semibold uppercase tracking-[0.1em] text-faint">
        {Icon && <Icon size={10} className={tone === 'warn' ? 'text-warn' : ''} />}
        {label}
      </p>
      <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">{value}</p>
      {sub && <p className="text-[0.625rem] text-faint">{sub}</p>}
    </div>
  )
}
