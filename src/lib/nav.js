import {
  BarChart3,
  CalendarDays,
  CheckSquare,
  LayoutDashboard,
  NotebookPen,
  Settings,
  Target,
  Timer,
  Vault,
} from 'lucide-react'

/**
 * Every section of NEXUS OS. `phase` records when a section becomes functional;
 * sections that are not built yet render an honest "not yet available" state
 * instead of fake content.
 */
export const SECTIONS = [
  { id: 'command', label: 'Command Center', icon: LayoutDashboard, phase: 1, hint: 'Your day at a glance' },
  { id: 'planner', label: 'Daily Planner', icon: CalendarDays, phase: 2, hint: 'Schedule and time blocks' },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare, phase: 1, hint: 'Everything you need to do' },
  { id: 'focus', label: 'Focus Room', icon: Timer, phase: 2, hint: 'Pomodoro and deep work' },
  { id: 'habits', label: 'Habits', icon: BarChart3, phase: 3, hint: 'Streaks and consistency' },
  { id: 'goals', label: 'Goals & Missions', icon: Target, phase: 3, hint: 'Long-term direction' },
  { id: 'analytics', label: 'Life Analytics', icon: BarChart3, phase: 4, hint: 'Reality check and insights' },
  { id: 'vault', label: 'Knowledge Vault', icon: Vault, phase: 5, hint: 'Notes and second brain' },
  { id: 'journal', label: 'Journal', icon: NotebookPen, phase: 5, hint: 'Daily reflection' },
  { id: 'settings', label: 'Settings', icon: Settings, phase: 1, hint: 'Theme, targets and data' },
]

export const SECTION_MAP = Object.fromEntries(SECTIONS.map((s) => [s.id, s]))

export const SHORTCUT_LABELS = [
  { keys: 'Ctrl K', label: 'Command palette' },
  { keys: 'Ctrl Shift A', label: 'Quick add' },
  { keys: 'Ctrl 1..9', label: 'Jump to section' },
]
