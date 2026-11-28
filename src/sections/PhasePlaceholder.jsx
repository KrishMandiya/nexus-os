import { ArrowRight, Hammer } from 'lucide-react'
import { Button } from '../components/ui/Button.jsx'
import { Panel } from '../components/ui/Panel.jsx'
import { Badge } from '../components/ui/Display.jsx'

const PLANS = {
  planner: [
    'Time-blocked day view with drag scheduling',
    'Commitments and fixed events',
    'Rule-based scheduling engine with conflict detection',
    'Recurring tasks and postpone with recalculation',
  ],
  focus: [
    'Pomodoro, custom durations, stopwatch',
    'Sessions that survive navigation and refresh',
    'Task association and daily target',
    'Ambient sound controls and session history',
  ],
  habits: [
    'Daily and weekly habits with categories',
    'Streaks, consistency percentage, heatmap',
    'Positive and negative habit support',
  ],
  goals: [
    'Daily, weekly, monthly, yearly and life goals',
    'Milestones, progress and linked tasks',
    'XP, levels, achievements and celebrations',
  ],
  analytics: [
    'Planned versus completed across time ranges',
    'Focus hours, category distribution, comparisons',
    'Reality Check with honest, data-driven insights',
  ],
  vault: [
    'Markdown notes with categories, tags and search',
    'Pinned notes, bookmarks and quick capture',
  ],
  journal: [
    'Daily reflection prompts and mood tracking',
    'Calendar-based private history',
  ],
}

export default function PhasePlaceholder({ section, currentPhase, onNavigate }) {
  if (!section) return null
  const Icon = section.icon
  const items = PLANS[section.id] || []

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center gap-5 px-6 py-14 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl border hairline bg-surface text-muted shadow-card">
        <Icon size={24} strokeWidth={1.7} />
      </span>

      <div className="space-y-2">
        <div className="flex items-center justify-center gap-2">
          <Badge tone="accent" icon={Hammer}>
            Phase {section.phase}
          </Badge>
          <span className="text-2xs text-faint">currently building phase {currentPhase}</span>
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-ink">{section.label} is not built yet</h2>
        <p className="mx-auto max-w-md text-[0.8125rem] leading-relaxed text-muted">
          Nothing here is faked. This section is scheduled for Phase {section.phase} of the build. When it opens, it will
          work with real data from your local database.
        </p>
      </div>

      {items.length > 0 && (
        <Panel className="w-full max-w-lg p-4 text-left">
          <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Planned for this section</p>
          <ul className="mt-2.5 space-y-2">
            {items.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-2xs leading-relaxed text-muted">
                <span className="mt-[0.35rem] h-1 w-1 shrink-0 rounded-full bg-accent" />
                {item}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Button variant="secondary" size="sm" onClick={() => onNavigate?.('command')}>
        Back to Command Center
        <ArrowRight size={14} />
      </Button>
    </div>
  )
}
