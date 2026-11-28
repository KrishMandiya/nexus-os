import { Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { addTask, PRIORITIES, updateTask } from '../../lib/db.js'
import { uid } from '../../lib/utils.js'
import { Button } from '../ui/Button.jsx'
import { Field, Input, Select, Textarea } from '../ui/Field.jsx'
import { Modal } from '../ui/Modal.jsx'

const EMPTY = {
  title: '',
  notes: '',
  priority: 'medium',
  category: '',
  tags: [],
  due: null,
  dueTime: null,
  estimateMinutes: null,
  recurrence: null,
  parentId: null,
}

export default function TaskForm({ open, onClose, task, categories = [], onSave }) {
  const [form, setForm] = useState(EMPTY)
  const [subtasks, setSubtasks] = useState([])
  const [newSub, setNewSub] = useState('')
  const [tagText, setTagText] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    if (task) {
      setForm({ ...EMPTY, ...task, tags: task.tags || [] })
      setSubtasks(task.subtaskRows || [])
      setTagText((task.tags || []).join(', '))
    } else {
      setForm({ ...EMPTY, parentId: null })
      setSubtasks([])
      setTagText('')
    }
    setNewSub('')
  }, [open, task])

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }))

  if (!open) return null

  const addSub = () => {
    const title = newSub.trim()
    if (!title) return
    setSubtasks((prev) => [...prev, { id: uid(), title, status: 'active', isNew: true }])
    setNewSub('')
  }

  const submit = async (e) => {
    e?.preventDefault()
    if (!form.title.trim()) {
      setError('A task needs a title.')
      return
    }
    const tags = [...new Set(tagText.split(',').map((t) => t.trim()).filter(Boolean))]
    const tooLong = tags.find((t) => t.length > 24)
    if (tooLong) {
      setError(`Tag "${tooLong}" is longer than 24 characters.`)
      return
    }
    if (tags.length > 8) {
      setError('Keep it to 8 tags or fewer.')
      return
    }
    const payload = {
      ...form,
      title: form.title.trim(),
      notes: form.notes || '',
      tags,
      estimateMinutes: form.estimateMinutes ? Number(form.estimateMinutes) : null,
      due: form.due || null,
      dueTime: form.due ? form.dueTime || null : null,
      category: (form.category || '').trim(),
    }
    try {
      if (task?.id) {
        await updateTask(task.id, payload)
        const removed = (task.subtaskRows || [])
          .filter((old) => !subtasks.some((s) => s.id === old.id))
          .map((old) => old.id)
        for (const s of subtasks) {
          if (s.isNew) {
            const id = await addTask({ ...payload, title: s.title, parentId: task.id, priority: payload.priority, category: payload.category, due: payload.due, notes: '', tags: [], estimateMinutes: null })
            s.id = id
            delete s.isNew
          } else {
            await updateTask(s.id, { title: s.title, status: s.status })
          }
        }
        await updateTask(task.id, { subtaskIds: subtasks.map((s) => s.id) })
        if (removed.length) await Promise.all(removed.map((id) => updateTask(id, { status: 'archived' })))
      } else {
        const id = await addTask(payload)
        const createdIds = []
        for (const s of subtasks) {
          createdIds.push(
            await addTask({ title: s.title, parentId: id, priority: payload.priority, category: payload.category, due: payload.due }),
          )
        }
        if (createdIds.length) await updateTask(id, { subtaskIds: createdIds })
      }
      onSave?.()
      onClose?.()
    } catch (err) {
      setError(err.message || 'Could not save this task.')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={task?.id ? 'Edit task' : 'New task'}
      subtitle={task?.id ? 'Changes are saved to your local database immediately.' : 'Stored locally in IndexedDB.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit}>
            {task?.id ? 'Save changes' : 'Create task'}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Title" htmlFor="task-title" error={error}>
          <Input
            id="task-title"
            data-autofocus
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder="What needs to happen?"
            invalid={Boolean(error)}
            maxLength={180}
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

          <Field label="Due date" htmlFor="task-due">
            <Input id="task-due" type="date" value={form.due || ''} onChange={(e) => set({ due: e.target.value || null })} />
          </Field>

          <Field label="Due time" htmlFor="task-time" hint={!form.due ? 'Set a date first.' : undefined}>
            <Input
              id="task-time"
              type="time"
              disabled={!form.due}
              value={form.dueTime || ''}
              onChange={(e) => set({ dueTime: e.target.value || null })}
            />
          </Field>

          <Field label="Estimate (minutes)" htmlFor="task-estimate" hint="Used by the planner to build realistic time blocks.">
            <Input
              id="task-estimate"
              type="number"
              min="1"
              max="1440"
              step="5"
              value={form.estimateMinutes ?? ''}
              onChange={(e) => set({ estimateMinutes: e.target.value === '' ? null : e.target.value })}
              placeholder="45"
            />
          </Field>

          <Field label="Tags" htmlFor="task-tags" hint="Comma separated. Duplicates are merged automatically.">
            <Input id="task-tags" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="deep-work, errands" />
          </Field>
        </div>

        <Field label="Notes" htmlFor="task-notes">
          <Textarea
            id="task-notes"
            rows={3}
            value={form.notes}
            onChange={(e) => set({ notes: e.target.value })}
            placeholder="Context, links, next actions…"
          />
        </Field>

        <Field label="Subtasks" hint="Large tasks are easier when they are broken down.">
          <div className="space-y-1.5 rounded-xl border hairline bg-sunken/40 p-2">
            {subtasks.map((s, i) => (
              <div key={s.id || i} className="flex items-center gap-2">
                <span className="h-1 w-1 shrink-0 rounded-full bg-faint" />
                <input
                  value={s.title}
                  onChange={(e) =>
                    setSubtasks((prev) => prev.map((p, idx) => (idx === i ? { ...p, title: e.target.value } : p)))
                  }
                  className="h-7 flex-1 rounded-md bg-transparent px-1 text-[0.8125rem] text-ink focus:bg-surface focus:outline-none"
                  placeholder="Subtask"
                />
                <button
                  type="button"
                  aria-label="Remove subtask"
                  onClick={() => setSubtasks((prev) => prev.filter((_, idx) => idx !== i))}
                  className="rounded-md p-1 text-faint transition-colors hover:bg-danger/12 hover:text-danger"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <Plus size={13} className="ml-1 shrink-0 text-faint" />
              <input
                value={newSub}
                onChange={(e) => setNewSub(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addSub()
                  }
                }}
                className="h-7 flex-1 rounded-md bg-transparent px-1 text-[0.8125rem] text-ink placeholder:text-faint focus:bg-surface focus:outline-none"
                placeholder="Add a subtask and press Enter"
              />
              {newSub.trim() && (
                <Button type="button" variant="ghost" size="xs" onClick={addSub}>
                  Add
                </Button>
              )}
            </div>
          </div>
        </Field>

        {task?.id && (
          <p className="flex items-center gap-1.5 text-2xs text-faint">
            <Trash2 size={11} />
            Deleting happens from the task list, with a confirmation step.
          </p>
        )}
      </form>
    </Modal>
  )
}
