import { AlertTriangle, CalendarDays, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { addBlock, updateBlock } from '../../lib/db.js'
import { minutesFromTimeInput } from '../../lib/date.js'
import { conflictsWith, blocksForDate, estimateOf, formatMin, minToTime, remainingMinutes, snap } from '../../lib/planner.js'
import { Button } from '../ui/Button.jsx'
import { Field, Input, SegmentedControl, Select, Textarea } from '../ui/Field.jsx'
import { Modal } from '../ui/Modal.jsx'

const KINDS = [
  { value: 'task', label: 'Task' },
  { value: 'commitment', label: 'Commitment' },
  { value: 'break', label: 'Break' },
]

const REPEATS = [
  { value: '', label: 'Does not repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays (Mon–Fri)' },
  { value: 'weekly', label: 'Weekly on this weekday' },
]

export default function BlockForm({ open, onClose, block, defaults, tasks = [], blocks = [], onDelete }) {
  const [form, setForm] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    if (block) {
      setForm({
        kind: block.kind,
        taskId: block.taskId ?? '',
        title: block.title || '',
        notes: block.notes || '',
        date: block.date,
        startMin: block.startMin,
        endMin: block.endMin,
        repeat: block.repeat || '',
      })
    } else {
      const startMin = snap(defaults?.startMin ?? 9 * 60, 15)
      // A preselected task gets its remaining minutes for that day (estimate, 30m default), within the day.
      const task = defaults?.taskId ? tasks.find((t) => t.id === defaults.taskId) : null
      const wanted = task ? remainingMinutes(task, blocks, defaults.date) || estimateOf(task) : 30
      const duration = Math.max(5, Math.min(Math.round(wanted / 5) * 5, 1440 - startMin))
      setForm({
        kind: defaults?.kind || 'commitment',
        taskId: defaults?.taskId ?? '',
        title: defaults?.title || '',
        notes: '',
        date: defaults?.date,
        startMin,
        endMin: startMin + duration,
        repeat: '',
      })
    }
    // Initialise once per opening; later task/block list updates must not reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, block, defaults])

  const schedulableTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.status === 'active' &&
          !t.parentId &&
          // Keep the task being edited or requested; otherwise only tasks with time still unscheduled that day.
          (t.id === block?.taskId || t.id === defaults?.taskId || (form?.date && remainingMinutes(t, blocks, form.date) > 0)),
      ),
    [tasks, blocks, form?.date, block, defaults?.taskId],
  )

  if (!open || !form) return null

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }))

  const candidate = { id: block?.id, startMin: form.startMin, endMin: form.endMin }
  const clashes = conflictsWith(candidate, blocksForDate(blocks, form.date))
  const duration = form.endMin - form.startMin

  const submit = async (e) => {
    e?.preventDefault()
    if (duration < 5) {
      setError('A block needs at least 5 minutes.')
      return
    }
    if (form.kind === 'task' && !form.taskId) {
      setError('Pick a task for this block.')
      return
    }
    if (form.kind !== 'task' && !form.title.trim()) {
      setError('Give this block a title.')
      return
    }
    if (clashes.length > 0) {
      setError(`Overlaps ${clashes.map((c) => `"${c.title || tasks.find((t) => t.id === c.taskId)?.title || 'block'}"`).join(', ')}. Move it or resolve the conflict first.`)
      return
    }
    const payload = {
      date: form.date,
      startMin: form.startMin,
      endMin: form.endMin,
      kind: form.kind,
      taskId: form.kind === 'task' ? form.taskId : null,
      title: form.kind === 'task' ? '' : form.title.trim(),
      notes: form.notes,
      repeat: form.repeat || null,
    }
    try {
      if (block?.id) await updateBlock(block.id, payload)
      else await addBlock(payload)
      onClose?.()
    } catch (err) {
      setError(err.message || 'Could not save this block.')
    }
  }

  const setTime = (which, value) => {
    const min = minutesFromTimeInput(value)
    if (min === null) return
    if (which === 'start') {
      const shifted = form.endMin - form.startMin
      set({ startMin: min, endMin: Math.max(min + 5, min + shifted) })
    } else {
      set({ endMin: Math.max(form.startMin + 5, min) })
    }
  }

  const setDuration = (value) => {
    const mins = Number(value)
    if (Number.isFinite(mins) && mins >= 5) set({ endMin: form.startMin + Math.round(mins / 5) * 5 })
  }

  const selectedTask = tasks.find((t) => t.id === form.taskId)

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      icon={CalendarDays}
      title={block?.id ? 'Edit time block' : 'New time block'}
      subtitle="Overlapping blocks are flagged and never overwritten silently."
      footer={
        <>
          {block?.id && onDelete && (
            <Button variant="danger" className="mr-auto" onClick={() => onDelete(block)}>
              <Trash2 size={13} /> Delete
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit}>
            {block?.id ? 'Save changes' : 'Add to schedule'}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <SegmentedControl value={form.kind} onChange={(kind) => set({ kind })} options={KINDS} />
          {duration >= 5 && (
            <span className="text-2xs tabular-nums text-faint">
              {formatMin(form.startMin)} – {formatMin(form.endMin)} · {duration}m
            </span>
          )}
        </div>

        {form.kind === 'task' ? (
          <Field label="Task" htmlFor="block-task" error={error && !form.taskId ? error : undefined}>
            <Select
              id="block-task"
              data-autofocus
              value={form.taskId}
              onChange={(e) => {
                const task = tasks.find((t) => t.id === e.target.value)
                const est = Number(task?.estimateMinutes) || 30
                set({ taskId: e.target.value, endMin: form.startMin + Math.max(5, Math.round(est / 5) * 5) })
              }}
            >
              <option value="">Select a task…</option>
              {schedulableTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                  {t.due ? ` · due ${t.due}` : ''}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label="Title" htmlFor="block-title" error={error && !form.title.trim() ? error : undefined}>
            <Input
              id="block-title"
              data-autofocus
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder={form.kind === 'break' ? 'Lunch break' : 'Meeting, gym, call…'}
              maxLength={120}
            />
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date" htmlFor="block-date">
            <Input id="block-date" type="date" value={form.date || ''} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          <Field label="Start" htmlFor="block-start">
            <Input id="block-start" type="time" step="300" value={minToTime(form.startMin)} onChange={(e) => setTime('start', e.target.value)} />
          </Field>
          <Field label="End" htmlFor="block-end">
            <Input id="block-end" type="time" step="300" value={minToTime(form.endMin)} onChange={(e) => setTime('end', e.target.value)} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Duration (minutes)" htmlFor="block-duration" hint="Adjusts the end time.">
            <Input
              id="block-duration"
              type="number"
              min="5"
              max="480"
              step="5"
              value={duration >= 5 ? duration : ''}
              onChange={(e) => setDuration(e.target.value)}
            />
          </Field>
          <Field label="Repeat" htmlFor="block-repeat" hint={block?.repeat ? 'Edits here change every occurrence. Drag a single occurrence on the timeline to change only that day.' : undefined}>
            <Select id="block-repeat" value={form.repeat} onChange={(e) => set({ repeat: e.target.value })}>
              {REPEATS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {selectedTask && (
          <p className="rounded-xl border hairline bg-sunken/50 px-3 py-2 text-2xs leading-relaxed text-muted">
            <span className="font-semibold text-ink">{selectedTask.title}</span>
            {selectedTask.due && <> · due {selectedTask.due}</>}
            {selectedTask.estimateMinutes ? <> · estimate {selectedTask.estimateMinutes}m</> : <> · no estimate set (30m default)</>}
          </p>
        )}

        {clashes.length > 0 && (
          <p className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-2xs leading-relaxed text-danger">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            Conflicts with {clashes.map((c) => `"${c.title || tasks.find((t) => t.id === c.taskId)?.title || formatMin(c.startMin)}"`).join(', ')} ({formatMin(clashes[0].startMin)} onward). Saving is blocked until the overlap is resolved.
          </p>
        )}

        <Field label="Notes" htmlFor="block-notes">
          <Textarea id="block-notes" rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Optional details…" />
        </Field>

        {error && !clashes.length && <p className="text-2xs font-medium text-danger">{error}</p>}
      </form>
    </Modal>
  )
}
