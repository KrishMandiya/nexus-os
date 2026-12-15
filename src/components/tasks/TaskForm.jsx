import { useLiveQuery } from 'dexie-react-hooks'
import { Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { PRIORITIES, addTask, db, deleteTask, updateTask } from '../../lib/db.js'
import { uid } from '../../lib/utils.js'
import { Button } from '../ui/Button.jsx'
import { Field, Input, Select, Textarea } from '../ui/Field.jsx'
import { ConfirmDialog, Modal } from '../ui/Modal.jsx'

const EMPTY = {
  title: '',
  notes: '',
  priority: 'medium',
  category: '',
  due: '',
  dueTime: '',
  estimateMinutes: '',
  recurrence: '',
  goalId: '',
}

const RECURRENCES = [
  { value: '', label: 'Does not repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays (Mon–Fri)' },
  { value: 'weekly', label: 'Every week' },
]

function toForm(task) {
  return {
    title: task.title || '',
    notes: task.notes || '',
    priority: task.priority || 'medium',
    category: task.category || '',
    due: task.due || '',
    dueTime: task.dueTime || '',
    estimateMinutes: task.estimateMinutes ? String(task.estimateMinutes) : '',
    recurrence: task.recurrence?.freq || '',
    goalId: task.goalId || '',
  }
}

/**
 * Create / edit a task. `task` is a stored task (edit) or null (create);
 * `defaults` pre-fills a new task (e.g. { goalId } from a goal page).
 */
export default function TaskForm({ open, onClose, task, defaults, categories = [], onSave }) {
  const [form, setForm] = useState(EMPTY)
  const [subtasks, setSubtasks] = useState([])
  const [originalSubIds, setOriginalSubIds] = useState([])
  const [newSub, setNewSub] = useState('')
  const [tagText, setTagText] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const initialRef = useRef('')

  const goals = useLiveQuery(() => (open ? db.goals.where('status').anyOf('active', 'paused').toArray() : []), [open])

  useEffect(() => {
    if (!open) return
    let alive = true
    setErrors({})
    setNewSub('')
    const start = task ? toForm(task) : { ...EMPTY, ...defaults }
    const tags = task ? (task.tags || []).join(', ') : ''
    setForm(start)
    setTagText(tags)
    setSubtasks([])
    setOriginalSubIds([])
    initialRef.current = JSON.stringify({ start, tags, subs: [] })
    if (task?.id) {
      db.tasks
        .where('parentId')
        .equals(task.id)
        .toArray()
        .then((rows) => {
          if (!alive) return
          const ordered = (task.subtaskIds || []).map((id) => rows.find((r) => r.id === id)).filter(Boolean)
          const rest = rows.filter((r) => !(task.subtaskIds || []).includes(r.id))
          const subs = [...ordered, ...rest].filter((r) => r.status !== 'archived').map((r) => ({ id: r.id, title: r.title, status: r.status }))
          setSubtasks(subs)
          setOriginalSubIds(subs.map((s) => s.id))
          initialRef.current = JSON.stringify({ start, tags, subs })
        })
    }
    return () => {
      alive = false
    }
    // Only re-initialise when the dialog opens or a different task is edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id])

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }))
  const dirty = () => JSON.stringify({ start: form, tags: tagText, subs: subtasks }) !== initialRef.current || newSub.trim() !== ''

  const requestClose = () => {
    if (dirty()) setConfirmDiscard(true)
    else onClose?.()
  }

  if (!open) return null

  const addSub = () => {
    const title = newSub.trim()
    if (!title) return
    setSubtasks((prev) => [...prev, { id: uid(), title, status: 'active', isNew: true }])
    setNewSub('')
  }

  const validate = () => {
    const next = {}
    if (!form.title.trim()) next.title = 'A task needs a title.'
    const tags = [...new Set(tagText.split(',').map((t) => t.trim()).filter(Boolean))]
    if (tags.some((t) => t.length > 24)) next.tags = 'Each tag must be 24 characters or fewer.'
    else if (tags.length > 8) next.tags = 'Keep it to 8 tags or fewer.'
    if (form.estimateMinutes !== '') {
      const est = Number(form.estimateMinutes)
      if (!Number.isFinite(est) || est < 1 || est > 1440) next.estimateMinutes = 'Between 1 and 1440 minutes.'
    }
    if (form.recurrence && !form.due) next.due = 'Repeating tasks need a first due date.'
    if (subtasks.some((s) => !s.title.trim())) next.subtasks = 'Subtasks need a title (remove empty ones).'
    setErrors(next)
    return { ok: Object.keys(next).length === 0, tags }
  }

  const submit = async (e) => {
    e?.preventDefault()
    if (saving) return
    const { ok, tags } = validate()
    if (!ok) return
    const payload = {
      title: form.title.trim(),
      notes: form.notes,
      priority: form.priority,
      category: form.category.trim(),
      tags,
      due: form.due || null,
      dueTime: form.due ? form.dueTime || null : null,
      estimateMinutes: form.estimateMinutes === '' ? null : Math.round(Number(form.estimateMinutes)),
      recurrence: form.recurrence ? { freq: form.recurrence, interval: 1 } : null,
      goalId: form.goalId || null,
    }
    setSaving(true)
    try {
      if (task?.id) {
        await updateTask(task.id, payload)
        const keptIds = []
        for (const s of subtasks) {
          if (s.isNew) {
            keptIds.push(
              await addTask({ title: s.title, parentId: task.id, priority: payload.priority, category: payload.category, due: payload.due, goalId: payload.goalId }),
            )
          } else {
            await updateTask(s.id, { title: s.title })
            keptIds.push(s.id)
          }
        }
        for (const removed of originalSubIds.filter((id) => !keptIds.includes(id))) await deleteTask(removed)
        await updateTask(task.id, { subtaskIds: keptIds })
      } else {
        const id = await addTask(payload)
        for (const s of subtasks) {
          await addTask({ title: s.title, parentId: id, priority: payload.priority, category: payload.category, due: payload.due, goalId: payload.goalId })
        }
      }
      onSave?.()
      onClose?.()
    } catch (err) {
      setErrors({ form: err.message || 'Could not save this task.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={requestClose}
        size="lg"
        title={task?.id ? 'Edit task' : 'New task'}
        subtitle="Fields marked * are required."
        footer={
          <>
            <Button variant="ghost" onClick={requestClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submit} disabled={saving}>
              {saving ? 'Saving…' : task?.id ? 'Save changes' : 'Create task'}
            </Button>
          </>
        }
      >
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Title *" htmlFor="task-title" error={errors.title}>
            <Input
              id="task-title"
              data-autofocus
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder="What needs to happen?"
              invalid={Boolean(errors.title)}
              aria-invalid={Boolean(errors.title)}
              aria-required="true"
              maxLength={300}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Priority" htmlFor="task-priority">
              <Select id="task-priority" value={form.priority} onChange={(e) => set({ priority: e.target.value })}>
                {PRIORITIES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Category" htmlFor="task-category" hint="Free text; suggestions come from your existing tasks.">
              <Input
                id="task-category"
                list="nexus-categories"
                value={form.category}
                onChange={(e) => set({ category: e.target.value })}
                placeholder="Work, Health, Home…"
                maxLength={32}
              />
              <datalist id="nexus-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>

            <Field label="Due date" htmlFor="task-due" error={errors.due}>
              <Input id="task-due" type="date" value={form.due} invalid={Boolean(errors.due)} onChange={(e) => set({ due: e.target.value })} />
            </Field>

            <Field label="Due time" htmlFor="task-time" hint={!form.due ? 'Set a date first.' : undefined}>
              <Input id="task-time" type="time" disabled={!form.due} value={form.dueTime} onChange={(e) => set({ dueTime: e.target.value })} />
            </Field>

            <Field label="Estimate (minutes)" htmlFor="task-estimate" error={errors.estimateMinutes} hint="Used by the planner to build realistic time blocks.">
              <Input
                id="task-estimate"
                type="number"
                inputMode="numeric"
                min="1"
                max="1440"
                step="5"
                value={form.estimateMinutes}
                invalid={Boolean(errors.estimateMinutes)}
                onChange={(e) => set({ estimateMinutes: e.target.value })}
                placeholder="45"
              />
            </Field>

            <Field label="Repeat" htmlFor="task-repeat">
              <Select id="task-repeat" value={form.recurrence} onChange={(e) => set({ recurrence: e.target.value })}>
                {RECURRENCES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Tags" htmlFor="task-tags" error={errors.tags} hint="Comma separated. Duplicates are merged automatically.">
              <Input id="task-tags" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="deep-work, errands" />
            </Field>

            <Field label="Goal" htmlFor="task-goal" hint="Completing linked tasks moves the goal forward.">
              <Select id="task-goal" value={form.goalId} onChange={(e) => set({ goalId: e.target.value })}>
                <option value="">Not linked to a goal</option>
                {(goals || []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
                {form.goalId && goals && !goals.some((g) => g.id === form.goalId) && <option value={form.goalId}>(completed or archived goal)</option>}
              </Select>
            </Field>
          </div>

          <Field label="Notes" htmlFor="task-notes" hint="Web addresses here open as links in the task details.">
            <Textarea
              id="task-notes"
              rows={3}
              maxLength={20000}
              value={form.notes}
              onChange={(e) => set({ notes: e.target.value })}
              placeholder="Context, links, next actions…"
            />
          </Field>

          <Field label="Subtasks" error={errors.subtasks} hint="Large tasks are easier when they are broken down.">
            <div className="space-y-1.5 rounded-xl border hairline bg-sunken/40 p-2">
              {subtasks.map((s, i) => (
                <div key={s.id} className="flex items-center gap-2">
                  <span className={s.status === 'done' ? 'h-1 w-1 shrink-0 rounded-full bg-ok' : 'h-1 w-1 shrink-0 rounded-full bg-faint'} />
                  <input
                    value={s.title}
                    aria-label={`Subtask ${i + 1}`}
                    onChange={(e) => setSubtasks((prev) => prev.map((p, idx) => (idx === i ? { ...p, title: e.target.value } : p)))}
                    className="h-8 flex-1 rounded-md bg-transparent px-1 text-[0.8125rem] text-ink focus:bg-surface focus:outline-none"
                    placeholder="Subtask"
                    maxLength={300}
                  />
                  <button
                    type="button"
                    aria-label={`Remove subtask ${s.title || i + 1}`}
                    onClick={() => setSubtasks((prev) => prev.filter((_, idx) => idx !== i))}
                    className="rounded-md p-1.5 text-faint transition-colors hover:bg-danger/12 hover:text-danger"
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
              <div className="flex items-center gap-2">
                <Plus size={13} className="ml-1 shrink-0 text-faint" />
                <input
                  value={newSub}
                  aria-label="New subtask"
                  onChange={(e) => setNewSub(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addSub()
                    }
                  }}
                  className="h-8 flex-1 rounded-md bg-transparent px-1 text-[0.8125rem] text-ink placeholder:text-faint focus:bg-surface focus:outline-none"
                  placeholder="Add a subtask and press Enter"
                  maxLength={300}
                />
                {newSub.trim() && (
                  <Button type="button" variant="ghost" size="xs" onClick={addSub}>
                    Add
                  </Button>
                )}
              </div>
            </div>
          </Field>

          {originalSubIds.some((id) => !subtasks.some((s) => s.id === id)) && (
            <p className="flex items-center gap-1.5 text-2xs text-warn">
              <Trash2 size={11} /> Removed subtasks will be deleted when you save.
            </p>
          )}
          {errors.form && (
            <p role="alert" className="text-2xs font-medium text-danger">
              {errors.form}
            </p>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={() => onClose?.()}
        title="Discard your changes?"
        message="The changes you made to this task have not been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
      />
    </>
  )
}
