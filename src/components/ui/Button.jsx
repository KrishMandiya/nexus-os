import { forwardRef } from 'react'
import { cn } from '../../lib/utils.js'

const VARIANTS = {
  primary:
    'bg-accent text-accent-ink border border-transparent hover:bg-accent-hover shadow-[0_6px_18px_-10px_rgb(var(--c-accent)/0.9)]',
  secondary:
    'bg-raised text-ink border hairline-strong hover:bg-line/[0.07] hover:text-ink',
  ghost: 'bg-transparent text-muted border border-transparent hover:bg-line/[0.08] hover:text-ink',
  outline: 'bg-transparent text-ink border hairline-strong hover:bg-line/[0.06]',
  danger: 'bg-danger/12 text-danger border border-danger/30 hover:bg-danger/20',
  subtleAccent: 'bg-accent-soft text-accent border border-accent/25 hover:bg-accent/20',
}

const SIZES = {
  xs: 'h-7 px-2.5 text-2xs gap-1.5 rounded-lg',
  sm: 'h-8 px-3 text-[0.8125rem] gap-1.5 rounded-lg',
  md: 'h-9.5 px-3.5 text-sm gap-2 rounded-xl',
  lg: 'h-11 px-5 text-sm gap-2 rounded-xl',
  icon: 'h-8 w-8 rounded-lg justify-center',
  iconSm: 'h-7 w-7 rounded-md justify-center',
  iconLg: 'h-10 w-10 rounded-xl justify-center',
}

export const Button = forwardRef(function Button(
  { as: Tag = 'button', variant = 'secondary', size = 'sm', className, children, ...props },
  ref,
) {
  return (
    <Tag
      ref={ref}
      className={cn(
        'inline-flex select-none items-center whitespace-nowrap font-medium',
        'transition-[background-color,color,border-color,transform,box-shadow] duration-150 ease-smooth',
        'active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {children}
    </Tag>
  )
})
