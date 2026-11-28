import { AnimatePresence, motion } from 'framer-motion'
import { ChevronsLeft, Moon, Plus, Sparkles, Sun, X } from 'lucide-react'
import { useEffect } from 'react'
import { cn } from '../../lib/utils.js'
import { SECTIONS, shortcutIndex } from '../../lib/nav.js'
import { hrefFor } from '../../lib/router.js'
import { useSettings } from '../../store/SettingsContext.jsx'
import { Kbd } from '../ui/Display.jsx'

const GROUPS = [
  { id: 'primary', title: null },
  { id: 'growth', title: 'Growth' },
  { id: 'mind', title: 'Mind' },
  { id: 'system', title: 'System' },
]

function NavItem({ section, active, collapsed, onSelect }) {
  const Icon = section.icon
  const shortcut = shortcutIndex(section.id)
  return (
    <a
      href={hrefFor(section.id)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        onSelect(section.id)
      }}
      title={collapsed ? section.label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex w-full items-center gap-2.5 rounded-xl py-[0.4375rem] text-[0.8125rem] font-medium transition-colors duration-150',
        collapsed ? 'justify-center px-0' : 'px-2.5',
        active ? 'text-ink' : 'text-muted hover:bg-line/[0.06] hover:text-ink',
      )}
    >
      {active && (
        <motion.span
          layoutId="nav-active"
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0 rounded-xl border border-accent/22 bg-accent-soft"
        />
      )}
      <span className={cn('relative z-10 shrink-0 transition-colors', active ? 'text-accent' : 'text-faint group-hover:text-muted')}>
        <Icon size={16} strokeWidth={active ? 2.2 : 1.9} />
      </span>
      {!collapsed && (
        <>
          <span className="relative z-10 flex-1 truncate text-left">{section.label}</span>
          {shortcut && (
            <span className="relative z-10 hidden opacity-0 transition-opacity group-hover:opacity-100 lg:block">
              <Kbd className="h-4 min-w-4 px-1 text-[0.5625rem]">⌃{shortcut}</Kbd>
            </span>
          )}
        </>
      )}
    </a>
  )
}

function NavContent({ active, collapsed, onSelect, onQuickAdd, onToggleCollapsed, onClose, mobile }) {
  return (
    <>
      <div className={cn('flex h-14 shrink-0 items-center gap-2.5 border-b hairline px-3', collapsed && 'justify-center px-0')}>
        <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink shadow-glow">
          <Sparkles size={16} strokeWidth={2.2} />
        </div>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.8125rem] font-semibold tracking-[0.14em] text-ink">NEXUS OS</p>
            <p className="truncate text-[0.625rem] text-faint">Personal life system</p>
          </div>
        )}
        {mobile && (
          <button type="button" onClick={onClose} aria-label="Close navigation" className="rounded-lg p-2 text-faint hover:bg-line/10 hover:text-ink">
            <X size={16} />
          </button>
        )}
      </div>

      <nav aria-label="Sections" className="flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-2.5 py-3 no-scrollbar">
        {GROUPS.map((g) => (
          <div key={g.id} className="space-y-0.5">
            {!collapsed && g.title && (
              <p className="px-2.5 pb-1 pt-3 text-[0.5625rem] font-semibold uppercase tracking-[0.14em] text-faint">{g.title}</p>
            )}
            {collapsed && g.title && <div className="mx-auto my-2 h-px w-5 bg-line/12" />}
            {SECTIONS.filter((s) => s.group === g.id).map((s) => (
              <NavItem key={s.id} section={s} active={active === s.id} collapsed={collapsed} onSelect={onSelect} />
            ))}
          </div>
        ))}
      </nav>

      <div className={cn('space-y-2 border-t hairline p-2.5', collapsed && 'px-2')}>
        <button
          type="button"
          onClick={onQuickAdd}
          title={collapsed ? 'Quick add (Ctrl+Shift+A)' : undefined}
          aria-label="Quick add a task"
          className={cn(
            'group flex w-full items-center gap-2.5 rounded-xl border border-accent/25 bg-accent-soft px-2.5 py-2 text-[0.8125rem] font-medium text-accent transition-colors hover:bg-accent/20',
            collapsed && 'justify-center px-0',
          )}
        >
          <Plus size={16} strokeWidth={2.3} className="shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">Quick add</span>
              <Kbd className="hidden border-accent/25 bg-accent/10 text-accent lg:inline-flex">⇧⌃A</Kbd>
            </>
          )}
        </button>
        <div className={cn('flex items-center gap-1', collapsed && 'flex-col')}>
          <ThemeToggle collapsed={collapsed} />
          {!mobile && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={cn(
                'flex h-8 flex-1 items-center justify-center gap-2 rounded-lg border hairline text-2xs text-muted transition-colors hover:bg-line/[0.07] hover:text-ink',
                collapsed ? 'w-full' : 'px-2.5',
              )}
            >
              <ChevronsLeft size={14} className={cn('transition-transform duration-300', collapsed && 'rotate-180')} />
              {!collapsed && <span>Collapse</span>}
            </button>
          )}
        </div>
      </div>
    </>
  )
}

export default function Sidebar({ active, onSelect, collapsed, onToggleCollapsed, onQuickAdd, mobileOpen, onMobileClose }) {
  useEffect(() => {
    if (!mobileOpen) return undefined
    const onKey = (e) => e.key === 'Escape' && onMobileClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileOpen, onMobileClose])

  return (
    <>
      {/* Desktop */}
      <motion.aside
        animate={{ width: collapsed ? 68 : 252 }}
        transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-30 hidden h-full shrink-0 flex-col border-r hairline bg-surface/40 backdrop-blur-xl lg:flex"
      >
        <NavContent active={active} collapsed={collapsed} onSelect={onSelect} onQuickAdd={onQuickAdd} onToggleCollapsed={onToggleCollapsed} />
      </motion.aside>

      {/* Mobile / tablet drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              key="nav-backdrop"
              className="fixed inset-0 z-[70] bg-sunken/60 backdrop-blur-[2px] lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onMobileClose}
              aria-hidden="true"
            />
            <motion.aside
              key="nav-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Navigation"
              className="fixed inset-y-0 left-0 z-[71] flex w-[min(17rem,85vw)] flex-col border-r hairline bg-surface shadow-pop lg:hidden"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <NavContent active={active} collapsed={false} onSelect={onSelect} onQuickAdd={onQuickAdd} onClose={onMobileClose} mobile />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}

function ThemeToggle({ collapsed }) {
  const { setSetting, dark } = useSettings()
  const next = dark ? 'light' : 'dark'
  const Icon = dark ? Sun : Moon
  return (
    <button
      type="button"
      onClick={() => setSetting('theme', next)}
      title={`Switch to ${next} theme`}
      aria-label={`Switch to ${next} theme`}
      className={cn(
        'flex h-8 items-center justify-center rounded-lg border hairline text-muted transition-colors hover:bg-line/[0.07] hover:text-ink',
        collapsed ? 'w-full' : 'w-8 shrink-0',
      )}
    >
      <Icon size={14} />
    </button>
  )
}
