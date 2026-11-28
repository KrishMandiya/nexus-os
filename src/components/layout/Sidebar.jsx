import { motion } from 'framer-motion'
import { ChevronsLeft, Moon, Plus, Sparkles, Sun } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { SECTIONS } from '../../lib/nav.js'
import { useSettings } from '../../store/SettingsContext.jsx'
import { Kbd } from '../ui/Display.jsx'

const PRIMARY = ['command', 'planner', 'tasks', 'focus']
const GROWTH = ['habits', 'goals', 'analytics']
const MIND = ['vault', 'journal']
const SYSTEM = ['settings']

function NavItem({ section, active, collapsed, onSelect, index }) {
  const Icon = section.icon
  return (
    <button
      type="button"
      onClick={() => onSelect(section.id)}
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
          className={cn(
            'absolute inset-0 rounded-xl border border-accent/22 bg-accent-soft',
          )}
        />
      )}
      <span className={cn('relative z-10 shrink-0 transition-colors', active ? 'text-accent' : 'text-faint group-hover:text-muted')}>
        <Icon size={16} strokeWidth={active ? 2.2 : 1.9} />
      </span>
      {!collapsed && (
        <>
          <span className="relative z-10 flex-1 truncate text-left">{section.label}</span>
          {section.phase > 1 && (
            <span className="relative z-10 rounded border hairline px-1 font-mono text-[0.5625rem] uppercase tracking-wide text-faint opacity-0 transition-opacity group-hover:opacity-100">
              P{section.phase}
            </span>
          )}
          {!collapsed && index < 9 && (
            <span className="relative z-10 hidden text-[0.5625rem] text-faint opacity-0 transition-opacity group-hover:opacity-100 xl:block">
              <Kbd className="h-4 min-w-4 px-1 text-[0.5625rem]">⌃{index + 1}</Kbd>
            </span>
          )}
        </>
      )}
    </button>
  )
}

function NavGroup({ title, ids, ...rest }) {
  return (
    <div className="space-y-0.5">
      {!rest.collapsed && title && (
        <p className="px-2.5 pb-1 pt-3 text-[0.5625rem] font-semibold uppercase tracking-[0.14em] text-faint">
          {title}
        </p>
      )}
      {rest.collapsed && title && <div className="mx-auto my-2 h-px w-5 bg-line/12" />}
      {ids.map((id, i) => {
        const section = SECTIONS.find((s) => s.id === id)
        if (!section) return null
        return <NavItem key={id} section={section} index={i} {...rest} />
      })}
    </div>
  )
}

export default function Sidebar({ active, onSelect, collapsed, onToggleCollapsed, onQuickAdd }) {
  return (
    <motion.aside
      animate={{ width: collapsed ? 68 : 252 }}
      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
      className="relative z-30 flex h-full shrink-0 flex-col border-r hairline bg-surface/40 backdrop-blur-xl"
    >
      <div className={cn('flex h-14 items-center gap-2.5 border-b hairline px-3', collapsed && 'justify-center px-0')}>
        <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink shadow-glow">
          <Sparkles size={16} strokeWidth={2.2} />
        </div>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-[0.8125rem] font-semibold tracking-[0.14em] text-ink">NEXUS OS</p>
            <p className="truncate text-[0.625rem] text-faint">Personal life system</p>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-2.5 py-3 no-scrollbar">
        <NavGroup ids={PRIMARY} active={active} collapsed={collapsed} onSelect={onSelect} />
        <NavGroup title="Growth" ids={GROWTH} active={active} collapsed={collapsed} onSelect={onSelect} />
        <NavGroup title="Mind" ids={MIND} active={active} collapsed={collapsed} onSelect={onSelect} />
        <NavGroup title="System" ids={SYSTEM} active={active} collapsed={collapsed} onSelect={onSelect} />
      </nav>

      <div className={cn('space-y-2 border-t hairline p-2.5', collapsed && 'px-2')}>
        <button
          type="button"
          onClick={onQuickAdd}
          title={collapsed ? 'Quick add (Ctrl+Shift+A)' : undefined}
          className={cn(
            'group flex w-full items-center gap-2.5 rounded-xl border border-accent/25 bg-accent-soft px-2.5 py-2 text-[0.8125rem] font-medium text-accent transition-colors hover:bg-accent/20',
            collapsed && 'justify-center px-0',
          )}
        >
          <Plus size={16} strokeWidth={2.3} className="shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">Quick add</span>
              <Kbd className="border-accent/25 bg-accent/10 text-accent">⇧⌃A</Kbd>
            </>
          )}
        </button>
        <div className={cn('flex items-center gap-1', collapsed && 'flex-col')}>
          <ThemeToggle collapsed={collapsed} />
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
        </div>
      </div>
    </motion.aside>
  )
}

function ThemeToggle({ collapsed }) {
  const { settings, setSetting, dark } = useSettings()
  const next = dark ? 'light' : 'dark'
  const Icon = dark ? Sun : Moon
  return (
    <button
      type="button"
      onClick={() => setSetting('theme', next)}
      title={collapsed ? `Switch to ${next} theme` : `${next === 'light' ? 'Light' : 'Dark'} theme`}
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
