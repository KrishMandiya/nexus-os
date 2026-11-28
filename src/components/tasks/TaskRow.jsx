import { motion } from 'framer-motion'
import { Calendar, Check, Clock3, Hash, ListTree, Repeat, Trash2 } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { dueLabel, isOverdue, todayKey } from '../../lib/date.js'
import { isTaskDone } from '../../lib/tasks.js'

const BAR = {
  urgent: 'bg-danger',
  high: 'bg-warn',
  medium: 'bg-info',
  low: 'bg-line/25',
}

export default function TaskRow({ task, subtasks = [], onToggle, onOpen, onDelete, onPostpone, compact = false }) {
  const done = isTaskDone(task)
  const repeats = task.recurrence?.freq
  const overdue = !done && !repeats && isOverdue(task.due)
  const today = todayKey()
  const subDone = subtasks.filter((s) => s.status === 'done').length

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -8 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        'group relative flex items-start gap-2.5 overflow-hidden rounded-xl border border-transparent px-2.5 transition-colors duration-150',
        compact ? 'py-1.5' : 'py-2',
        'hover:border-line/12 hover:bg-line/[0.045]',
        onOpen && 'cursor-pointer',
        done && 'opacity-55',
      )}
      onClick={() => onOpen?.(task)}
      onKeyDown={(e) => {
        if (!onOpen) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(task)
        }
      }}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
    >
      <span className={cn('absolute inset-y-1.5 left-0 w-[2px] rounded-full', done ? 'bg-ok/50' : BAR[task.priority])} />

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onToggle?.(task)
        }}
        aria-label={done ? `Mark "${task.title}" as active` : `Mark "${task.title}" as done`}
        className={cn(
          'relative mt-[0.1rem] flex h-[1.0625rem] w-[1.0625rem] shrink-0 items-center justify-center rounded-md border transition-all duration-150 before:absolute before:-inset-2.5 before:content-[""]',
          done
            ? 'border-ok bg-ok text-white'
            : 'hairline-strong bg-sunken hover:border-accent hover:bg-accent-soft',
        )}
      >
        {done && <Check size={11} strokeWidth={3.4} className="text-white" />}
      </button>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'truncate text-[0.8125rem] leading-snug',
            done ? 'text-muted line-through decoration-line/40' : 'text-ink',
          )}
        >
          {task.title}
        </p>

        {(task.due || repeats || task.category || task.estimateMinutes || subtasks.length > 0 || overdue) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.625rem] text-faint">
            {repeats && (
              <span className="inline-flex items-center gap-1 text-muted">
                <Repeat size={10} strokeWidth={2.2} />
                {repeats === 'weekdays' ? 'Weekdays' : repeats === 'daily' ? 'Every day' : 'Every week'}
                {(task.doneDates || []).includes(today) && <span className="text-ok">· done today</span>}
              </span>
            )}
            {task.due && !repeats && (
              <span className={cn('inline-flex items-center gap-1', overdue ? 'font-medium text-danger' : 'text-muted')}>
                <Calendar size={10} strokeWidth={2.2} />
                {dueLabel(task.due, today)}
                {task.dueTime && <span className="font-mono tabular-nums">{task.dueTime}</span>}
              </span>
            )}
            {task.category && (
              <span className="inline-flex items-center gap-1">
                <Hash size={10} strokeWidth={2.2} />
                {task.category}
              </span>
            )}
            {task.estimateMinutes ? (
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Clock3 size={10} strokeWidth={2.2} />
                {task.estimateMinutes}m
              </span>
            ) : null}
            {subtasks.length > 0 && (
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <ListTree size={10} strokeWidth={2.2} />
                {subDone}/{subtasks.length}
              </span>
            )}
            {task.postponeCount > 0 && (
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-warn">
                postponed ×{task.postponeCount}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5 transition-opacity duration-150 focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100">
        {onPostpone && !done && (
          <IconBtn label="Postpone one day" onClick={() => onPostpone(task)}>
            <Calendar size={13} />
          </IconBtn>
        )}
        {onDelete && (
          <IconBtn label={`Delete "${task.title}"`} danger onClick={() => onDelete(task)}>
            <Trash2 size={13} />
          </IconBtn>
        )}
      </div>

    </motion.div>
  )
}

function IconBtn({ label, onClick, danger, children }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.()
      }}
      className={cn(
        'rounded-md p-1.5 text-faint transition-colors',
        danger ? 'hover:bg-danger/12 hover:text-danger' : 'hover:bg-line/10 hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}
