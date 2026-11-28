import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils.js'
import { Button } from './Button.jsx'

const SIZES = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  full: 'max-w-5xl',
}

// Open dialogs, top-most last. Only the top dialog reacts to Escape/Tab.
const stack = []

export function Modal({ open, onClose, title, subtitle, icon: Icon, size = 'md', children, footer, className }) {
  const panelRef = useRef(null)
  const idRef = useRef(Symbol('modal'))
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Register in the stack and restore focus to the opener on close.
  useEffect(() => {
    if (!open) return undefined
    const id = idRef.current
    const opener = document.activeElement
    stack.push(id)
    return () => {
      const i = stack.indexOf(id)
      if (i >= 0) stack.splice(i, 1)
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (stack[stack.length - 1] !== idRef.current) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCloseRef.current?.()
      }
      if (e.key === 'Tab' && panelRef.current) {
        const nodes = panelRef.current.querySelectorAll(
          'a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex="-1"])',
        )
        if (!nodes.length) return
        const first = nodes[0]
        const last = nodes[nodes.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
    }
  }, [open])

  // Autofocus must run once per open only: re-running it whenever the parent
  // re-renders (new onClose identity, clock ticks, live queries) steals focus
  // from whichever field the user is editing.
  useEffect(() => {
    if (!open) return undefined
    const t = setTimeout(() => {
      const target = panelRef.current?.querySelector('[data-autofocus]') || panelRef.current?.querySelector('input,textarea,select,button')
      target?.focus()
    }, 40)
    return () => clearTimeout(t)
  }, [open])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto p-4 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <div
            className="fixed inset-0 bg-sunken/70 backdrop-blur-[3px]"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={typeof title === 'string' ? title : 'Dialog'}
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.99 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'panel relative my-auto w-full shadow-pop',
              SIZES[size],
              className,
            )}
          >
            {(title || subtitle) && (
              <header className="flex items-start justify-between gap-4 border-b hairline px-5 py-4">
                <div className="flex min-w-0 items-start gap-3">
                  {Icon && (
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                      <Icon size={16} strokeWidth={2.1} />
                    </span>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold tracking-tight text-ink">{title}</h2>
                    {subtitle && <p className="mt-0.5 text-2xs leading-relaxed text-muted">{subtitle}</p>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close dialog"
                  className="-mr-1 rounded-lg p-1.5 text-faint transition-colors hover:bg-line/10 hover:text-ink"
                >
                  <X size={16} />
                </button>
              </header>
            )}
            <div className="px-5 py-4">{children}</div>
            {footer && (
              <footer className="flex items-center justify-end gap-2 border-t hairline px-5 py-3.5">{footer}</footer>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Are you sure?',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  children,
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (open) {
      setBusy(false)
      setError(null)
    }
  }, [open])

  const confirm = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onConfirm?.()
      onClose?.()
    } catch (err) {
      console.error('[nexus] action failed:', err)
      setError(err?.message || 'That did not work. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      size="sm"
      title={title}
      icon={AlertTriangle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={confirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      {message && <p className="text-[0.8125rem] leading-relaxed text-muted">{message}</p>}
      {children}
      {error && (
        <p role="alert" className="mt-2 text-2xs font-medium text-danger">
          {error}
        </p>
      )}
    </Modal>
  )
}
