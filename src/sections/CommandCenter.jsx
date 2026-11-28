import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'framer-motion'
import {
  ArrowRight, CalendarClock, CheckCircle2, Flame, LayoutGrid, ListChecks, Plus,
  Settings2, Sparkles, Target, Timer, TrendingUp,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db, setTaskDone, updateTask } from '../lib/db.js'
import { addDaysKey, dueLabel, formatLongDate, greetingFor, isOverdue, todayKey } from '../lib/date.js'
import {
  currentStreak, focusMinutesOn, overdueTasks, productivityScore, todaysTasks,
  upcomingDeadlines, weeklyTaskSeries, weekProgress, sortByPriority, PRIORITY_META,
} from '../lib/tasks.js'
import { cn, formatMinutes } from '../lib/utils.js'
import { useSettings } from '../store/SettingsContext.jsx'
import { useToast } from '../store/ToastContext.jsx'
import { Badge, EmptyState, ProgressBar, ProgressRing } from '../components/ui/Display.jsx'
import { Panel, PanelHeader } from '../components/ui/Panel.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Modal } from '../components/ui/Modal.jsx'
import { Switch } from '../components/ui/Field.jsx'
import TaskRow from '../components/tasks/TaskRow.jsx'
import { useTaskDrawer } from '../components/tasks/TaskDrawer.jsx'

const DEFAULT_WIDGETS = {
  score: true, today: true, priorities: true, deadlines: true, weekly: true, focus: true, streak: true, goals: true,
}

