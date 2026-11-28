import { AnimatePresence, motion } from 'framer-motion'
import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import Sidebar from './components/layout/Sidebar.jsx'
import TopBar from './components/layout/TopBar.jsx'
import QuickAdd from './components/layout/QuickAdd.jsx'
import Onboarding from './components/onboarding/Onboarding.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { TaskDrawerProvider } from './components/tasks/TaskDrawer.jsx'
import { useSettings } from './store/SettingsContext.jsx'
import { useToast } from './store/ToastContext.jsx'
import { SECTIONS } from './lib/nav.js'
import { useRoute } from './lib/router.js'
import { configureFocus, onFocusError, onPhaseEnd } from './lib/focus.js'
import { useHabitReminders } from './lib/reminders.js'

const ROUTES = {
  command: lazy(() => import('./sections/CommandCenter.jsx')),
  planner: lazy(() => import('./sections/Planner.jsx')),
  tasks: lazy(() => import('./sections/Tasks.jsx')),
  focus: lazy(() => import('./sections/Focus.jsx')),
  habits: lazy(() => import('./sections/Habits.jsx')),
  goals: lazy(() => import('./sections/Goals.jsx')),
  analytics: lazy(() => import('./sections/Analytics.jsx')),
  vault: lazy(() => import('./sections/Vault.jsx')),
  journal: lazy(() => import('./sections/Journal.jsx')),
  settings: lazy(() => import('./sections/Settings.jsx')),
}

function SectionSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-3 p-4 sm:p-5" aria-busy="true" aria-label="Loading">
      <div className="skeleton h-10 w-full rounded-xl" />
      <div className="skeleton h-64 w-full rounded-2xl" />
    </div>
  )
}

export default function App() {
  const { settings, setSetting } = useSettings()
  const toast = useToast()
  const { section, param, go } = useRoute()
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  const openQuickAdd = useCallback(() => setQuickAddOpen(true), [])
  const navigateTo = useCallback(
    (id, p = null) => {
      setMobileNavOpen(false)
      go(id, p)
    },
    [go],
  )

  // Timer settings are account-wide; keep the engine in step with them.
  useEffect(() => {
    configureFocus({
      pomodoroMin: settings.pomodoroMin,
      shortBreakMin: settings.shortBreakMin,
      longBreakMin: settings.longBreakMin,
      longBreakEvery: settings.longBreakEvery,
      autoStartBreaks: settings.autoStartBreaks,
      focusNotifications: settings.focusNotifications,
    })
  }, [settings.pomodoroMin, settings.shortBreakMin, settings.longBreakMin, settings.longBreakEvery, settings.autoStartBreaks, settings.focusNotifications])

  // Timer feedback is global so a session ending while you are in another section is not missed.
  useEffect(
    () =>
      onPhaseEnd(({ phase, recovered }) => {
        if (phase === 'focus') {
          toast.success(recovered ? 'Focus session recorded' : 'Focus session complete', {
            description: recovered
              ? 'It finished while NEXUS was closed — the time was saved to your history.'
              : settings.autoStartBreaks
                ? 'Break is starting. Step away from the screen.'
                : 'Start your break from the Focus Room when you are ready.',
          })
        } else if (!recovered) {
          toast.info('Break over', { description: 'Ready for the next focus session?' })
        }
      }),
    [toast, settings.autoStartBreaks],
  )
  useEffect(() => onFocusError((message) => toast.error(message)), [toast])

  useEffect(() => {
    const onConflict = (e) => {
      toast.info('Edited on another device', {
        description: 'A newer version replaced a change made here. Your version was kept — restore it from Settings → Sync.',
        timeout: 7000,
      })
      return e
    }
    window.addEventListener('nexus:sync-conflict', onConflict)
    return () => window.removeEventListener('nexus:sync-conflict', onConflict)
  }, [toast])

  useHabitReminders(settings.habitRemindersEnabled, settings.weekStartsMonday !== false)

  useEffect(() => {
    const onKeyDown = (e) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod || e.altKey || e.repeat) return
      const target = e.target
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      if (e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        e.preventDefault()
        setQuickAddOpen((v) => !v)
        return
      }
      if (typing) return
      if (!e.shiftKey && /^[1-9]$/.test(e.key)) {
        const targetSection = SECTIONS[Number(e.key) - 1]
        if (targetSection) {
          e.preventDefault()
          navigateTo(targetSection.id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigateTo])

  if (!settings.onboarded) return <Onboarding onComplete={() => navigateTo('command')} />

  const Active = ROUTES[section]

  return (
    <TaskDrawerProvider navigate={navigateTo}>
      <div className="relative flex h-full w-full overflow-hidden bg-app">
        <div className="pointer-events-none fixed inset-0 hero-gradient noise opacity-70" aria-hidden="true" />
        <a href="#main" className="skip-link">
          Skip to content
        </a>

        <Sidebar
          active={section}
          onSelect={navigateTo}
          collapsed={Boolean(settings.sidebarCollapsed)}
          onToggleCollapsed={() => setSetting('sidebarCollapsed', !settings.sidebarCollapsed)}
          onQuickAdd={() => {
            setMobileNavOpen(false)
            openQuickAdd()
          }}
          mobileOpen={mobileNavOpen}
          onMobileClose={() => setMobileNavOpen(false)}
        />

        <div className="relative z-10 flex h-full min-w-0 flex-1 flex-col">
          <TopBar sectionId={section} onQuickAdd={openQuickAdd} onOpenNav={() => setMobileNavOpen(true)} onNavigate={navigateTo} />

          <main id="main" tabIndex={-1} className="relative flex-1 overflow-y-auto focus:outline-none">
            <AnimatePresence mode="wait">
              <motion.div
                key={section}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="h-full"
              >
                <ErrorBoundary resetKey={`${section}/${param}`}>
                  <Suspense fallback={<SectionSkeleton />}>
                    <Active param={param} onNavigate={navigateTo} onQuickAdd={openQuickAdd} />
                  </Suspense>
                </ErrorBoundary>
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        <AnimatePresence>{quickAddOpen && <QuickAdd open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />}</AnimatePresence>
      </div>
    </TaskDrawerProvider>
  )
}
