import { AnimatePresence, motion } from 'framer-motion'
import {
  CalendarClock, CalendarPlus, Check, Copy, MoreHorizontal, Pencil, Target, Trash2, Undo2, X,
} from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { addTask, db, deleteTask, setTaskDone, updateTask } from '../../lib/db.js'
import { addDaysKey, dueLabel, formatLongDate, todayKey } from '../../lib/date.js'
import { Linkify } from '../../lib/markdown.jsx'
import { formatMin } from '../../lib/planner.js'
import { PRIORITY_META, isTaskDone } from '../../lib/tasks.js'
import { cn, formatMinutes } from '../../lib/utils.js'
import { useToast } from '../../store/ToastContext.jsx'
import { Badge } from '../ui/Display.jsx'
import { Button } from '../ui/Button.jsx'
import { ConfirmDialog } from '../ui/Modal.jsx'
import TaskForm from './TaskForm.jsx'

const TaskDrawerContext = createContext(null)

export function useTaskDrawer() {
  const ctx = useContext(TaskDrawerContext)
  if (!ctx) throw new Error('useTaskDrawer must be used inside TaskDrawerProvider')
  return ctx
}

/**
 * Single source of truth for task inspection. Any section can call
 * open(task) and get the same right-side drawer, so behaviour never drifts.
 */
