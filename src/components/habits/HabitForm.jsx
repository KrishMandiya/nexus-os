import { Bell, Repeat2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { HABIT_COLORS, addHabit, updateHabit } from '../../lib/habits.js'
import { todayKey } from '../../lib/date.js'
import { cn } from '../../lib/utils.js'
import { Button } from '../ui/Button.jsx'
import { Field, Input, SegmentedControl, Switch, Textarea } from '../ui/Field.jsx'
import { ConfirmDialog, Modal } from '../ui/Modal.jsx'
import { ICONS } from './HabitIcon.jsx'

const WEEKDAYS = [
  { d: 1, label: 'Mon' },
  { d: 2, label: 'Tue' },
  { d: 3, label: 'Wed' },
  { d: 4, label: 'Thu' },
  { d: 5, label: 'Fri' },
  { d: 6, label: 'Sat' },
  { d: 0, label: 'Sun' },
]

function initial(habit) {
  if (habit) {
    return {
      name: habit.name,
      description: habit.description || '',
      category: habit.category || '',
      icon: habit.icon || 'activity',
      color: habit.color || HABIT_COLORS[0],
      kind: habit.kind || 'build',
      scheduleType: habit.schedule?.type || 'daily',
      days: habit.schedule?.days || [1, 2, 3, 4, 5],
      timesPerWeek: String(habit.schedule?.timesPerWeek || 3),
      dailyTarget: String(habit.dailyTarget || 1),
      unit: habit.unit || '',
      startDate: habit.startDate,
      reminderEnabled: Boolean(habit.reminder?.enabled),
      reminderTime: habit.reminder?.time || '08:00',
    }
  }
  return {
    name: '',
    description: '',
    category: '',
    icon: 'activity',
    color: HABIT_COLORS[0],
    kind: 'build',
    scheduleType: 'daily',
    days: [1, 2, 3, 4, 5],
    timesPerWeek: '3',
    dailyTarget: '1',
    unit: '',
    startDate: todayKey(),
    reminderEnabled: false,
    reminderTime: '08:00',
  }
}

export default function HabitForm({ open, onClose, habit, categories = [], onSaved }) {
  const [form, setForm] = useState(() => initial(habit))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const startRef = useRef('')

  useEffect(() => {
    if (!open) return
    const f = initial(habit)
    setForm(f)
    setError(null)
    startRef.current = JSON.stringify(f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, habit?.id])

  if (!open) return null
  const set = (patch) => setForm((p) => ({ ...p, ...patch }))
  const requestClose = () => (JSON.stringify(form) !== startRef.current ? setConfirmDiscard(true) : onClose())

  const submit = async (e) => {
    e?.preventDefault()
    if (saving) return
    const schedule =
      form.scheduleType === 'days'
        ? { type: 'days', days: [...form.days].sort() }
        : form.scheduleType === 'weekly'
          ? { type: 'weekly', timesPerWeek: Math.round(Number(form.timesPerWeek)) }
          : { type: 'daily' }
    const payload = {
      name: form.name,
      description: form.description,
      category: form.category.trim(),
      icon: form.icon,
      color: form.color,
      kind: form.kind,
      schedule,
      dailyTarget: Math.round(Number(form.dailyTarget)),
      unit: form.unit.trim(),
      startDate: form.startDate,
      reminder: { enabled: form.reminderEnabled, time: form.reminderTime },
    }
    setSaving(true)
    setError(null)
    try {
      const id = habit ? (await updateHabit(habit.id, payload), habit.id) : await addHabit(payload)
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
        icon={Repeat2}
        title={habit ? 'Edit habit' : 'New habit'}
        subtitle="Fields marked * are required. Changing the schedule recalculates streaks from your existing check-ins."
        footer={
          <>
            <Button variant="ghost" onClick={requestClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submit} disabled={saving}>
              {saving ? 'Saving…' : habit ? 'Save changes' : 'Create habit'}
            </Button>
          </>
        }
      >
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <Field label="Name *" htmlFor="habit-name">
              <Input id="habit-name" data-autofocus value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="Read 20 pages, Drink water, No sugar…" />
            </Field>
            <Field label="Type">
              <SegmentedControl
                value={form.kind}
                onChange={(kind) => set({ kind })}
                options={[
                  { value: 'build', label: 'Build' },
                  { value: 'quit', label: 'Quit' },
                ]}
              />
            </Field>
          </div>
          {form.kind === 'quit' && <p className="-mt-2 text-2xs text-faint">Check it off on days you successfully avoided it.</p>}

          <Field label="Description" htmlFor="habit-desc">
            <Textarea id="habit-desc" rows={2} maxLength={2000} value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="Why this habit matters to you (optional)" />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" htmlFor="habit-cat">
              <Input id="habit-cat" list="habit-categories" maxLength={64} value={form.category} onChange={(e) => set({ category: e.target.value })} placeholder="Health, Learning…" />
              <datalist id="habit-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="Start date *" htmlFor="habit-start" hint="Days before this are never counted as missed.">
              <Input id="habit-start" type="date" value={form.startDate} max={todayKey()} onChange={(e) => set({ startDate: e.target.value })} />
            </Field>
          </div>

          <Field label="Icon and colour">
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icon">
                {Object.entries(ICONS).map(([key, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={form.icon === key}
                    aria-label={key}
                    onClick={() => set({ icon: key })}
                    className={cn('flex h-8 w-8 items-center justify-center rounded-lg border transition-colors', form.icon === key ? 'border-accent/50 bg-accent-soft text-accent' : 'hairline text-muted hover:text-ink')}
                  >
                    <Icon size={15} />
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
                {HABIT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={form.color === c}
                    aria-label={`Colour ${c}`}
                    onClick={() => set({ color: c })}
                    className={cn('h-7 w-7 rounded-lg border-2', form.color === c ? 'border-ink/70' : 'border-transparent')}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </div>
          </Field>

          <Field label="How often">
            <div className="space-y-3 rounded-xl border hairline bg-sunken/40 p-3">
              <SegmentedControl
                value={form.scheduleType}
                onChange={(scheduleType) => set({ scheduleType })}
                options={[
                  { value: 'daily', label: 'Every day' },
                  { value: 'days', label: 'Specific days' },
                  { value: 'weekly', label: 'Times per week' },
                ]}
              />
              {form.scheduleType === 'days' && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days of the week">
                  {WEEKDAYS.map(({ d, label }) => {
                    const on = form.days.includes(d)
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setForm((p) => ({ ...p, days: p.days.includes(d) ? p.days.filter((x) => x !== d) : [...p.days, d] }))}
                        className={cn('h-8 min-w-[2.75rem] rounded-lg border px-2 text-2xs font-medium transition-colors', on ? 'border-accent/45 bg-accent-soft text-accent' : 'hairline text-muted hover:text-ink')}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              )}
              {form.scheduleType === 'weekly' && (
                <div className="flex items-center gap-2 text-2xs text-muted">
                  <Input type="number" inputMode="numeric" min="1" max="7" aria-label="Times per week" className="h-8 w-20" value={form.timesPerWeek} onChange={(e) => set({ timesPerWeek: e.target.value })} />
                  times per week, on any days. Streaks count weeks that reach the target.
                </div>
              )}
              {form.scheduleType === 'days' && <p className="text-2xs text-faint">Other days are rest days — they never break a streak.</p>}
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Daily target" htmlFor="habit-target" hint="How many check-ins complete a day (e.g. 8 glasses).">
              <Input id="habit-target" type="number" inputMode="numeric" min="1" max="50" value={form.dailyTarget} onChange={(e) => set({ dailyTarget: e.target.value })} />
            </Field>
            <Field label="Unit" htmlFor="habit-unit">
              <Input id="habit-unit" maxLength={32} value={form.unit} onChange={(e) => set({ unit: e.target.value })} placeholder="glasses, pages… (optional)" />
            </Field>
          </div>

          <div className="rounded-xl border hairline bg-sunken/40 p-3">
            <Switch
              label="Reminder"
              description="A browser notification at this time if the habit is not done yet. Only while NEXUS OS is open; enable habit reminders in Settings."
              checked={form.reminderEnabled}
              onChange={(v) => set({ reminderEnabled: v })}
            />
            {form.reminderEnabled && (
              <div className="mt-2 flex items-center gap-2">
                <Bell size={13} className="text-faint" />
                <Input type="time" aria-label="Reminder time" className="h-8 w-32" value={form.reminderTime} onChange={(e) => set({ reminderTime: e.target.value })} />
              </div>
            )}
          </div>

          {error && (
            <p role="alert" className="text-2xs font-medium text-danger">
              {error}
            </p>
          )}
        </form>
      </Modal>
      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={() => onClose()}
        title="Discard your changes?"
        message="The changes you made to this habit have not been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
      />
    </>
  )
}
