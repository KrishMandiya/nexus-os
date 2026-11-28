import { useLiveQuery } from 'dexie-react-hooks'
import { AnimatePresence } from 'framer-motion'
import { CheckSquare, Filter, ListTree, Plus, Search, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { db, deleteTask, setTaskDone, updateTask } from '../lib/db.js'
import { addDaysKey, dueLabel, todayKey } from '../lib/date.js'
import { PRIORITY_META, isTaskDone, sortByPriority } from '../lib/tasks.js'
import { taskOccursOn } from '../lib/planner.js'

// "Due": open one-off tasks due today or earlier, and repeating tasks that occur today and are not done yet.
const isDueNow = (t, today) =>
  t.status === 'active' && (t.recurrence?.freq ? taskOccursOn(t, today) && !(t.doneDates || []).includes(today) : Boolean(t.due) && t.due <= today)
import { cn } from '../lib/utils.js'
import { useToast } from '../store/ToastContext.jsx'
import { EmptyState } from '../components/ui/Display.jsx'
import { Panel } from '../components/ui/Panel.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Input, SegmentedControl, Select } from '../components/ui/Field.jsx'
import { ConfirmDialog } from '../components/ui/Modal.jsx'
import TaskRow from '../components/tasks/TaskRow.jsx'
import TaskForm from '../components/tasks/TaskForm.jsx'
import { useTaskDrawer } from '../components/tasks/TaskDrawer.jsx'

const SORTS = [
  { value: 'priority', label: 'Priority' },
  { value: 'due', label: 'Due date' },
  { value: 'created', label: 'Newest' },
  { value: 'alpha', label: 'A–Z' },
]

export default function Tasks({ onQuickAdd }) {
  const toast = useToast()
  const [filter, setFilter] = useState('all')
  const [priority, setPriority] = useState('all')
  const [category, setCategory] = useState('all')
  const [sort, setSort] = useState('priority')
  const [query, setQuery] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [expanded, setExpanded] = useState({})
  const drawer = useTaskDrawer()

  const data = useLiveQuery(() => db.tasks.toArray(), [])
  const today = todayKey()

  const categories = useMemo(
    () => [...new Set((data || []).map((t) => t.category).filter(Boolean))].sort(),
    [data],
  )

  const counts = useMemo(() => {
    const parents = (data || []).filter((t) => !t.parentId)
    return {
      all: parents.filter((t) => t.status !== 'archived').length,
      active: parents.filter((t) => t.status === 'active').length,
      today: parents.filter((t) => isDueNow(t, today)).length,
      done: parents.filter((t) => t.status === 'done').length,
    }
  }, [data, today])

  const visible = useMemo(() => {
    if (!data) return null
    const q = query.trim().toLowerCase()
    let list = data.filter((t) => !t.parentId && t.status !== 'archived')

    if (filter === 'active') list = list.filter((t) => t.status === 'active')
    if (filter === 'done') list = list.filter((t) => t.status === 'done')
    if (filter === 'today') list = list.filter((t) => isDueNow(t, today))
    if (priority !== 'all') list = list.filter((t) => t.priority === priority)
    if (category !== 'all') list = list.filter((t) => t.category === category)
    if (q) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.notes || '').toLowerCase().includes(q) ||
          (t.tags || []).some((tag) => tag.toLowerCase().includes(q)),
      )
    }

    const sorted = [...list]
    if (sort === 'priority') return sortByPriority(sorted)
    if (sort === 'due')
      return sorted.sort((a, b) => {
        if (!a.due && !b.due) return 0
        if (!a.due) return 1
        if (!b.due) return -1
        return a.due.localeCompare(b.due)
      })
    if (sort === 'alpha') return sorted.sort((a, b) => a.title.localeCompare(b.title))
    return sorted.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  }, [data, filter, priority, category, sort, query, today])

  if (!data || !visible) {
    return (
      <div className="mx-auto max-w-5xl space-y-3 p-5">
        <div className="skeleton h-10 w-full rounded-xl" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton h-12 w-full rounded-xl" />
        ))}
      </div>
    )
  }

  const toggle = async (task) => {
    const done = !isTaskDone(task)
    await setTaskDone(task.id, done)
    if (done) toast.success('Task completed', { description: task.title })
  }

  const postpone = async (task) => {
    const next = addDaysKey(task.due || today, 1)
    await updateTask(task.id, { due: next, postponedFrom: task.due || null, postponeCount: (task.postponeCount || 0) + 1 })
    toast.info('Postponed one day', { description: `${task.title} → ${dueLabel(next)}` })
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return
    const n = await deleteTask(pendingDelete.id)
    toast.success(n > 1 ? `Deleted task and ${n - 1} subtask${n - 1 === 1 ? '' : 's'}` : 'Task deleted', {
      description: pendingDelete.title,
    })
    setPendingDelete(null)
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'active', label: 'Active', count: counts.active },
            { value: 'today', label: 'Due', count: counts.today },
            { value: 'done', label: 'Done', count: counts.done },
          ]}
        />
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onQuickAdd}>
            <Plus size={14} /> Quick add
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setFormOpen(true)
            }}
          >
            <Plus size={14} strokeWidth={2.4} /> New task
          </Button>
        </div>
      </div>

      <Panel className="flex flex-wrap items-center gap-2 p-2.5">
        <div className="relative min-w-[12rem] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, notes and tags…"
            aria-label="Search tasks"
            className="h-8 pl-8 text-2xs"
          />
        </div>
        <Select aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="h-8 w-auto text-2xs">
          <option value="all">All priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </Select>
        <Select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 w-auto text-2xs">
          <option value="all">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <Select aria-label="Sort tasks" value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 w-auto text-2xs">
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              Sort: {s.label}
            </option>
          ))}
        </Select>
        <span className="ml-auto flex items-center gap-1.5 pr-1 text-2xs text-faint">
          <Filter size={11} />
          {visible.length} shown
        </span>
      </Panel>

      <Panel className="overflow-hidden">
        {visible.length === 0 ? (
          <EmptyState
            icon={CheckSquare}
            title={query || filter !== 'all' ? 'No tasks match these filters' : 'No tasks yet'}
            description={
              query || filter !== 'all'
                ? 'Try clearing the search or switching back to All.'
                : 'Create your first task with the button above, or press Ctrl+Shift+A anywhere in the app.'
            }
            action={
              <Button
                variant="subtleAccent"
                size="sm"
                onClick={() => {
                  if (query || filter !== 'all') {
                    setQuery('')
                    setFilter('all')
                    setPriority('all')
                    setCategory('all')
                  } else {
                    setFormOpen(true)
                  }
                }}
              >
                {query || filter !== 'all' ? <SlidersHorizontal size={13} /> : <Plus size={13} />}
                {query || filter !== 'all' ? 'Clear filters' : 'New task'}
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-line/8">
            <AnimatePresence initial={false}>
              {visible.map((task) => {
                const subs = data.filter((t) => (task.subtaskIds || []).includes(t.id) && t.status !== 'archived')
                const isOpen = expanded[task.id]
                return (
                  <div key={task.id} className="px-1.5 py-0.5">
                    <div className="flex items-start gap-1">
                      <div className="min-w-0 flex-1">
                        <TaskRow
                          task={task}
                          subtasks={subs}
                          onToggle={toggle}
                          onOpen={drawer.open}
                          onDelete={setPendingDelete}
                          onPostpone={postpone}
                        />
                      </div>
                      {subs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpanded((p) => ({ ...p, [task.id]: !p[task.id] }))}
                          aria-expanded={Boolean(isOpen)}
                          aria-label={isOpen ? 'Hide subtasks' : 'Show subtasks'}
                          className="mt-1.5 rounded-md p-1.5 text-faint transition-colors hover:bg-line/10 hover:text-ink"
                        >
                          <ListTree size={13} className={cn('transition-transform', isOpen && 'rotate-180')} />
                        </button>
                      )}
                    </div>
                    {isOpen && subs.length > 0 && (
                      <div className="ml-7 space-y-0.5 border-l hairline pl-3">
                        {subs.map((sub) => (
                          <TaskRow key={sub.id} task={sub} compact onToggle={toggle} onOpen={drawer.open} onDelete={setPendingDelete} />
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </AnimatePresence>
          </div>
        )}
      </Panel>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-2xs text-faint">
        <div className="flex items-center gap-2">
          {Object.entries(PRIORITY_META).map(([key, meta]) => (
            <span key={key} className="inline-flex items-center gap-1">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  key === 'urgent' && 'bg-danger',
                  key === 'high' && 'bg-warn',
                  key === 'medium' && 'bg-info',
                  key === 'low' && 'bg-line/40',
                )}
              />
              {meta.label}
            </span>
          ))}
        </div>
        <span>{counts.active} active · {counts.done} completed</span>
      </div>

      <TaskForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        task={null}
        categories={categories}
        onSave={() => toast.success('Task created')}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        title="Delete this task?"
        message={
          pendingDelete?.subtaskIds?.length
            ? `"${pendingDelete.title}" and its ${pendingDelete.subtaskIds.length} subtask(s) will be permanently deleted on every device, along with their planner blocks. This cannot be undone.`
            : `"${pendingDelete?.title}" will be permanently deleted on every device, along with its planner blocks. This cannot be undone.`
        }
        confirmLabel={
          <span className="inline-flex items-center gap-1.5">
            <Trash2 size={13} /> Delete
          </span>
        }
      />
    </div>
  )
}