export function TaskDrawerProvider({ children, navigate }) {
  const [taskId, setTaskId] = useState(null)
  const [editOpen, setEditOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const toast = useToast()
  const menuRef = useRef(null)

  const task = useLiveQuery(() => (taskId ? db.tasks.get(taskId) : Promise.resolve(null)), [taskId])
  const blocks = useLiveQuery(() => (taskId ? db.timeBlocks.where('taskId').equals(taskId).toArray() : []), [taskId])
  const subtasks = useLiveQuery(() => (taskId ? db.tasks.where('parentId').equals(taskId).toArray() : []), [taskId])
  const goal = useLiveQuery(() => (task?.goalId ? db.goals.get(task.goalId) : null), [task?.goalId])
  const categories = useLiveQuery(() => db.tasks.toArray().then((all) => [...new Set(all.map((t) => t.category).filter(Boolean))].sort()), [])

  const close = useCallback(() => {
    setTaskId(null)
    setMenuOpen(false)
  }, [])
  const open = useCallback((t) => {
    const id = typeof t === 'object' ? t.id : t
    if (id) {
      setTaskId(id)
      setMenuOpen(false)
    }
  }, [])

  useEffect(() => {
    if (!taskId) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && !editOpen && !confirmOpen) close()
    }
    const onDown = (e) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [taskId, editOpen, confirmOpen, menuOpen, close])

  const value = useMemo(() => ({ open, close, openEdit: () => setEditOpen(true) }), [open, close])

  const done = task ? isTaskDone(task) : false
  const meta = PRIORITY_META[task?.priority] || PRIORITY_META.medium
  const today = todayKey()
  const orderedSubtasks = useMemo(() => {
    const list = (subtasks || []).filter((s) => s.status !== 'archived')
    const order = task?.subtaskIds || []
    return list.sort((a, b) => (order.indexOf(a.id) + 1 || 999) - (order.indexOf(b.id) + 1 || 999))
  }, [subtasks, task?.subtaskIds])
  const scheduled = useMemo(
    () => [...(blocks || [])].sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.startMin - b.startMin),
    [blocks],
  )

  const toggleDone = async () => {
    if (!task) return
    await setTaskDone(task.id, !done)
    toast.success(done ? 'Task reopened' : 'Task completed', { description: task.title })
  }

  const postpone = async () => {
    if (!task) return
    const next = addDaysKey(task.due || today, 1)
    await updateTask(task.id, { due: next, postponedFrom: task.due || null, postponeCount: (task.postponeCount || 0) + 1 })
    toast.info('Postponed one day', { description: `${task.title} → ${dueLabel(next)}` })
    setMenuOpen(false)
  }

  const duplicate = async () => {
    if (!task) return
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = task
    const id = await addTask({ ...rest, title: `${task.title} (copy)`, status: 'active', completedAt: null, doneDates: [], subtaskIds: [], postponeCount: 0, postponedFrom: null })
    toast.success('Task duplicated', { description: `"${task.title} (copy)" was created.` })
    setMenuOpen(false)
    open(id)
  }

  const schedule = () => {
    if (!task) return
    setMenuOpen(false)
    close()
    navigate?.('planner', `schedule:${task.id}`)
  }

  const remove = async () => {
    if (!task) return
    const n = await deleteTask(task.id)
    toast.success(n > 1 ? `Deleted task and ${n - 1} subtask${n - 1 === 1 ? '' : 's'}` : 'Task deleted', { description: task.title })
    setConfirmOpen(false)
    close()
  }

  return (
    <TaskDrawerContext.Provider value={value}>
      {children}

      <AnimatePresence>
        {taskId && task && (
          <>
            <motion.div
              key="drawer-backdrop"
              className="fixed inset-0 z-[84] bg-sunken/45 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={close}
              aria-hidden="true"
            />
            <motion.aside
              key="drawer-panel"
              role="dialog"
              aria-modal="false"
              aria-label={`Task details: ${task.title}`}
              className="fixed inset-y-0 right-0 z-[85] flex w-full flex-col border-l hairline bg-surface shadow-pop sm:w-[25rem]"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            >
              <header className="flex items-start gap-3 border-b hairline px-5 py-4">
                <span
                  className={cn(
                    'mt-1 h-2 w-2 shrink-0 rounded-full',
                    done ? 'bg-ok' : task.priority === 'urgent' ? 'bg-danger' : task.priority === 'high' ? 'bg-warn' : task.priority === 'low' ? 'bg-line/40' : 'bg-info',
                  )}
                />
                <div className="min-w-0 flex-1">
                  <h2 className={cn('text-sm font-semibold leading-snug tracking-tight text-ink', done && 'line-through decoration-line/40')}>
                    {task.title}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone={done ? 'ok' : meta.tone}>{done ? 'Done' : meta.label}</Badge>
                    {task.category && <Badge tone="neutral">#{task.category}</Badge>}
                    {task.recurrence?.freq && <Badge tone="accent">{task.recurrence.freq}</Badge>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close task details"
                  className="-mr-1 rounded-lg p-1.5 text-faint transition-colors hover:bg-line/10 hover:text-ink"
                >
                  <X size={16} />
                </button>
              </header>

              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
                {task.notes ? (
                  <section>
                    <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Description</p>
                    <p className="mt-1.5 whitespace-pre-wrap text-[0.8125rem] leading-relaxed text-muted">
                      <Linkify text={task.notes} />
                    </p>
                  </section>
                ) : null}

                <section className="grid grid-cols-2 gap-2">
                  {task.recurrence?.freq ? (
                    <Meta label="Repeats" value={`${task.recurrence.freq === 'weekdays' ? 'Weekdays' : task.recurrence.freq === 'daily' ? 'Every day' : 'Every week'}${task.due ? ` · since ${task.due}` : ''}`} />
                  ) : (
                    <Meta label="Deadline" value={task.due ? `${dueLabel(task.due, today)}${task.dueTime ? ` · ${task.dueTime}` : ''}` : 'No deadline'} tone={task.due && task.due < today && !done ? 'danger' : undefined} />
                  )}
                  <Meta label="Estimate" value={task.estimateMinutes ? formatMinutes(task.estimateMinutes) : 'Not set'} />
                  <Meta label="Status" value={done ? 'Completed' : task.status === 'archived' ? 'Archived' : 'Active'} />
                  <Meta label="Created" value={formatLongDate(new Date(task.createdAt || Date.now()))} />
                </section>

                {goal && (
                  <button
                    type="button"
                    onClick={() => {
                      close()
                      navigate?.('goals', goal.id)
                    }}
                    className="flex w-full items-center gap-2 rounded-xl border hairline bg-sunken/50 px-3 py-2 text-left transition-colors hover:border-accent/35"
                  >
                    <Target size={13} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[0.5625rem] font-semibold uppercase tracking-[0.1em] text-faint">Goal</span>
                      <span className="block truncate text-2xs font-medium text-ink">{goal.title}</span>
                    </span>
                  </button>
                )}

                {orderedSubtasks.length > 0 && (
                  <section>
                    <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">
                      Subtasks · {orderedSubtasks.filter((s) => s.status === 'done').length}/{orderedSubtasks.length}
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {orderedSubtasks.map((s) => (
                        <li key={s.id}>
                          <label className="flex cursor-pointer items-center gap-2 rounded-lg border hairline bg-sunken/50 px-2.5 py-1.5 text-2xs text-ink">
                            <input
                              type="checkbox"
                              checked={s.status === 'done'}
                              onChange={(e) => setTaskDone(s.id, e.target.checked)}
                              className="h-3.5 w-3.5 accent-[rgb(var(--c-accent))]"
                            />
                            <span className={cn('min-w-0 flex-1 truncate', s.status === 'done' && 'text-muted line-through')}>{s.title}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section>
                  <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Scheduled time</p>
                  {scheduled.length === 0 ? (
                    <p className="mt-1.5 text-2xs leading-relaxed text-faint">Not on the planner yet. Use Schedule to place it on a day.</p>
                  ) : (
                    <ul className="mt-1.5 space-y-1">
                      {scheduled.slice(0, 6).map((b) => (
                        <li key={b.id} className="flex items-center gap-2 rounded-lg border hairline bg-sunken/50 px-2.5 py-1.5 text-2xs text-muted">
                          <CalendarClock size={12} className="shrink-0 text-faint" />
                          <span className="font-medium text-ink">{dueLabel(b.date, today) === 'Today' ? 'Today' : b.date}</span>
                          <span className="ml-auto font-mono tabular-nums text-faint">
                            {formatMin(b.startMin)}–{formatMin(b.endMin)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {(task.tags || []).length > 0 && (
                  <section>
                    <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Tags</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {task.tags.map((t) => (
                        <Badge key={t} tone="info">{t}</Badge>
                      ))}
                    </div>
                  </section>
                )}

                {task.postponeCount > 0 && (
                  <p className="text-2xs leading-relaxed text-warn">Postponed {task.postponeCount}×{task.postponedFrom ? ` (originally ${task.postponedFrom})` : ''}.</p>
                )}
              </div>

              <footer className="space-y-2 border-t hairline px-4 py-3">
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="primary" size="sm" onClick={() => setEditOpen(true)}>
                    <Pencil size={14} /> Edit
                  </Button>
                  <Button variant="secondary" size="sm" onClick={schedule}>
                    <CalendarPlus size={14} /> Schedule
                  </Button>
                  <Button variant={done ? 'secondary' : 'subtleAccent'} size="sm" onClick={toggleDone}>
                    {done ? <Undo2 size={14} /> : <Check size={14} />} {done ? 'Reopen' : 'Complete'}
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => setConfirmOpen(true)}>
                    <Trash2 size={14} /> Delete
                  </Button>
                </div>
                <div className="relative flex justify-end" ref={menuRef}>
                  <Button variant="ghost" size="xs" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
                    <MoreHorizontal size={13} /> More actions
                  </Button>
                  <AnimatePresence>
                    {menuOpen && (
                      <motion.div
                        role="menu"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.14 }}
                        className="panel absolute bottom-8 right-0 z-10 w-44 overflow-hidden p-1 shadow-pop"
                      >
                        <MenuItem icon={CalendarClock} label="Postpone one day" onClick={postpone} disabled={done} />
                        <MenuItem icon={Copy} label="Duplicate task" onClick={duplicate} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </footer>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <TaskForm
        open={editOpen && Boolean(task)}
        onClose={() => setEditOpen(false)}
        task={task || null}
        categories={categories || []}
        onSave={() => toast.success('Task updated', { description: task?.title })}
      />

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={remove}
        title="Delete this task?"
        message={
          task?.subtaskIds?.length
            ? `"${task.title}" and its ${task.subtaskIds.length} subtask(s) will be permanently deleted, along with any planner blocks for them. This cannot be undone.`
            : `"${task?.title}" will be permanently deleted, along with any planner blocks for it. This cannot be undone.`
        }
        confirmLabel="Delete"
      />
    </TaskDrawerContext.Provider>
  )
}

function Meta({ label, value, tone }) {
  return (
    <div className="rounded-xl border hairline bg-sunken/50 px-3 py-2">
      <p className="text-[0.5625rem] font-semibold uppercase tracking-[0.1em] text-faint">{label}</p>
      <p className={cn('mt-0.5 truncate text-2xs font-medium', tone === 'danger' ? 'text-danger' : 'text-ink')} title={value}>
        {value}
      </p>
    </div>
  )
}

function MenuItem({ icon: Icon, label, onClick, disabled }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-2xs font-medium text-muted transition-colors hover:bg-line/[0.07] hover:text-ink disabled:pointer-events-none disabled:opacity-45"
    >
      <Icon size={13} className="text-faint" />
      {label}
    </button>
  )
}
