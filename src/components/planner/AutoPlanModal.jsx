import { AlertTriangle, CalendarClock, Check, Coffee, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { formatLongDate, parseKey } from '../../lib/date.js'
import { applyPlan, formatMin } from '../../lib/planner.js'
import { formatMinutes } from '../../lib/utils.js'
import { useToast } from '../../store/ToastContext.jsx'
import { Badge } from '../ui/Display.jsx'
import { Button } from '../ui/Button.jsx'
import { SegmentedControl } from '../ui/Field.jsx'
import { Modal } from '../ui/Modal.jsx'

const HORIZONS = [
  { value: '1', label: 'This day' },
  { value: '3', label: '3 days' },
  { value: '7', label: '7 days' },
]

export default function AutoPlanModal({ open, onClose, plan, onApplied, onReplan }) {
  const toast = useToast()
  const [applying, setApplying] = useState(false)

  if (!open || !plan) return null

  const days = plan.days || []
  const activeDays = days.filter((d) => d.placements.length > 0 || d.breaks.length > 0)
  const blockCount = activeDays.reduce((s, d) => s + d.placements.length + d.breaks.length, 0)

  const apply = async () => {
    setApplying(true)
    try {
      const { applied, skipped } = await applyPlan(plan)
      if (applied.length) {
        toast.success(`Scheduled ${applied.length} block${applied.length === 1 ? '' : 's'}`, {
          description: `${formatMinutes(plan.totals.placedMinutes)} of work placed. Nothing existing was changed.`,
        })
      }
      for (const s of skipped) {
        toast.info('Placement skipped', { description: s.reason })
      }
      if (!applied.length && !skipped.length) toast.info('Nothing to schedule', { description: 'The plan is empty.' })
      onApplied?.()
      onClose?.()
    } catch (err) {
      toast.error('Could not apply the plan', { description: err.message })
    } finally {
      setApplying(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={Sparkles}
      title="Scheduling proposal"
      subtitle="Rule-based plan computed locally. Existing blocks are never modified or removed — you decide what gets added."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            <X size={13} /> Discard
          </Button>
          <Button variant="primary" onClick={apply} disabled={applying || blockCount === 0}>
            <Check size={14} /> {applying ? 'Applying…' : `Apply plan (${blockCount} blocks)`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl value={String(plan.horizon)} onChange={(v) => onReplan?.(Number(v))} options={HORIZONS} />
          <p className="text-2xs text-faint">
            Planning {plan.startKey} → {plan.lastKey} · {formatMinutes(plan.totals.placedMinutes)} proposed
          </p>
        </div>

        {plan.existingConflicts.length > 0 && (
          <div className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2.5 text-2xs leading-relaxed text-warn">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle size={13} /> Your schedule already has {plan.existingConflicts.length} conflict
              {plan.existingConflicts.length === 1 ? '' : 's'} in this horizon
            </p>
            <p className="mt-1 text-muted">The plan works around existing blocks; resolve those conflicts separately.</p>
          </div>
        )}

        {blockCount === 0 && plan.unplaced.length === 0 && (
          <p className="rounded-xl border hairline bg-sunken/50 px-3 py-3 text-2xs text-muted">
            Nothing to schedule — there are no active tasks with remaining work inside this horizon, or every one of them
            already has a time block.
          </p>
        )}

        {activeDays.map((d) => (
          <section key={d.key} className="space-y-2">
            <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">{formatLongDate(parseKey(d.key))}</p>
            <ul className="space-y-1.5">
              {d.placements.map((p) => (
                <li key={p.task.id} className="rounded-xl border hairline bg-surface px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[0.8125rem] font-medium text-ink">{p.task.title}</p>
                    <span className="shrink-0 font-mono text-2xs tabular-nums text-accent">
                      {formatMin(p.startMin)} – {formatMin(p.endMin)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {p.reasons.map((r) => (
                      <Badge key={r} tone="neutral">
                        {r}
                      </Badge>
                    ))}
                  </div>
                </li>
              ))}
              {d.breaks.map((b, i) => (
                <li key={`break-${i}`} className="flex items-start gap-2.5 rounded-xl border border-ok/25 bg-ok/[0.07] px-3 py-2.5">
                  <Coffee size={14} className="mt-0.5 shrink-0 text-ok" />
                  <div className="min-w-0">
                    <p className="text-2xs font-medium text-ink">
                      Break · {formatMin(b.startMin)} – {formatMin(b.endMin)}
                    </p>
                    <p className="mt-0.5 text-2xs leading-relaxed text-muted">{b.reason}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}

        {plan.unplaced.length > 0 && (
          <section className="space-y-2">
            <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">
              Could not be scheduled · {formatMinutes(plan.totals.unplacedMinutes)} remaining
            </p>
            <ul className="space-y-1.5">
              {plan.unplaced.map((u) => (
                <li key={`${u.task.id}-${u.date || ''}`} className="flex items-start gap-2.5 rounded-xl border hairline bg-sunken/40 px-3 py-2.5">
                  <CalendarClock size={14} className="mt-0.5 shrink-0 text-faint" />
                  <div className="min-w-0">
                    <p className="truncate text-2xs font-medium text-ink">
                      {u.task.title}
                      {u.date && <span className="ml-1.5 font-normal text-faint">· {formatLongDate(parseKey(u.date))}</span>}
                    </p>
                    <p className="mt-0.5 text-2xs leading-relaxed text-muted">{u.reason}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-2xs leading-relaxed text-faint">
          How this works: tasks are ranked by overdue status, priority and deadline proximity, then placed on their due day
          inside the chosen horizon — pulled earlier only when that day provably has no room. Tasks without a deadline fill
          leftover capacity. Every placement is re-checked against your current schedule at apply time; anything that now
          overlaps is skipped, never forced.
        </p>
      </div>
    </Modal>
  )
}
