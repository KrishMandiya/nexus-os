import { cn } from '../../lib/utils.js'

export function Panel({ className, children, glass = false, hover = false, ...props }) {
  return (
    <section
      className={cn(
        glass ? 'panel-glass' : 'panel',
        hover && 'transition-colors duration-200 hover:border-line/25',
        className,
      )}
      {...props}
    >
      {children}
    </section>
  )
}

export function PanelHeader({ title, subtitle, icon: Icon, action, className }) {
  return (
    <header className={cn('flex items-start justify-between gap-3 px-4 pt-4', className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon && (
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
            <Icon size={14} strokeWidth={2.1} />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="truncate text-[0.8125rem] font-semibold tracking-tight text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 truncate text-2xs text-muted">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  )
}

export function Divider({ className }) {
  return <div className={cn('h-px w-full bg-line/10', className)} />
}
