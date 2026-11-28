import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock, CheckCircle2, Clock3, Flag, Lightbulb, LineChart, PieChart, Repeat2, Target, Timer, TrendingUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { db } from '../lib/db.js'
import { todayKey } from '../lib/date.js'
import {
  RANGE_PRESETS, completionsByWeekday, dailySeries, estimateAccuracy, focusByHour, focusStats, goalStats, habitStats, insights,
  monthlyFocus, resolveRange, taskStats, timeByCategory,
} from '../lib/analytics.js'
import { cn, formatMinutes } from '../lib/utils.js'
import { useSettings } from '../store/SettingsContext.jsx'
import { Badge, EmptyState, ProgressBar } from '../components/ui/Display.jsx'
import { Input, Select } from '../components/ui/Field.jsx'
import { Panel, PanelHeader } from '../components/ui/Panel.jsx'
import ChartCard, { PercentLine, SimpleBars } from '../components/charts/ChartCard.jsx'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`)

export default function Analytics({ onNavigate }) {
  const { settings } = useSettings()
  const weekStartsMonday = settings.weekStartsMonday !== false
  const today = todayKey()
  const [preset, setPreset] = useState('30d')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const range = resolveRange(preset, custom, today)

  const data = useLiveQuery(async () => {
    const [tasks, sessions, habits, habitLogs, goals, milestones, blocks] = await Promise.all([
      db.tasks.toArray(),
      db.focusSessions.toArray(),
      db.habits.toArray(),
      db.habitLogs.toArray(),
      db.goals.toArray(),
      db.milestones.toArray(),
      db.timeBlocks.toArray(),
    ])
    return { tasks, sessions, habits, habitLogs, goals, milestones, blocks }
  }, [])

  const view = useMemo(() => {
    if (!data) return null
    const series = dailySeries(data, range, today, weekStartsMonday)
    const byWeekday = completionsByWeekday(data.tasks, range)
    const ordered = weekStartsMonday ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6]
    return {
      tasks: taskStats(data.tasks, range, today),
      focus: focusStats(data.sessions, range),
      habits: habitStats(data.habits, data.habitLogs, range, today, weekStartsMonday),
      goals: goalStats(data.goals, data.milestones, data.tasks, range, today),
      series,
      weekday: ordered.map((d) => ({ label: WEEKDAYS[d], completed: byWeekday[d] })),
      hours: focusByHour(data.sessions, range).map((m, h) => ({ label: new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' }), minutes: Math.round(m) })),
      monthly: monthlyFocus(data.sessions, 6, today),
      distribution: timeByCategory(data, range),
      accuracy: estimateAccuracy(data.tasks, data.sessions, range),
      insights: insights(data, range, today, weekStartsMonday),
    }
    // range is derived from preset/custom/today
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, preset, custom.from, custom.to, today, weekStartsMonday])

  if (!view) {
    return (
      <div className="mx-auto max-w-7xl space-y-3 p-4 sm:p-5">
        <div className="skeleton h-12 w-full rounded-xl" />
        <div className="skeleton h-64 w-full rounded-2xl" />
      </div>
    )
  }

  const hasAnything = data.tasks.length || data.sessions.length || data.habits.length || data.goals.length
  const days = view.series.length
  const { tasks, focus, habits, goals } = view
  const peakHour = view.hours.reduce((best, h) => (h.minutes > best.minutes ? h : best), { minutes: 0 })

  // Category colours follow the category (alphabetical, fixed), never its rank.
  const allCats = [...new Set([...view.distribution.recorded, ...view.distribution.scheduled, ...view.distribution.estimated].map((r) => r.category))].sort()
  const colorOf = (cat) => {
    const i = allCats.indexOf(cat)
    return i < 7 ? `var(--series-${i + 1})` : 'rgb(var(--c-faint))'
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5">
      {/* Filters */}
      <Panel className="flex flex-wrap items-center gap-2 p-2.5">
        <Select aria-label="Date range" value={preset} onChange={(e) => setPreset(e.target.value)} className="h-8 w-auto text-2xs">
          {RANGE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </Select>
        {preset === 'custom' && (
          <>
            <Input type="date" aria-label="From" max={today} value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="h-8 w-auto text-2xs" />
            <span className="text-2xs text-faint">to</span>
            <Input type="date" aria-label="To" max={today} value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="h-8 w-auto text-2xs" />
          </>
        )}
        <span className="ml-auto text-2xs text-faint">
          {new Date(`${range.from}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} –{' '}
          {new Date(`${range.to}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · {days} day{days === 1 ? '' : 's'} · local time
        </span>
      </Panel>

      {!hasAnything ? (
        <Panel>
          <EmptyState icon={LineChart} title="Nothing to analyse yet" description="Analytics are built only from your real activity. Complete tasks, run focus sessions and check in habits, and patterns will appear here." />
        </Panel>
      ) : (
        <>
          {/* Insights */}
          <Panel>
            <PanelHeader title="Insights" subtitle="Observations from your records — each one shows what it is based on" icon={Lightbulb} />
            <div className="grid gap-2 px-3 pb-3 pt-2 md:grid-cols-2">
              {view.insights.length === 0 && <p className="px-1 py-2 text-2xs text-faint">Not enough data in this period for reliable observations yet.</p>}
              {view.insights.map((x) => (
                <div key={x.id} className="rounded-xl border hairline bg-sunken/40 px-3 py-2.5">
                  <p className={cn('text-[0.8125rem] font-medium', x.tone === 'danger' ? 'text-danger' : x.tone === 'warn' ? 'text-warn' : x.tone === 'ok' ? 'text-ok' : 'text-ink')}>{x.title}</p>
                  <p className="mt-0.5 text-2xs leading-relaxed text-muted">{x.basis}</p>
                </div>
              ))}
            </div>
          </Panel>

          {/* Productivity */}
          <SectionTitle icon={CheckCircle2} title="Productivity" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 [&>*]:min-w-0">
            <Tile label="Tasks completed" value={tasks.completed} sub={`${tasks.created} created`} />
            <Tile label="Completion rate" value={pct(tasks.completionRate)} sub={tasks.dueCount ? `of ${tasks.dueCount} tasks due in period` : 'no tasks were due'} />
            <Tile label="Pending now" value={tasks.pending} sub="active tasks" />
            <Tile label="Overdue now" value={tasks.overdue} sub="past due date" tone={tasks.overdue ? 'danger' : undefined} />
            <Tile label="Per day" value={(tasks.completed / days).toFixed(1)} sub="completed on average" />
          </div>
          <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
            <ChartCard
              className="lg:col-span-2"
              title="Tasks completed per day"
              subtitle="By local completion date"
              icon={TrendingUp}
              empty={!view.series.some((d) => d.completed)}
              table={{ columns: ['Day', 'Completed', 'Created'], rows: view.series.map((d) => [d.label, d.completed, d.created]) }}
            >
              <SimpleBars data={view.series} dataKey="completed" name="Completed" />
            </ChartCard>
            <ChartCard
              title="By day of week"
              subtitle="Completions in this period"
              icon={CalendarClock}
              empty={!view.weekday.some((d) => d.completed)}
              table={{ columns: ['Day', 'Completed'], rows: view.weekday.map((d) => [d.label, d.completed]) }}
            >
              <SimpleBars data={view.weekday} dataKey="completed" name="Completed" highlight={(d) => d.completed === Math.max(...view.weekday.map((x) => x.completed))} />
            </ChartCard>
          </div>

          {/* Focus */}
          <SectionTitle icon={Timer} title="Focus" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 [&>*]:min-w-0">
            <Tile label="Total focus" value={formatMinutes(focus.totalMin)} sub={`${formatMinutes(focus.perDayAvgMin)} per day on average`} />
            <Tile label="Sessions" value={focus.sessions} sub={`longest ${formatMinutes(focus.longestMin)}`} />
            <Tile label="Average session" value={formatMinutes(focus.avgMin)} sub="recorded time" />
            <Tile label="Consistency" value={pct(focus.consistency)} sub={`${focus.activeDays} of ${days} days with focus`} />
            <Tile label="Peak hour" value={peakHour.minutes ? peakHour.label : '—'} sub={peakHour.minutes ? `${formatMinutes(peakHour.minutes)} in that hour` : 'no sessions'} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
            <ChartCard
              className="lg:col-span-2"
              title="Focus minutes per day"
              subtitle="Recorded sessions only (breaks excluded)"
              icon={Timer}
              empty={!focus.sessions}
              table={{ columns: ['Day', 'Minutes'], rows: view.series.map((d) => [d.label, d.focusMin]) }}
            >
              <SimpleBars data={view.series} dataKey="focusMin" name="Focus" unit=" min" />
            </ChartCard>
            <ChartCard
              title="Monthly trend"
              subtitle="Recorded focus, last 6 months"
              icon={TrendingUp}
              empty={!view.monthly.some((m) => m.minutes)}
              table={{ columns: ['Month', 'Minutes'], rows: view.monthly.map((m) => [m.label, m.minutes]) }}
            >
              <SimpleBars data={view.monthly} dataKey="minutes" name="Focus" unit=" min" />
            </ChartCard>
          </div>
          <ChartCard
            title="When you focus"
            subtitle="Recorded focus by hour of day, this period"
            icon={Clock3}
            height={170}
            empty={!focus.sessions}
            table={{ columns: ['Hour', 'Minutes'], rows: view.hours.filter((h) => h.minutes).map((h) => [h.label, h.minutes]) }}
          >
            <SimpleBars data={view.hours} dataKey="minutes" name="Focus" unit=" min" />
          </ChartCard>

          {/* Habits */}
          <SectionTitle icon={Repeat2} title="Habits" />
          <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
            <Panel className="lg:col-span-1">
              <PanelHeader title="Consistency" subtitle="Scheduled check-ins completed" icon={Repeat2} />
              <div className="px-4 pb-4 pt-3">
                <p className="font-mono text-3xl font-semibold tabular-nums text-ink">{pct(habits.overall)}</p>
                <p className="text-2xs text-muted">
                  {habits.done} of {habits.expected} scheduled check-ins in this period
                </p>
                <ul className="mt-3 space-y-2">
                  {habits.rows.length === 0 && <li className="text-2xs text-faint">No habits yet.</li>}
                  {[...habits.rows]
                    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1))
                    .map((r) => (
                      <li key={r.habit.id}>
                        <button type="button" onClick={() => onNavigate('habits', r.habit.id)} className="w-full text-left">
                          <div className="flex items-baseline justify-between gap-2 text-2xs">
                            <span className="truncate text-ink">{r.habit.name}</span>
                            <span className="shrink-0 font-mono tabular-nums text-muted">
                              {pct(r.rate)} · streak {r.current}/{r.longest}
                            </span>
                          </div>
                          <ProgressBar value={(r.rate ?? 0) * 100} size="xs" className="mt-1" tone={r.rate >= 0.8 ? 'ok' : r.rate >= 0.5 ? 'accent' : 'warn'} />
                        </button>
                      </li>
                    ))}
                </ul>
                <p className="mt-3 text-[0.625rem] text-faint">Streak shown as current/longest. Weekly-target habits count weeks.</p>
              </div>
            </Panel>
            <ChartCard
              className="lg:col-span-2"
              title="Daily habit completion"
              subtitle="Share of daily and weekday habits done each day (weekly targets excluded)"
              icon={TrendingUp}
              empty={!view.series.some((d) => d.habitRate !== null)}
              table={{ columns: ['Day', 'Completed'], rows: view.series.map((d) => [d.label, d.habitRate === null ? '—' : `${d.habitRate}%`]) }}
            >
              <PercentLine data={view.series} dataKey="habitRate" name="Habits done" />
            </ChartCard>
          </div>

          {/* Goals */}
          <SectionTitle icon={Target} title="Goals" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 [&>*]:min-w-0">
            <Tile label="Active goals" value={goals.active} sub="in progress" />
            <Tile label="Completed" value={goals.completedInRange} sub="in this period" tone="ok" />
            <Tile label="Completion rate" value={pct(goals.completionRate)} sub="of all goals, all time" />
            <Tile label="Milestones" value={goals.msTotal ? `${goals.msDone}/${goals.msTotal}` : '—'} sub={`${goals.milestonesDoneInRange} completed in period`} />
            <Tile label="Delayed" value={goals.delayed.length} sub="past deadline" tone={goals.delayed.length ? 'danger' : undefined} />
          </div>
          {goals.rows.length > 0 && (
            <Panel>
              <PanelHeader title="Active goal progress" subtitle="Deadline-sorted" icon={Flag} />
              <ul className="grid gap-2 px-4 pb-4 pt-3 md:grid-cols-2">
                {[...goals.rows]
                  .sort((a, b) => (a.goal.deadline || '9999').localeCompare(b.goal.deadline || '9999'))
                  .map((x) => (
                    <li key={x.goal.id}>
                      <button type="button" onClick={() => onNavigate('goals', x.goal.id)} className="w-full rounded-xl border hairline bg-sunken/40 px-3 py-2 text-left hover:border-accent/35">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-2xs font-medium text-ink">{x.goal.title}</span>
                          {x.deadline && <Badge tone={x.deadline.kind === 'overdue' ? 'danger' : x.deadline.kind === 'soon' ? 'warn' : 'neutral'}>{x.deadline.label}</Badge>}
                        </div>
                        <ProgressBar value={x.progress.pct} size="xs" className="mt-1.5" />
                        <p className="mt-1 text-[0.625rem] text-faint">
                          {Math.round(x.progress.pct)}% · {x.progress.detail}
                        </p>
                      </button>
                    </li>
                  ))}
              </ul>
            </Panel>
          )}

          {/* Time distribution */}
          <SectionTitle icon={PieChart} title="Time distribution" />
          <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
            <Distribution title="Recorded" subtitle="Focus sessions that happened" rows={view.distribution.recorded} colorOf={colorOf} />
            <Distribution title="Scheduled" subtitle="Time blocked on the planner" rows={view.distribution.scheduled} colorOf={colorOf} />
            <Distribution title="Estimated" subtitle="Estimates of tasks completed in period" rows={view.distribution.estimated} colorOf={colorOf} />
          </div>
          <Panel className="p-4">
            <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Planned vs actual</p>
            {view.accuracy.rows.length === 0 ? (
              <p className="mt-2 text-2xs leading-relaxed text-faint">
                Appears once you complete tasks that have an estimate and focus sessions linked to them (pick the task in the Focus Room). Estimates are never treated as time spent.
              </p>
            ) : (
              <>
                <p className="mt-2 text-[0.8125rem] text-ink">
                  {formatMinutes(view.accuracy.estimated)} estimated vs <span className="font-semibold">{formatMinutes(view.accuracy.recorded)} recorded</span> across {view.accuracy.rows.length} task{view.accuracy.rows.length === 1 ? '' : 's'}
                  {view.accuracy.ratio ? ` (${Math.round(view.accuracy.ratio * 100)}% of the estimate)` : ''}.
                </p>
                <ul className="mt-2 space-y-1">
                  {view.accuracy.rows.slice(0, 8).map((r) => (
                    <li key={r.task.id} className="flex items-center justify-between gap-2 text-2xs">
                      <span className="truncate text-muted">{r.task.title}</span>
                      <span className="shrink-0 font-mono tabular-nums text-ink">
                        {r.estimated}m est → {r.recorded}m actual
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        </>
      )}
    </div>
  )
}

function SectionTitle({ icon: Icon, title }) {
  return (
    <h2 className="flex items-center gap-2 pt-2 text-[0.8125rem] font-semibold tracking-tight text-ink">
      <Icon size={14} className="text-accent" /> {title}
    </h2>
  )
}

function Tile({ label, value, sub, tone }) {
  return (
    <Panel className="p-3.5">
      <p className="truncate text-2xs font-semibold uppercase tracking-[0.07em] text-muted">{label}</p>
      <p className={cn('mt-2 font-mono text-[1.375rem] font-semibold leading-none tabular-nums', tone === 'danger' ? 'text-danger' : tone === 'ok' ? 'text-ok' : 'text-ink')}>{value}</p>
      <p className="mt-1.5 truncate text-2xs text-muted">{sub}</p>
    </Panel>
  )
}

/** Labelled horizontal bars: category name and minutes are always visible text. */
function Distribution({ title, subtitle, rows, colorOf }) {
  const total = rows.reduce((s, r) => s + r.minutes, 0)
  const max = Math.max(1, ...rows.map((r) => r.minutes))
  return (
    <Panel>
      <PanelHeader title={title} subtitle={subtitle} />
      <div className="px-4 pb-4 pt-2">
        <p className="font-mono text-xl font-semibold tabular-nums text-ink">{formatMinutes(total)}</p>
        {rows.length === 0 ? (
          <p className="mt-2 text-2xs text-faint">Nothing in this period.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {rows.slice(0, 8).map((r) => (
              <li key={r.category}>
                <div className="flex items-baseline justify-between gap-2 text-2xs">
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-ink">
                    <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: colorOf(r.category) }} aria-hidden="true" />
                    {r.category}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-muted">
                    {formatMinutes(r.minutes)} · {Math.round((r.minutes / total) * 100)}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-line/10">
                  <div className="h-full rounded-full" style={{ width: `${(r.minutes / max) * 100}%`, background: colorOf(r.category) }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  )
}
