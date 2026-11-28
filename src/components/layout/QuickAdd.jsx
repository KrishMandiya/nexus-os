import { motion } from 'framer-motion'
import { ArrowRight, Calendar, Clock3, Flag, Hash, Sparkles, Timer } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { describeParsed, parseQuickInput } from '../../lib/quickParse.js'
import { addTask } from '../../lib/db.js'
import { useToast } from '../../store/ToastContext.jsx'
import { Badge, Kbd } from '../ui/Display.jsx'

const EXAMPLES = [
  'Draft quarterly report !high #Work friday ~90m',
  'Call the dentist tomorrow at 10:30',
  'Read 20 pages tonight #Reading ~30m',
]

export default function QuickAdd({ open, onClose }) {
  const [value, setValue] = useState('')
  const [exampleIdx, setExampleIdx] = useState(0)
  const [error, setError] = useState(null)
  const inputRef = useRef(null)
  const toast = useToast()

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return undefined
    const onClose = () => onCloseRef.current?.()
    setValue('')
    setError(null)
    const previouslyFocused = document.activeElement
    const t = setTimeout(() => inputRef.current?.focus(), 50)
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      clearTimeout(t)
      document.removeEventListener('keydown', onKey, true)
      if (previouslyFocused instanceof HTMLElement) previouslyFocused.focus?.()
    }
  }, [open])

  const parsed = useMemo(() => parseQuickInput(value), [value])
  const hints = useMemo(() => describeParsed(parsed), [parsed])

  if (!open) return null

  const submit = async (e) => {
    e?.preventDefault()
    if (!parsed.title.trim()) {
      setError('Type something to capture first.')
      return
    }
    try {
      await addTask({ ...parsed, title: parsed.title })
      toast.success('Task captured', { description: parsed.title })
      setValue('')
      setError(null)
      onClose?.()
    } catch (err) {
      setError(err.message || 'Could not save the task.')
    }
  }

  return (
    <motion.div
      className="fixed inset-0 z-[95] flex items-start justify-center p-4 pt-[14vh]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="fixed inset-0 bg-sunken/72 backdrop-blur-[3px]" onClick={onClose} aria-hidden="true" />
      <motion.div
        initial={{ opacity: 0, y: -10, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        role="dialog"
        aria-modal="true"
        aria-label="Quick add"
        className="panel relative w-full max-w-xl overflow-hidden shadow-pop"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/60 to-transparent" />
        <form onSubmit={submit} className="p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Sparkles size={15} strokeWidth={2.2} />
            </span>
            <input
              ref={inputRef}
              data-autofocus
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setError(null)
              }}
              placeholder="Capture a task…  !high  #Work  tomorrow  ~45m"
              aria-label="Quick add a task"
              className="h-9 flex-1 bg-transparent text-[0.9375rem] text-ink placeholder:text-faint focus:outline-none"
            />
            <Kbd>Esc</Kbd>
          </div>

          {error && <p className="mt-2 pl-11 text-2xs font-medium text-danger">{error}</p>}

          <div className="mt-3 flex min-h-[1.625rem] flex-wrap items-center gap-1.5 pl-11">
            {hints.length === 0 ? (
              <span className="text-2xs text-faint">
                Add <code className="font-mono text-muted">!priority</code>,{' '}
                <code className="font-mono text-muted">#category</code>,{' '}
                <code className="font-mono text-muted">today/fri</code>,{' '}
                <code className="font-mono text-muted">~30m</code>
              </span>
            ) : (
              hints.map((h) => {
                const icon = h.startsWith('#')
                  ? Hash
                  : h.endsWith('m') && /^\d/.test(h)
                    ? Timer
                    : h.startsWith('at ')
                      ? Clock3
                      : h === 'today' || /^\d{4}-/.test(h)
                        ? Calendar
                        : Flag
                return (
                  <Badge key={h} tone={h.startsWith('#') ? 'info' : 'accent'} icon={icon}>
                    {h}
                  </Badge>
                )
              })
            )}
          </div>
        </form>

        <div className="flex items-center justify-between gap-3 border-t hairline bg-sunken/40 px-4 py-2.5">
          <div className="hidden min-w-0 items-center gap-1.5 text-2xs text-faint sm:flex">
            <span className="shrink-0">Try:</span>
            <button
              type="button"
              onClick={() => {
                setValue(EXAMPLES[exampleIdx])
                setExampleIdx((i) => (i + 1) % EXAMPLES.length)
              }}
              title="Click to load another example"
              className="truncate rounded px-1.5 py-0.5 font-mono text-faint transition-colors hover:bg-line/10 hover:text-muted"
            >
              {EXAMPLES[exampleIdx]}
            </button>
          </div>
          <button
            type="button"
            onClick={submit}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-2xs font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            Add task
            <ArrowRight size={13} />
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
