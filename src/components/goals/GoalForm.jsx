import { Target } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { GOAL_COLORS, addGoal, updateGoal } from '../../lib/goals.js'
import { PRIORITIES } from '../../lib/db.js'
import { todayKey } from '../../lib/date.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/Button.jsx'
import { Field, Input, SegmentedControl, Select, Textarea } from '../ui/Field.jsx'
import { ConfirmDialog, Modal } from '../ui/Modal.jsx'

function initial(goal) {
  const g = goal || {}
  return {
    title: g.title || '',
    description: g.description || '',
    category: g.category || '',
    priority: g.priority || 'medium',
    horizon: g.horizon || 'short',
    startDate: g.startDate || todayKey(),
    deadline: g.deadline || '',
    progressMode: g.progressMode || 'auto',
    manualProgress: String(g.manualProgress ?? 0),
    metricStart: String(g.metric?.start ?? 0),
    metricTarget: String(g.metric?.target ?? 100),
    metricCurrent: String(g.metric?.current ?? g.metric?.start ?? 0),
    metricUnit: g.metric?.unit || '',
    color: g.color || GOAL_COLORS[0],
  }
}

export default function GoalForm({ open, onClose, goal, categories = [], onSaved }) {
  const [form, setForm] = useState(() => initial(goal))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const startRef = useRef('')

  useEffect(() => {
    if (!open) return
    const f = initial(goal)
    setForm(f)
    setError(null)
    startRef.current = JSON.stringify(f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal?.id])

  if (!open) return null
  const set = (patch) => setForm((p) => ({ ...p, ...patch }))
  const requestClose = () => (JSON.stringify(form) !== startRef.current ? setConfirmDiscard(true) : onClose())

  const submit = async (e) => {
    e?.preventDefault()
    if (saving) return
    const num = (v) => (v === '' ? NaN : Number(v))
    const payload = {
      title: form.title,
      description: form.description,
      category: form.category.trim(),
      priority: form.priority,
      horizon: form.horizon,
      startDate: form.startDate || null,
      deadline: form.deadline || null,
      progressMode: form.progressMode,
      manualProgress: Math.round(num(form.manualProgress)),
      metric: { start: num(form.metricStart), target: num(form.metricTarget), current: num(form.metricCurrent), unit: form.metricUnit.trim() },
      color: form.color,
    }
    if (payload.progressMode !== 'measurable') payload.metric = goal?.metric || { start: 0, target: 100, current: 0, unit: '' }
    if (payload.progressMode !== 'manual') payload.manualProgress = goal?.manualProgress ?? 0
    setSaving(true)
    setError(null)
    try {
      const id = goal ? (await updateGoal(goal.id, payload), goal.id) : await addGoal(payload)
      onSaved?.(id)
      onClose()
    } catch (err) {
      setError(err.message)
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
        icon={Target}
        title={goal ? 'Edit goal' : 'New goal'}
        subtitle="Break it into milestones and link tasks after creating it. Fields marked * are required."
        footer={
          <>
            <Button variant="ghost" onClick={requestClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submit} disabled={saving}>
              {saving ? 'Saving…' : goal ? 'Save changes' : 'Create goal'}
            </Button>
          </>
        }
      >
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Title *" htmlFor="goal-title">
            <Input id="goal-title" data-autofocus maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Run a half marathon, Finish my thesis…" />
          </Field>
          <Field label="Description" htmlFor="goal-desc">
            <Textarea id="goal-desc" rows={3} maxLength={5000} value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="What does success look like, and why does it matter?" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Category" htmlFor="goal-cat" hint="Personal, Academic, Professional… or your own.">
              <Input id="goal-cat" list="goal-categories" maxLength={64} value={form.category} onChange={(e) => set({ category: e.target.value })} />
              <datalist id="goal-categories">
                {[...new Set(['Personal', 'Academic', 'Professional', 'Health', 'Financial', ...categories])].map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="Priority" htmlFor="goal-priority">
              <Select id="goal-priority" value={form.priority} onChange={(e) => set({ priority: e.target.value })}>
                {PRIORITIES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Horizon">
              <SegmentedControl
                value={form.horizon}
                onChange={(horizon) => set({ horizon })}
                options={[
                  { value: 'short', label: 'Short-term' },
                  { value: 'long', label: 'Long-term' },
                ]}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start date" htmlFor="goal-start">
              <Input id="goal-start" type="date" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} />
            </Field>
            <Field label="Target deadline" htmlFor="goal-deadline">
              <Input id="goal-deadline" type="date" value={form.deadline} min={form.startDate || undefined} onChange={(e) => set({ deadline: e.target.value })} />
            </Field>
          </div>

          <Field label="How progress is measured">
            <div className="space-y-3 rounded-xl border hairline bg-sunken/40 p-3">
              <SegmentedControl
                value={form.progressMode}
                onChange={(progressMode) => set({ progressMode })}
                options={[
                  { value: 'auto', label: 'Milestones & tasks' },
                  { value: 'measurable', label: 'A number' },
                  { value: 'manual', label: 'Manual %' },
                ]}
              />
              {form.progressMode === 'auto' && <p className="text-2xs text-muted">Progress = completed milestones and linked tasks ÷ all of them. Only tasks you link to this goal count.</p>}
              {form.progressMode === 'measurable' && (
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Start value" htmlFor="goal-ms">
                    <Input id="goal-ms" type="number" inputMode="decimal" value={form.metricStart} onChange={(e) => set({ metricStart: e.target.value })} />
                  </Field>
                  <Field label="Current" htmlFor="goal-mc">
                    <Input id="goal-mc" type="number" inputMode="decimal" value={form.metricCurrent} onChange={(e) => set({ metricCurrent: e.target.value })} />
                  </Field>
                  <Field label="Target" htmlFor="goal-mt">
                    <Input id="goal-mt" type="number" inputMode="decimal" value={form.metricTarget} onChange={(e) => set({ metricTarget: e.target.value })} />
                  </Field>
                  <Field label="Unit" htmlFor="goal-mu">
                    <Input id="goal-mu" maxLength={20} value={form.metricUnit} onChange={(e) => set({ metricUnit: e.target.value })} placeholder="km, ₹, pages" />
                  </Field>
                </div>
              )}
              {form.progressMode === 'manual' && (
                <div className="flex items-center gap-3">
                  <input type="range" min="0" max="100" step="5" aria-label="Progress percentage" value={form.manualProgress} onChange={(e) => set({ manualProgress: e.target.value })} className="flex-1 accent-[rgb(var(--c-accent))]" />
                  <span className="w-12 text-right font-mono text-2xs tabular-nums text-ink">{form.manualProgress}%</span>
                </div>
              )}
            </div>
          </Field>

          <Field label="Colour">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
              {GOAL_COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={form.color === c} aria-label={`Colour ${c}`} onClick={() => set({ color: c })} className={cn('h-7 w-7 rounded-lg border-2', form.color === c ? 'border-ink/70' : 'border-transparent')} style={{ background: c }} />
              ))}
            </div>
          </Field>

          {error && (
            <p role="alert" className="text-2xs font-medium text-danger">
              {error}
            </p>
          )}
        </form>
      </Modal>
      <ConfirmDialog open={confirmDiscard} onClose={() => setConfirmDiscard(false)} onConfirm={() => onClose()} title="Discard your changes?" message="The changes you made to this goal have not been saved." confirmLabel="Discard" cancelLabel="Keep editing" />
    </>
  )
}
