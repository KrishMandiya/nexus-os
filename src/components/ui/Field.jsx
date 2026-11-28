import { forwardRef } from 'react'
import { cn } from '../../lib/utils.js'

// Width defaults to full unless the caller passes its own w-* class.
const width = (className) => (/(^|\s)w-/.test(className || '') ? '' : 'w-full')

const base =
  'rounded-xl border bg-sunken/60 px-3 text-sm text-ink placeholder:text-faint ' +
  'transition-[border-color,background-color,box-shadow] duration-150 ease-smooth ' +
  'focus:border-accent/55 focus:bg-sunken focus:outline-none focus:ring-4 focus:ring-accent/12 ' +
  'disabled:cursor-not-allowed disabled:opacity-50'

export const Input = forwardRef(function Input({ className, invalid, ...props }, ref) {
  return (
    <label className={cn('relative', /(^|\s)w-auto/.test(className || '') ? 'inline-block' : 'block')}>
      <input
        ref={ref}
        className={cn(base, width(className), 'h-9.5', invalid ? 'border-danger/60' : 'hairline', className)}
        {...props}
      />
    </label>
  )
})

export const Textarea = forwardRef(function Textarea({ className, rows = 4, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      className={cn(base, width(className), 'hairline resize-y py-2.5 leading-relaxed', className)}
      {...props}
    />
  )
})

export const Select = forwardRef(function Select({ className, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn(
        base,
        width(className),
        'hairline h-9.5 cursor-pointer appearance-none bg-[length:14px] bg-[right_0.65rem_center] bg-no-repeat pr-8',
        className,
      )}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%238b95a7' stroke-width='2.4' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
      }}
      {...props}
    >
      {children}
    </select>
  )
})

export function Field({ label, hint, error, htmlFor, className, children, action }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {(label || action) && (
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={htmlFor}
            className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted"
          >
            {label}
          </label>
          {action}
        </div>
      )}
      {children}
      {error ? (
        <p className="text-2xs font-medium text-danger">{error}</p>
      ) : hint ? (
        <p className="text-2xs leading-relaxed text-faint">{hint}</p>
      ) : null}
    </div>
  )
}

export function Switch({ checked, onChange, label, description, disabled }) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start justify-between gap-4 py-1.5',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <span className="min-w-0">
        <span className="block text-[0.8125rem] font-medium text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-2xs leading-relaxed text-muted">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        aria-label={label}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={cn(
          'relative mt-0.5 h-[1.375rem] w-9 shrink-0 rounded-full border transition-colors duration-200',
          checked ? 'border-transparent bg-accent' : 'hairline-strong bg-line/10',
        )}
      >
        <span
          className={cn(
            'absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-white shadow-sm transition-[left] duration-200 ease-smooth',
            checked ? 'left-[1.0625rem]' : 'left-[0.1875rem]',
          )}
        />
      </button>
    </label>
  )
}

export function Checkbox({ checked, onChange, label, className }) {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-[0.8125rem] text-muted', className)}>
      <span
        className={cn(
          'flex h-4 w-4 items-center justify-center rounded-[5px] border transition-colors',
          checked ? 'border-accent bg-accent text-accent-ink' : 'hairline-strong bg-sunken',
        )}
      >
        {checked && (
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        )}
      </span>
      <input type="checkbox" className="sr-only" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function SegmentedControl({ value, onChange, options, size = 'sm', className }) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl border border-line/10 bg-sunken/70 p-0.5',
        className,
      )}
      role="tablist"
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative rounded-[0.6rem] font-medium transition-colors duration-150',
              size === 'xs' ? 'px-2 py-1 text-2xs' : 'px-2.5 py-1.5 text-2xs',
              active ? 'bg-raised text-ink shadow-card' : 'text-muted hover:text-ink',
            )}
          >
            {opt.label}
            {typeof opt.count === 'number' && (
              <span className={cn('ml-1.5 tabular-nums', active ? 'text-accent' : 'text-faint')}>{opt.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
