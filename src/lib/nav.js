import {
  CalendarDays,
  CheckSquare,
  LayoutDashboard,
  LineChart,
  NotebookPen,
  Repeat2,
  Settings,
  Target,
  Timer,
  Vault,
} from 'lucide-react'

/** Every section of NEXUS OS, in sidebar and Ctrl+1..9 shortcut order. */
export const SECTIONS = [
  { id: 'command', label: 'Command Center', icon: LayoutDashboard, hint: 'Your day at a glance', group: 'primary' },
  { id: 'planner', label: 'Daily Planner', icon: CalendarDays, hint: 'Schedule and time blocks', group: 'primary' },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare, hint: 'Everything you need to do', group: 'primary' },
  { id: 'focus', label: 'Focus Room', icon: Timer, hint: 'Pomodoro and deep work', group: 'primary' },
  { id: 'habits', label: 'Habits', icon: Repeat2, hint: 'Streaks and consistency', group: 'growth' },
  { id: 'goals', label: 'Goals & Missions', icon: Target, hint: 'Long-term direction', group: 'growth' },
  { id: 'analytics', label: 'Life Analytics', icon: LineChart, hint: 'Patterns from your real activity', group: 'growth' },
  { id: 'vault', label: 'Knowledge Vault', icon: Vault, hint: 'Notes and second brain', group: 'mind' },
  { id: 'journal', label: 'Journal', icon: NotebookPen, hint: 'Daily reflection', group: 'mind' },
  { id: 'settings', label: 'Settings', icon: Settings, hint: 'Preferences, account and data', group: 'system' },
]

export const SECTION_MAP = Object.fromEntries(SECTIONS.map((s) => [s.id, s]))

/** Ctrl/⌘ + number shortcut index (1-based) for a section, or null beyond 9. */
export function shortcutIndex(id) {
  const i = SECTIONS.findIndex((s) => s.id === id)
  return i >= 0 && i < 9 ? i + 1 : null
}
