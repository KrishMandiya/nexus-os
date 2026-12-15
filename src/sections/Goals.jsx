import { useLiveQuery } from 'dexie-react-hooks'
import {
  Archive, ArrowDown, ArrowLeft, ArrowUp, CalendarClock, Check, CheckCircle2, Flag, History, Link2, ListChecks, Pause, Pencil, Play, Plus,
  RotateCcw, Target, Trash2, X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { db, setTaskDone, updateTask } from '../lib/db.js'
import { dueLabel, formatShortDate, todayKey } from '../lib/date.js'
import { Linkify } from '../lib/markdown.jsx'
import {
  addMilestone, computeGoalProgress, deadlineState, deleteGoal, deleteMilestone, goalMilestones, linkedTasks, recordMetric,
  reorderMilestones, setGoalStatus, setMilestoneDone, updateGoal, updateMilestone,
} from '../lib/goals.js'
import { PRIORITY_META, isTaskDone } from '../lib/tasks.js'
import { cn } from '../lib/utils.js'
import { useToast } from '../store/ToastContext.jsx'
import { Badge, EmptyState, ProgressBar } from '../components/ui/Display.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Input, SegmentedControl, Select } from '../components/ui/Field.jsx'
import { Panel, PanelHeader } from '../components/ui/Panel.jsx'
import { ConfirmDialog } from '../components/ui/Modal.jsx'
import GoalForm from '../components/goals/GoalForm.jsx'
import TaskForm from '../components/tasks/TaskForm.jsx'
import TaskRow from '../components/tasks/TaskRow.jsx'
import { useTaskDrawer } from '../components/tasks/TaskDrawer.jsx'

function useGoalData() {
  return useLiveQuery(async () => {
    const [goals, milestones, tasks, logs] = await Promise.all([db.goals.toArray(), db.milestones.toArray(), db.tasks.toArray(), db.goalLogs.toArray()])
    return { goals, milestones, tasks, logs }
  }, [])
}

export default function Goals({ param, onNavigate }) {
  const data = useGoalData()
  if (!data) {
    return (
      <div className="mx-auto max-w-6xl space-y-3 p-4 sm:p-5">
        <div className="skeleton h-24 w-full rounded-2xl" />
        <div className="skeleton h-64 w-full rounded-2xl" />
      </div>
    )
  }
  if (param) {
    const goal = data.goals.find((g) => g.id === param)
    if (!goal) {
      return (
        <div className="mx-auto max-w-3xl p-5">
          <EmptyState icon={Target} title="Goal not found" description="It may have been deleted on another device." action={<Button size="sm" onClick={() => onNavigate('goals')}>Back to goals</Button>} />
        </div>
      )
    }
    return <GoalDetail goal={goal} {...data} onNavigate={onNavigate} />
  }
  return <GoalOverview {...data} onNavigate={onNavigate} />
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function GoalOverview({ goals, milestones, tasks, onNavigate }) {
  const toast = useToast()
  const today = todayKey()
  const [tab, setTab] = useState('active')
  const [category, setCategory] = useState('all')
  const [formOpen, setFormOpen] = useState(false)

  const enriched = useMemo(
    () =>
      goals.map((g) => {
        const ms = goalMilestones(g, milestones)
        return { goal: g, progress: computeGoalProgress(g, milestones, tasks), deadline: deadlineState(g, today), msDone: ms.filter((m) => m.done).length, msTotal: ms.length, nextMilestone: ms.find((m) => !m.done) }
      }),
    [goals, milestones, tasks, today],
  )
  const categories = [...new Set(goals.map((g) => g.category).filter(Boolean))].sort()
  const counts = Object.fromEntries(['active', 'paused', 'completed', 'archived'].map((s) => [s, goals.filter((g) => g.status === s).length]))
  const active = enriched.filter((e) => e.goal.status === 'active')
  const overdue = active.filter((e) => e.deadline?.kind === 'overdue')
  const avg = active.length ? active.reduce((s, e) => s + e.progress.pct, 0) / active.length : null
  const upcoming = active.filter((e) => e.deadline && e.deadline.kind !== 'overdue').sort((a, b) => a.goal.deadline.localeCompare(b.goal.deadline)).slice(0, 4)
  const finished = goals.filter((g) => g.status === 'completed' || g.status === 'archived').length
  const completionRate = goals.length ? counts.completed / Math.max(1, goals.length - counts.archived + goals.filter((g) => g.status === 'archived' && g.completedAt).length) : null

  const listed = enriched
    .filter((e) => e.goal.status === tab && (category === 'all' || e.goal.category === category))
    .sort((a, b) => (PRIORITY_META[b.goal.priority]?.rank ?? 0) - (PRIORITY_META[a.goal.priority]?.rank ?? 0) || (a.goal.deadline || '9999').localeCompare(b.goal.deadline || '9999'))

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4 sm:p-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryTile label="Active goals" value={counts.active} sub={counts.paused ? `${counts.paused} paused` : 'in progress'} />
        <SummaryTile label="Average progress" value={avg === null ? '—' : `${Math.round(avg)}%`} sub="across active goals" />
        <SummaryTile label="Completed" value={counts.completed} sub={completionRate === null || finished === 0 ? 'none yet' : `${Math.round(completionRate * 100)}% of goals finished`} tone="ok" />
        <SummaryTile label="Overdue" value={overdue.length} sub={overdue.length ? 'past their deadline' : 'nothing overdue'} tone={overdue.length ? 'danger' : undefined} />
      </div>

      {upcoming.length > 0 && (
        <Panel className="p-4">
          <p className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.07em] text-muted">
            <CalendarClock size={12} /> Upcoming deadlines
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {upcoming.map((e) => (
              <button key={e.goal.id} type="button" onClick={() => onNavigate('goals', e.goal.id)} className="flex items-center gap-2 rounded-xl border hairline bg-sunken/50 px-3 py-1.5 text-2xs hover:border-accent/35">
                <span className="h-2 w-2 rounded-full" style={{ background: e.goal.color }} />
                <span className="max-w-[12rem] truncate text-ink">{e.goal.title}</span>
                <Badge tone={e.deadline.kind === 'soon' ? 'warn' : 'neutral'}>{e.deadline.label}</Badge>
              </button>
            ))}
          </div>
        </Panel>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { value: 'active', label: 'Active', count: counts.active },
            { value: 'paused', label: 'Paused', count: counts.paused },
            { value: 'completed', label: 'Completed', count: counts.completed },
            { value: 'archived', label: 'Archived', count: counts.archived },
          ]}
        />
        <div className="flex items-center gap-2">
          {categories.length > 0 && (
            <Select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 w-auto text-2xs">
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
          <Button variant="primary" size="sm" onClick={() => setFormOpen(true)}>
            <Plus size={14} /> New goal
          </Button>
        </div>
      </div>

      {listed.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Target}
            title={tab === 'active' ? 'No active goals' : `No ${tab} goals`}
            description={tab === 'active' ? 'Set a direction, break it into milestones, and link the tasks that move it forward.' : 'Goals appear here when their status changes.'}
            action={
              tab === 'active' && (
                <Button variant="subtleAccent" size="sm" onClick={() => setFormOpen(true)}>
                  <Plus size={13} /> New goal
                </Button>
              )
            }
          />
        </Panel>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {listed.map(({ goal, progress, deadline, msDone, msTotal, nextMilestone }) => (
            <button key={goal.id} type="button" onClick={() => onNavigate('goals', goal.id)} className="panel group relative overflow-hidden p-4 text-left transition-colors hover:border-accent/35">
              <span className="absolute inset-y-0 left-0 w-1" style={{ background: goal.color }} />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[0.8125rem] font-semibold text-ink group-hover:text-accent">{goal.title}</p>
                  <p className="mt-0.5 text-[0.625rem] text-faint">
                    {goal.category || 'Uncategorised'} · {goal.horizon === 'long' ? 'Long-term' : 'Short-term'}
                  </p>
                </div>
                <Badge tone={PRIORITY_META[goal.priority]?.tone || 'neutral'}>{PRIORITY_META[goal.priority]?.label}</Badge>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="font-mono text-xl font-semibold tabular-nums text-ink">{Math.round(goal.status === 'completed' ? 100 : progress.pct)}%</span>
                {deadline && <Badge tone={deadline.kind === 'overdue' ? 'danger' : deadline.kind === 'soon' ? 'warn' : 'neutral'}>{deadline.label}</Badge>}
              </div>
              <ProgressBar value={goal.status === 'completed' ? 100 : progress.pct} size="sm" className="mt-1.5" tone={goal.status === 'completed' ? 'ok' : 'accent'} />
              <p className="mt-2 truncate text-[0.625rem] text-faint">{progress.detail}</p>
              {msTotal > 0 && (
                <p className="mt-1 truncate text-[0.625rem] text-muted">
                  <Flag size={10} className="mr-1 inline" />
                  {msDone}/{msTotal} milestones{nextMilestone ? ` · next: ${nextMilestone.title}` : ''}
                </p>
              )}
            </button>
          ))}
        </div>
      )}

      <GoalForm open={formOpen} onClose={() => setFormOpen(false)} categories={categories} onSaved={(id) => { toast.success('Goal created'); onNavigate('goals', id) }} />
    </div>
  )
}

