import { Download, Menu, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SECTION_MAP } from '../../lib/nav.js'
import { Button } from '../ui/Button.jsx'
import { Kbd } from '../ui/Display.jsx'
import SyncIndicator from './SyncIndicator.jsx'
import { applyUpdate, useUpdateReady } from '../../lib/pwa.js'

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

export default function TopBar({ sectionId, onQuickAdd, onOpenNav, onNavigate }) {
  const section = SECTION_MAP[sectionId]
  const now = useClock()
  const updateReady = useUpdateReady()

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b hairline bg-app/80 px-3 backdrop-blur-xl sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenNav}
          aria-label="Open navigation"
          className="-ml-1 rounded-lg p-2 text-muted hover:bg-line/10 hover:text-ink lg:hidden"
        >
          <Menu size={18} />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-[0.9375rem] font-semibold tracking-tight text-ink">{section?.label || 'NEXUS OS'}</h1>
          {section?.hint && <p className="hidden truncate text-2xs text-muted sm:block">{section.hint}</p>}
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        {updateReady && (
          <Button variant="subtleAccent" size="xs" onClick={applyUpdate} title="A new version of NEXUS OS is ready">
            <Download size={12} /> <span className="hidden sm:inline">Update ready</span>
          </Button>
        )}
        <SyncIndicator onClick={() => onNavigate('settings', 'sync')} />
        <div className="hidden items-center gap-2 rounded-xl border hairline bg-surface/60 px-3 py-1.5 md:flex">
          <span className="font-mono text-[0.8125rem] font-semibold tabular-nums text-ink">
            {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
          <span className="h-3 w-px bg-line/15" />
          <span className="text-2xs text-muted">{now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
        </div>

        <div className="hidden items-center gap-1.5 text-2xs text-faint xl:flex" aria-hidden="true">
          <Kbd>⌃</Kbd>
          <Kbd>⇧</Kbd>
          <Kbd>A</Kbd>
        </div>

        <Button variant="primary" size="sm" onClick={onQuickAdd} aria-label="Quick add a task">
          <Plus size={14} strokeWidth={2.4} />
          <span className="hidden sm:inline">Quick add</span>
        </Button>
      </div>
    </header>
  )
}
