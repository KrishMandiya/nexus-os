import { cn, clamp } from '../../lib/utils.js'

const TONES = {
  neutral: 'bg-line/[0.07] text-muted border-line/12',
  accent: 'bg-accent-soft text-accent border-accent/25',
  ok: 'bg-ok/12 text-ok border-ok/25',
  warn: 'bg-warn/12 text-warn border-warn/25',
  danger: 'bg-danger/12 text-danger border-danger/25',
  info: 'bg-info/12 text-info border-info/25',
}

export function Badge({ tone = 'neutral', icon: Icon, children, className, dot }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-2xs font-medium whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {Icon && <Icon size={11} strokeWidth={2.2} />}
      {children}
    </span>
  )
}

export function ProgressBar({ value = 0, tone = 'accent', size = 'md', className, trackClassName }) {
  const pct = clamp(value, 0, 100)
  const heights = { xs: 'h-1', sm: 'h-1.5', md: 'h-2', lg: 'h-2.5' }
  const fills = {
    accent: 'bg-accent',
    ok: 'bg-ok',
    warn: 'bg-warn',
    danger: 'bg-danger',
    gradient: 'bg-gradient-to-r from-accent to-info',
  }
  return (
    <div
      className={cn('w-full overflow-hidden rounded-full bg-line/12', heights[size], trackClassName, className)}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-700 ease-smooth', fills[tone])}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

export function ProgressRing({
  value = 0,
  size = 120,
  stroke = 9,
  children,
  trackClass = 'rgb(var(--c-line) / 0.1)',
  className,
}) {
  const pct = clamp(value, 0, 100)
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className={cn('relative inline-flex items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={trackClass} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgb(var(--c-accent))"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (c * pct) / 100}
          style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(0.22,1,0.36,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  )
}

export function EmptyState({ icon: Icon, title, description, action, compact = false, className }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-2 px-4 py-6' : 'gap-3 px-6 py-12',
        className,
      )}
    >
      {Icon && (
        <span
          className={cn(
            'flex items-center justify-center rounded-2xl border hairline bg-sunken/70 text-faint',
            compact ? 'h-8 w-8' : 'h-11 w-11',
          )}
        >
          <Icon size={compact ? 15 : 19} strokeWidth={1.8} />
        </span>
      )}
      <div className="space-y-1">
        <p className={cn('font-medium text-ink', compact ? 'text-2xs' : 'text-[0.8125rem]')}>{title}</p>
        {description && (
          <p className={cn('mx-auto max-w-xs leading-relaxed text-muted', compact ? 'text-2xs' : 'text-2xs')}>
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  )
}

export function Skeleton({ className }) {
  return <div className={cn('skeleton', className)} />
}

export function Kbd({ children, className }) {
  return <kbd className={cn('kbd', className)}>{children}</kbd>
}

export function StatTile({ label, value, sub, icon: Icon, tone = 'neutral', className, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      className={cn(
        'panel group relative overflow-hidden p-3.5 text-left',
        onClick && 'cursor-pointer transition-colors duration-200 hover:border-accent/35',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">{label}</span>
        {Icon && (
          <span
            className={cn(
              'flex h-6 w-6 items-center justify-center rounded-md border transition-colors',
              tone === 'accent'
                ? 'border-accent/25 bg-accent-soft text-accent'
                : 'hairline bg-line/[0.05] text-muted',
            )}
          >
            <Icon size={13} strokeWidth={2.1} />
          </span>
        )}
      </div>
      <p className="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums text-ink">{value}</p>
      {sub && <p className="mt-1 text-2xs leading-snug text-muted">{sub}</p>}
    </Tag>
  )
}