function SummaryTile({ label, value, sub, tone }) {
  return (
    <Panel className="p-3.5">
      <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">{label}</p>
      <p className={cn('mt-2 font-mono text-[1.375rem] font-semibold leading-none tabular-nums', tone === 'danger' ? 'text-danger' : tone === 'ok' ? 'text-ok' : 'text-ink')}>{value}</p>
      <p className="mt-1.5 truncate text-2xs text-muted">{sub}</p>
    </Panel>
  )
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

const LOG_LABEL = {
  created: 'Goal created',
  'milestone-added': 'Milestone added',
  'milestone-done': 'Milestone completed',
  'milestone-reopened': 'Milestone reopened',
  'task-completed': 'Linked task completed',
  'task-reopened': 'Linked task reopened',
  status: 'Status changed',
  progress: 'Progress updated',
  metric: 'Value recorded',
}

function GoalDetail({ goal, milestones, tasks, logs, goals, onNavigate }) {
  const toast = useToast()
  const drawer = useTaskDrawer()
  const today = todayKey()
  const [editOpen, setEditOpen] = useState(false)
  const [taskFormOpen, setTaskFormOpen] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const [newMilestone, setNewMilestone] = useState('')
  const [newMilestoneDate, setNewMilestoneDate] = useState('')
  const [editingMs, setEditingMs] = useState(null) // { id, title, deadline }
  const [metricText, setMetricText] = useState('')
  const [linkId, setLinkId] = useState('')

  const ms = goalMilestones(goal, milestones)
  const linked = linkedTasks(goal, tasks)
  const progress = computeGoalProgress(goal, milestones, tasks)
  const deadline = deadlineState(goal, today)
  const history = logs.filter((l) => l.goalId === goal.id).sort((a, b) => b.at - a.at)
  const linkable = tasks.filter((t) => !t.parentId && t.status === 'active' && t.goalId !== goal.id)
  const categories = [...new Set(goals.map((g) => g.category).filter(Boolean))].sort()
  const pct = goal.status === 'completed' ? 100 : progress.pct

  const run = async (fn, message) => {
    try {
      await fn()
      if (message) toast.success(message)
    } catch (err) {
      toast.error('Something went wrong', { description: err.message })
    }
  }

  const addMs = async (e) => {
    e.preventDefault()
    if (!newMilestone.trim()) return
    await run(() => addMilestone(goal.id, { title: newMilestone, deadline: newMilestoneDate || null }))
    setNewMilestone('')
    setNewMilestoneDate('')
  }

  const move = (index, dir) => {
    const ids = ms.map((m) => m.id)
    const j = index + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    run(() => reorderMilestones(ids))
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => onNavigate('goals')}>
          <ArrowLeft size={14} /> Goals
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil size={13} /> Edit
          </Button>
          {goal.status === 'active' && (
            <>
              <Button variant="subtleAccent" size="sm" onClick={() => run(() => setGoalStatus(goal.id, 'completed'), 'Goal completed — well done')}>
                <CheckCircle2 size={13} /> Complete
              </Button>
              <Button variant="secondary" size="sm" onClick={() => run(() => setGoalStatus(goal.id, 'paused'), 'Goal paused')}>
                <Pause size={13} /> Pause
              </Button>
            </>
          )}
          {goal.status === 'paused' && (
            <Button variant="secondary" size="sm" onClick={() => run(() => setGoalStatus(goal.id, 'active'), 'Goal resumed')}>
              <Play size={13} /> Resume
            </Button>
          )}
          {(goal.status === 'completed' || goal.status === 'archived') && (
            <Button variant="secondary" size="sm" onClick={() => run(() => setGoalStatus(goal.id, 'active'), 'Goal reopened')}>
              <RotateCcw size={13} /> Reopen
            </Button>
          )}
          {goal.status !== 'archived' && (
            <Button variant="secondary" size="sm" onClick={() => run(() => setGoalStatus(goal.id, 'archived'), 'Goal archived')}>
              <Archive size={13} /> Archive
            </Button>
          )}
          <Button variant="danger" size="sm" onClick={() => setConfirm('delete')}>
            <Trash2 size={13} /> Delete
          </Button>
        </div>
      </div>

      <Panel className="relative overflow-hidden p-5">
        <span className="absolute inset-y-0 left-0 w-1" style={{ background: goal.color }} />
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-tight text-ink">{goal.title}</h2>
          <Badge tone={goal.status === 'completed' ? 'ok' : goal.status === 'active' ? 'accent' : 'neutral'}>{goal.status}</Badge>
          <Badge tone={PRIORITY_META[goal.priority]?.tone || 'neutral'}>{PRIORITY_META[goal.priority]?.label}</Badge>
          {goal.category && <Badge tone="neutral">#{goal.category}</Badge>}
        </div>
        <p className="mt-1 text-2xs text-muted">
          {goal.horizon === 'long' ? 'Long-term' : 'Short-term'}
          {goal.startDate ? ` · started ${formatShortDate(goal.startDate)}` : ''}
          {goal.deadline ? ` · deadline ${formatShortDate(goal.deadline)}` : ' · no deadline'}
          {goal.completedAt && goal.status === 'completed' ? ` · completed ${new Date(goal.completedAt).toLocaleDateString()}` : ''}
        </p>
        {goal.description && (
          <p className="mt-3 whitespace-pre-wrap text-[0.8125rem] leading-relaxed text-muted">
            <Linkify text={goal.description} />
          </p>
        )}

        <div className="mt-4 flex items-baseline justify-between gap-2">
          <span className="font-mono text-3xl font-semibold tabular-nums text-ink">{Math.round(pct)}%</span>
          {deadline && <Badge tone={deadline.kind === 'overdue' ? 'danger' : deadline.kind === 'soon' ? 'warn' : 'neutral'}>{deadline.label}</Badge>}
        </div>
        <ProgressBar value={pct} className="mt-2" tone={goal.status === 'completed' ? 'ok' : 'gradient'} />
        <p className="mt-2 text-2xs text-faint">{progress.detail}</p>

        {goal.progressMode === 'measurable' && goal.status !== 'archived' && (
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault()
              if (metricText.trim() === '') return
              await run(() => recordMetric(goal.id, metricText), 'Value recorded')
              setMetricText('')
            }}
          >
            <Input type="number" inputMode="decimal" aria-label={`New value${goal.metric?.unit ? ` in ${goal.metric.unit}` : ''}`} placeholder={`Current: ${goal.metric?.current ?? 0} ${goal.metric?.unit || ''}`} value={metricText} onChange={(e) => setMetricText(e.target.value)} className="h-8 w-44 text-2xs" />
            <Button type="submit" variant="secondary" size="sm">
              Record value
            </Button>
          </form>
        )}
        {goal.progressMode === 'manual' && goal.status !== 'archived' && (
          <div className="mt-3 flex items-center gap-3">
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              aria-label="Progress percentage"
              defaultValue={goal.manualProgress}
              key={goal.manualProgress}
              onMouseUp={(e) => run(() => updateGoal(goal.id, { progressMode: 'manual', manualProgress: Number(e.currentTarget.value) }))}
              onKeyUp={(e) => run(() => updateGoal(goal.id, { progressMode: 'manual', manualProgress: Number(e.currentTarget.value) }))}
              onTouchEnd={(e) => run(() => updateGoal(goal.id, { progressMode: 'manual', manualProgress: Number(e.currentTarget.value) }))}
              className="flex-1 accent-[rgb(var(--c-accent))]"
            />
            <span className="text-2xs text-faint">drag to update</span>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <Panel>
          <PanelHeader title="Milestones" subtitle={ms.length ? `${ms.filter((m) => m.done).length} of ${ms.length} complete` : 'Break the goal into achievable steps'} icon={Flag} />
          <div className="space-y-1.5 px-3 pb-3 pt-2">
            {ms.map((m, i) => (
              <div key={m.id} className={cn('flex items-center gap-2 rounded-xl border px-2.5 py-2', m.done ? 'border-ok/25 bg-ok/[0.06]' : 'hairline bg-sunken/40')}>
                <button
                  type="button"
                  aria-pressed={m.done}
                  aria-label={m.done ? `Reopen ${m.title}` : `Complete ${m.title}`}
                  onClick={() => run(() => setMilestoneDone(m.id, !m.done))}
                  className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border', m.done ? 'border-ok bg-ok text-white' : 'hairline-strong hover:border-accent')}
                >
                  {m.done && <Check size={12} strokeWidth={3} />}
                </button>
                {editingMs?.id === m.id ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5"
                    onSubmit={async (e) => {
                      e.preventDefault()
                      await run(() => updateMilestone(m.id, { title: editingMs.title, deadline: editingMs.deadline || null }))
                      setEditingMs(null)
                    }}
                  >
                    <Input autoFocus aria-label="Milestone title" value={editingMs.title} maxLength={300} onChange={(e) => setEditingMs({ ...editingMs, title: e.target.value })} className="h-8 min-w-[8rem] flex-1 text-2xs" />
                    <Input type="date" aria-label="Milestone deadline" value={editingMs.deadline || ''} onChange={(e) => setEditingMs({ ...editingMs, deadline: e.target.value })} className="h-8 w-auto text-2xs" />
                    <Button type="submit" size="xs" variant="primary">
                      Save
                    </Button>
                    <Button type="button" size="xs" variant="ghost" onClick={() => setEditingMs(null)} aria-label="Cancel editing">
                      <X size={12} />
                    </Button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate text-[0.8125rem]', m.done ? 'text-muted line-through' : 'text-ink')}>{m.title}</p>
                      {m.deadline && <p className={cn('text-[0.625rem]', !m.done && m.deadline < today ? 'text-danger' : 'text-faint')}>{dueLabel(m.deadline, today)}</p>}
                    </div>
                    <div className="flex shrink-0 items-center">
                      <IconButton label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                        <ArrowUp size={12} />
                      </IconButton>
                      <IconButton label="Move down" onClick={() => move(i, 1)} disabled={i === ms.length - 1}>
                        <ArrowDown size={12} />
                      </IconButton>
                      <IconButton label={`Edit ${m.title}`} onClick={() => setEditingMs({ id: m.id, title: m.title, deadline: m.deadline })}>
                        <Pencil size={12} />
                      </IconButton>
                      <IconButton label={`Delete ${m.title}`} danger onClick={() => setConfirm({ milestone: m })}>
                        <Trash2 size={12} />
                      </IconButton>
                    </div>
                  </>
                )}
              </div>
            ))}
            {goal.status !== 'archived' && (
              <form onSubmit={addMs} className="flex flex-wrap items-center gap-1.5 pt-1">
                <Input aria-label="New milestone" placeholder="Add a milestone…" maxLength={300} value={newMilestone} onChange={(e) => setNewMilestone(e.target.value)} className="h-8 min-w-[10rem] flex-1 text-2xs" />
                <Input type="date" aria-label="New milestone deadline" value={newMilestoneDate} onChange={(e) => setNewMilestoneDate(e.target.value)} className="h-8 w-auto text-2xs" />
                <Button type="submit" size="sm" variant="secondary" disabled={!newMilestone.trim()}>
                  <Plus size={13} /> Add
                </Button>
              </form>
            )}
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            title="Linked tasks"
            subtitle={linked.length ? `${linked.filter((t) => t.status === 'done').length} of ${linked.length} done` : 'Tasks that move this goal forward'}
            icon={ListChecks}
            action={
              goal.status !== 'archived' && (
                <Button variant="ghost" size="xs" onClick={() => setTaskFormOpen(true)}>
                  <Plus size={13} /> New task
                </Button>
              )
            }
          />
          <div className="px-2 pb-3 pt-1">
            {linked.length === 0 && <p className="px-2 py-3 text-2xs text-faint">No linked tasks yet.</p>}
            {linked.map((t) => (
              <TaskRow key={t.id} task={t} compact onToggle={(task) => run(() => setTaskDone(task.id, !isTaskDone(task)))} onOpen={drawer.open} onDelete={(task) => run(() => updateTask(task.id, { goalId: null }), 'Task unlinked')} />
            ))}
            {goal.status !== 'archived' && linkable.length > 0 && (
              <div className="mt-2 flex items-center gap-1.5 px-2">
                <Select aria-label="Link an existing task" value={linkId} onChange={(e) => setLinkId(e.target.value)} className="h-8 min-w-0 flex-1 text-2xs">
                  <option value="">Link an existing task…</option>
                  {linkable.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                      {t.goalId ? ' (linked to another goal)' : ''}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!linkId}
                  onClick={async () => {
                    await run(() => updateTask(linkId, { goalId: goal.id }), 'Task linked')
                    setLinkId('')
                  }}
                >
                  <Link2 size={13} /> Link
                </Button>
              </div>
            )}
            <p className="mt-2 px-2 text-[0.625rem] text-faint">The trash icon on a linked task only unlinks it — the task itself is kept.</p>
          </div>
        </Panel>
      </div>

      <Panel>
        <PanelHeader title="History" subtitle="Every change to this goal, newest first" icon={History} />
        <ul className="space-y-1 px-4 pb-4 pt-2">
          {history.length === 0 && <li className="text-2xs text-faint">No history yet.</li>}
          {history.slice(0, 50).map((l) => (
            <li key={l.id} className="flex flex-wrap items-baseline gap-x-2 text-2xs">
              <span className="w-32 shrink-0 font-mono text-[0.625rem] tabular-nums text-faint">{new Date(l.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
              <span className="text-muted">{LOG_LABEL[l.kind] || l.kind}</span>
              {l.label && !['status', 'metric', 'progress'].includes(l.kind) && <span className="truncate text-ink">{l.label}</span>}
              {(l.kind === 'status' || l.kind === 'metric' || l.kind === 'progress') && l.from !== undefined && (
                <span className="font-mono text-ink">
                  {String(l.from)} → {String(l.to)}
                </span>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <GoalForm open={editOpen} onClose={() => setEditOpen(false)} goal={goal} categories={categories} onSaved={() => toast.success('Goal updated')} />
      <TaskForm open={taskFormOpen} onClose={() => setTaskFormOpen(false)} task={null} defaults={{ goalId: goal.id, category: goal.category || '' }} categories={[...new Set(tasks.map((t) => t.category).filter(Boolean))]} onSave={() => toast.success('Task created and linked')} />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title="Delete this goal?"
        message={`"${goal.title}", its ${ms.length} milestone${ms.length === 1 ? '' : 's'} and history will be permanently deleted on every device. Linked tasks are kept and simply unlinked.`}
        confirmLabel="Delete goal"
        onConfirm={async () => {
          await deleteGoal(goal.id)
          toast.success('Goal deleted')
          onNavigate('goals')
        }}
      />
      <ConfirmDialog
        open={Boolean(confirm?.milestone)}
        onClose={() => setConfirm(null)}
        title="Delete this milestone?"
        message={`"${confirm?.milestone?.title}" will be removed from the goal.`}
        confirmLabel="Delete"
        onConfirm={() => deleteMilestone(confirm.milestone.id)}
      />
    </div>
  )
}

function IconButton({ label, onClick, disabled, danger, children }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cn('rounded-md p-1.5 text-faint transition-colors disabled:opacity-30', danger ? 'hover:bg-danger/12 hover:text-danger' : 'hover:bg-line/10 hover:text-ink')}>
      {children}
    </button>
  )
}
