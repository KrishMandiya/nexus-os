import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, Check, Info, X } from 'lucide-react'
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import { cn, uid } from '../lib/utils.js'

const ToastContext = createContext(null)

const ICONS = {
  success: Check,
  error: AlertTriangle,
  info: Info,
}

const TONES = {
  success: 'text-ok',
  error: 'text-danger',
  info: 'text-info',
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timers = useRef(new Map())

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const push = useCallback(
    (message, { kind = 'success', description = null, timeout = 3200 } = {}) => {
      const id = uid()
      setToasts((prev) => [...prev.slice(-3), { id, message, description, kind }])
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), timeout),
      )
      return id
    },
    [dismiss],
  )

  const api = useMemo(
    () => ({
      push,
      dismiss,
      success: (m, o) => push(m, { ...o, kind: 'success' }),
      error: (m, o) => push(m, { ...o, kind: 'error', timeout: 5000 }),
      info: (m, o) => push(m, { ...o, kind: 'info' }),
    }),
    [push, dismiss],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 left-1/2 z-[100] flex w-[min(23rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2"
        role="status"
        aria-live="polite"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const Icon = ICONS[toast.kind] || Info
            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: 14, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="panel-glass pointer-events-auto flex items-start gap-3 p-3 shadow-pop"
              >
                <span className={cn('mt-0.5 shrink-0', TONES[toast.kind])}>
                  <Icon size={16} strokeWidth={2.2} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[0.8125rem] font-medium leading-snug text-ink">{toast.message}</p>
                  {toast.description && (
                    <p className="mt-0.5 text-2xs leading-relaxed text-muted">{toast.description}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  aria-label="Dismiss notification"
                  className="-mr-1 -mt-1 rounded-md p-1 text-faint transition-colors hover:bg-line/10 hover:text-ink"
                >
                  <X size={14} />
                </button>
              </motion.div>
            )
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
