import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useState } from 'react'
import Sidebar from './components/layout/Sidebar.jsx'
import TopBar from './components/layout/TopBar.jsx'
import QuickAdd from './components/layout/QuickAdd.jsx'
import CommandCenter from './sections/CommandCenter.jsx'
import Planner from './sections/Planner.jsx'
import Tasks from './sections/Tasks.jsx'
import Focus from './sections/Focus.jsx'
import SettingsSection from './sections/Settings.jsx'
import PhasePlaceholder from './sections/PhasePlaceholder.jsx'
import Onboarding from './components/onboarding/Onboarding.jsx'
import { TaskDrawerProvider } from './components/tasks/TaskDrawer.jsx'
import { useSettings } from './store/SettingsContext.jsx'
import { SECTION_MAP, SECTIONS } from './lib/nav.js'

const CURRENT_PHASE = 2

const ROUTES = {
  command: CommandCenter,
  planner: Planner,
  tasks: Tasks,
  focus: Focus,
  settings: SettingsSection,
}

export default function App() {
  const { settings, setSetting, ready } = useSettings()
  const [section, setSection] = useState(() => window.localStorage.getItem('nexus.section') || 'command')
  const [quickAddOpen, setQuickAddOpen] = useState(false)

  useEffect(() => {
    if (!SECTION_MAP[section]) setSection('command')
    else window.localStorage.setItem('nexus.section', section)
  }, [section])

  const openQuickAdd = useCallback(() => setQuickAddOpen(true), [])

  useEffect(() => {
    const onKeyDown = (e) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod || e.altKey || e.repeat) return
      const target = e.target
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      if (typing) return
      if (e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        e.preventDefault()
        setQuickAddOpen((v) => !v)
        return
      }
      if (!e.shiftKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1
        const targetSection = SECTIONS[idx]
        if (targetSection) {
          e.preventDefault()
          setSection(targetSection.id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-line/20 border-t-accent" />
          <p className="text-2xs text-faint">Opening your local database…</p>
        </div>
      </div>
    )
  }

  if (!settings.onboarded) {
    return <Onboarding onComplete={() => setSection('command')} />
  }

  const Active = ROUTES[section]

  return (
    <TaskDrawerProvider navigate={setSection}>
      <div className="relative flex h-full w-full overflow-hidden bg-app">
      <div className="pointer-events-none fixed inset-0 hero-gradient noise opacity-70" aria-hidden="true" />

      <Sidebar
        active={section}
        onSelect={setSection}
        collapsed={Boolean(settings.sidebarCollapsed)}
        onToggleCollapsed={() => setSetting('sidebarCollapsed', !settings.sidebarCollapsed)}
        onQuickAdd={openQuickAdd}
      />

      <div className="relative z-10 flex h-full min-w-0 flex-1 flex-col">
        <TopBar sectionId={section} onQuickAdd={openQuickAdd} />

        <main className="relative flex-1 overflow-y-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="h-full"
            >
              {Active ? (
                <Active onNavigate={setSection} onQuickAdd={openQuickAdd} />
              ) : (
                <PhasePlaceholder
                  section={SECTION_MAP[section]}
                  currentPhase={CURRENT_PHASE}
                  onNavigate={setSection}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <AnimatePresence>{quickAddOpen && <QuickAdd open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />}</AnimatePresence>
      </div>
    </TaskDrawerProvider>
  )
}