export default function CommandCenter({ onNavigate, onQuickAdd }) {
  const { settings, update } = useSettings()
  const toast = useToast()
  const [now, setNow] = useState(() => new Date())
  const [customize, setCustomize] = useState(false)
  const drawer = useTaskDrawer()

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(id)
  }, [])

  const widgets = { ...DEFAULT_WIDGETS, ...(settings.widgets || {}) }
  const today = todayKey()

  const data = useLiveQuery(async () => {
    const [tasks, focusSessions, habits, habitLogs, goals] = await Promise.all([
      db.tasks.toArray(),
      db.focusSessions.toArray(),
      db.habits.toArray(),
      db.habitLogs.toArray(),
      db.goals.toArray(),
    ])
    return { tasks, focusSessions, habits, habitLogs, goals }
  }, [])

  const view = useMemo(() => {
    if (!data) return null
    const { tasks, focusSessions, habits, habitLogs, goals } = data
    const parents = tasks.filter((t) => !t.parentId)
    const score = productivityScore({ tasks: parents, focusSessions, habits, habitLogs, settings }, today)
    const todays = todaysTasks(parents, today)
    const priorities = sortByPriority(
      parents.filter((t) => t.status !== 'done' && (PRIORITY_META[t.priority]?.rank ?? 0) >= 3),
    ).slice(0, 6)
    const deadlines = upcomingDeadlines(parents, 14, today).slice(0, 6)
    const late = overdueTasks(parents, today)
    const weekly = weeklyTaskSeries(parents, 7, today)
    const week = weekProgress(parents, today)
    const focusMin = focusMinutesOn(focusSessions, today)
    const streak = currentStreak(habitLogs, today)
    const activeGoals = goals.filter((g) => g.status !== 'done')
    const goalPct = activeGoals.length
      ? activeGoals.reduce((s, g) => s + (Number(g.progress) || 0), 0) / activeGoals.length
      : null
    const doneToday = todays.filter((t) => t.status === 'done').length
    return {
      score, todays, priorities, deadlines, late, weekly, week, focusMin, streak,
      activeGoals, goalPct, doneToday,
      openCount: parents.filter((t) => t.status !== 'done').length,
      habits: habits.filter((h) => !h.archived).length,
    }
  }, [data, settings, today])

  if (!data || !view) {
    return (
      <div className="mx-auto max-w-7xl space-y-4 p-5">
        <div className="skeleton h-40 w-full rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="skeleton h-64 rounded-2xl lg:col-span-2" />
          <div className="skeleton h-64 rounded-2xl" />
        </div>
      </div>
    )
  }

  const name = settings.userName?.trim()
  const hour = now.getHours()
  const score = view.score.score
  const targetMin = Number(settings.dailyFocusTargetMin) || 0
  const focusPct = targetMin ? Math.min(100, (view.focusMin / targetMin) * 100) : 0

  const toggle = async (task) => {
    const done = task.status !== 'done'
    await setTaskDone(task.id, done)
    if (done) toast.success('Task completed', { description: task.title })
  }

  const postpone = async (task) => {
    const next = addDaysKey(task.due || today, 1)
    await updateTask(task.id, { due: next, postponedFrom: task.due || null, postponeCount: (task.postponeCount || 0) + 1 })
    toast.info('Postponed', { description: `${task.title} → ${dueLabel(next)}` })
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-5">
      {/* Hero */}
      <Panel glass className="overflow-hidden">
        <div className="pointer-events-none absolute inset-0 hero-gradient opacity-90" aria-hidden="true" />
        <div className="relative flex flex-col gap-6 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent" icon={Sparkles}>
                {formatLongDate(now)}
              </Badge>
              {view.late.length > 0 && (
                <Badge tone="danger" icon={CalendarClock}>
                  {view.late.length} overdue
                </Badge>
              )}
            </div>

            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-ink sm:text-[1.75rem]">
              {greetingFor(now)}
              {name ? `, ${name}` : ''}
            </h2>
            <p className="mt-1.5 max-w-lg text-[0.8125rem] leading-relaxed text-muted">
              {score === null
                ? 'Nothing is scheduled for today yet. Capture your first task and NEXUS will start measuring your day from real activity.'
                : view.doneToday === 0
                  ? `${view.todays.length} task${view.todays.length === 1 ? '' : 's'} on the board today. Pick the highest priority one and start.`
                  : `${view.doneToday} of ${view.todays.length} of today's tasks are done. ${view.openCount} still open overall.`}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-2xs text-muted">
              <span className="text-lg font-semibold tabular-nums text-ink">
                {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
              </span>
              <span className="flex items-center gap-1.5">
                <ListChecks size={12} className="text-faint" /> {view.openCount} open tasks
              </span>
              <span className="flex items-center gap-1.5">
                <Timer size={12} className="text-faint" /> {formatMinutes(view.focusMin)} focus today
              </span>
              <span className="flex items-center gap-1.5">
                <Flame size={12} className="text-faint" /> {view.streak}-day streak
              </span>
            </div>
          </div>

          {widgets.score && (
            <div className="flex shrink-0 items-center gap-5 self-center md:self-auto">
              <ProgressRing value={score ?? 0} size={132} stroke={10}>
                <span className="font-mono text-3xl font-semibold tabular-nums leading-none text-ink">
                  {score === null ? '—' : score}
                </span>
                <span className="mt-1 text-[0.5625rem] font-semibold uppercase tracking-[0.14em] text-faint">
                  {score === null ? 'no data' : 'daily score'}
                </span>
              </ProgressRing>
              <div className="hidden w-44 space-y-2 sm:block">
                {view.score.parts.length === 0 && (
                  <p className="text-2xs leading-relaxed text-faint">
                    The score is rule-based and only counts components that have real data today.
                  </p>
                )}
                {view.score.parts.map((p) => (
                  <div key={p.id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-2xs text-muted">{p.label}</span>
                      <span className="shrink-0 font-mono text-2xs tabular-nums text-faint">{Math.round(p.ratio * 100)}%</span>
                    </div>
                    <ProgressBar value={p.ratio * 100} size="xs" className="mt-1" />
                  </div>
                ))}
                <p className="pt-0.5 text-[0.5625rem] leading-relaxed text-faint">
                  Rule-based score · weights {view.score.parts.map((p) => p.weight).join('/')}
                </p>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* Stat strip */}
      <div className="flex flex-wrap gap-3">
        <MiniStat
          className="min-w-[11rem]"
          icon={CheckCircle2}
          label="Today's tasks"
          value={`${view.doneToday}/${view.todays.length}`}
          sub={view.todays.length ? `${Math.round((view.doneToday / view.todays.length) * 100)}% complete` : 'nothing due'}
          pct={view.todays.length ? (view.doneToday / view.todays.length) * 100 : 0}
        />
        {widgets.focus && (
          <MiniStat
            className="min-w-[11rem]"
            icon={Timer}
            label="Focus time"
            value={formatMinutes(view.focusMin)}
            sub={targetMin ? `${Math.round(focusPct)}% of ${formatMinutes(targetMin)} target` : 'no target set'}
            pct={focusPct}
            tone={focusPct >= 100 ? 'ok' : 'accent'}
          />
        )}
        {widgets.streak && (
          <MiniStat
            className="min-w-[11rem]"
            icon={Flame}
            label="Habit streak"
            value={`${view.streak}d`}
            sub={view.habits ? `${view.habits} habit${view.habits === 1 ? '' : 's'} tracked` : 'habits arrive in Phase 3'}
            pct={0}
            tone={view.streak > 0 ? 'ok' : 'accent'}
          />
        )}
        {widgets.goals && (
          <MiniStat
            className="min-w-[11rem]"
            icon={Target}
            label="Goal progress"
            value={view.goalPct === null ? '—' : `${Math.round(view.goalPct)}%`}
            sub={view.activeGoals.length ? `${view.activeGoals.length} active goal${view.activeGoals.length === 1 ? '' : 's'}` : 'goals arrive in Phase 3'}
            pct={view.goalPct ?? 0}
          />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Today */}
        {widgets.today && (
          <Panel className="lg:col-span-2">
            <PanelHeader
              title="Today"
              subtitle={`${view.todays.length} task${view.todays.length === 1 ? '' : 's'} · due today, overdue or completed`}
              icon={ListChecks}
              action={
                <Button variant="ghost" size="xs" onClick={onQuickAdd}>
                  <Plus size={13} /> Add
                </Button>
              }
            />
            <div className="mt-1 max-h-[22rem] overflow-y-auto px-2 pb-3">
              {view.todays.length === 0 ? (
                <EmptyState
                  compact
                  icon={CheckCircle2}
                  title="Nothing due today"
                  description="Add a task with Ctrl+Shift+A, or capture one from the Tasks section."
                  action={
                    <Button variant="subtleAccent" size="xs" onClick={() => onNavigate('tasks')}>
                      Open Tasks <ArrowRight size={12} />
                    </Button>
                  }
                />
              ) : (
                sortByPriority(view.todays).map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    subtasks={data.tasks.filter((t) => (task.subtaskIds || []).includes(t.id))}
                    onToggle={toggle}
                    onOpen={drawer.open}
                    onPostpone={task.due ? postpone : null}
                  />
                ))
              )}
            </div>
          </Panel>
        )}

        {/* Weekly */}
        {widgets.weekly && (
          <Panel>
            <PanelHeader title="Weekly progress" subtitle="Completed vs created, last 7 days" icon={TrendingUp} />
            <div className="h-[13.5rem] px-2 pb-3 pt-2">
              {view.weekly.every((d) => d.completed === 0 && d.created === 0) ? (
                <EmptyState compact icon={TrendingUp} title="No activity yet" description="Completed and created tasks will appear here after your first day of use." />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={view.weekly} margin={{ top: 6, right: 8, bottom: 0, left: -22 }}>
                    <defs>
                      <linearGradient id="cc-completed" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="rgb(var(--c-accent))" stopOpacity={0.42} />
                        <stop offset="100%" stopColor="rgb(var(--c-accent))" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgb(var(--c-line))" strokeOpacity={0.07} vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'rgb(var(--c-faint))' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'rgb(var(--c-faint))' }} axisLine={false} tickLine={false} width={34} />
                    <Tooltip
                      contentStyle={{
                        background: 'rgb(var(--c-raised))',
                        border: '1px solid rgb(var(--c-line) / 0.14)',
                        borderRadius: 12,
                        fontSize: 11,
                        boxShadow: 'var(--shadow-pop)',
                      }}
                      labelStyle={{ color: 'rgb(var(--c-ink))', fontWeight: 600 }}
                      cursor={{ stroke: 'rgb(var(--c-line))', strokeOpacity: 0.18 }}
                    />
                    <Area type="monotone" dataKey="created" name="Created" stroke="rgb(var(--c-faint))" strokeWidth={1.6} fill="none" dot={false} />
                    <Area type="monotone" dataKey="completed" name="Completed" stroke="rgb(var(--c-accent))" strokeWidth={2.2} fill="url(#cc-completed)" dot={{ r: 2.4, strokeWidth: 0, fill: 'rgb(var(--c-accent))' }} activeDot={{ r: 4 }} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="border-t hairline px-4 py-3">
              <div className="flex items-center justify-between text-2xs">
                <span className="text-muted">Week completion</span>
                <span className="font-mono font-semibold tabular-nums text-ink">{Math.round(view.week.pct)}%</span>
              </div>
              <ProgressBar value={view.week.pct} size="sm" className="mt-2" tone="gradient" />
            </div>
          </Panel>
        )}

        {/* Priorities */}
        {widgets.priorities && (
          <Panel className="lg:col-span-2">
            <PanelHeader title="Priority queue" subtitle="Open high and urgent tasks, highest first" icon={Flame} />
            <div className="mt-1 max-h-[17rem] overflow-y-auto px-2 pb-3">
              {view.priorities.length === 0 ? (
                <EmptyState compact icon={Flame} title="No high-priority work open" description="Nothing urgent is waiting. That is a good place to be." />
              ) : (
                view.priorities.map((task) => (
                  <TaskRow key={task.id} task={task} compact onToggle={toggle} onOpen={drawer.open} />
                ))
              )}
            </div>
          </Panel>
        )}

        {/* Deadlines */}
        {widgets.deadlines && (
          <Panel>
            <PanelHeader
              title="Upcoming deadlines"
              subtitle="Next 14 days"
              icon={CalendarClock}
              action={
                <Button variant="ghost" size="xs" onClick={() => onNavigate('planner')}>
                  Planner
                </Button>
              }
            />
            <div className="mt-1 max-h-[17rem] overflow-y-auto px-2 pb-3">
              {view.deadlines.length === 0 ? (
                <EmptyState compact icon={CalendarClock} title="No deadlines in range" description="Add a due date to a task and it will show up here." />
              ) : (
                <ul className="space-y-1">
                  {view.deadlines.map((d) => {
                    const late = isOverdue(d.due, today)
                    return (
                      <li key={d.id}>
                        <button
                          type="button"
                          onClick={() => drawer.open(d)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-line/[0.06]"
                        >
                          <span className={cn('h-6 w-[2px] shrink-0 rounded-full', late ? 'bg-danger' : 'bg-accent/60')} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[0.8125rem] text-ink">{d.title}</span>
                            <span className="block text-[0.625rem] text-faint">
                              {d.category ? `${d.category} · ` : ''}
                              {d.estimateMinutes ? `${d.estimateMinutes}m` : PRIORITY_META[d.priority]?.label}
                            </span>
                          </span>
                          <Badge tone={late ? 'danger' : 'neutral'}>{dueLabel(d.due, today)}</Badge>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </Panel>
        )}
      </div>

      <div className="flex justify-end">
        <Button variant="ghost" size="xs" onClick={() => setCustomize(true)}>
          <Settings2 size={13} /> Customize widgets
        </Button>
      </div>

      <Modal open={customize} onClose={() => setCustomize(false)} size="sm" title="Customize widgets" icon={LayoutGrid}
        subtitle="Visibility is stored locally in your settings.">
        <div className="space-y-1">
          {Object.entries(DEFAULT_WIDGETS).map(([key, def]) => (
            <Switch
              key={key}
              label={WIDGET_LABELS[key]}
              checked={widgets[key] ?? def}
              onChange={(v) => update({ widgets: { ...widgets, [key]: v } })}
            />
          ))}
        </div>
      </Modal>
    </div>
  )
}

const WIDGET_LABELS = {
  score: 'Daily productivity score',
  today: "Today's tasks",
  priorities: 'Priority queue',
  deadlines: 'Upcoming deadlines',
  weekly: 'Weekly progress',
  focus: 'Focus time stat',
  streak: 'Habit streak stat',
  goals: 'Goal progress stat',
}

function MiniStat({ icon: Icon, label, value, sub, pct = 0, tone = 'accent', className }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}
      className={cn('panel relative flex-1 overflow-hidden p-3.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">{label}</span>
        <span className={cn('flex h-6 w-6 items-center justify-center rounded-md border',
          tone === 'ok' ? 'border-ok/25 bg-ok/12 text-ok' : 'border-accent/25 bg-accent-soft text-accent')}>
          <Icon size={13} strokeWidth={2.1} />
        </span>
      </div>
      <p className="mt-2 font-mono text-[1.375rem] font-semibold leading-none tabular-nums text-ink">{value}</p>
      <p className="mt-1.5 truncate text-2xs text-muted">{sub}</p>
      <ProgressBar value={pct} size="xs" className="mt-2.5" tone={tone} />
    </motion.div>
  )
}
