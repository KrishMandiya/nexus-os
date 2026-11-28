import { AlertTriangle, Cloud, CloudOff, HardDrive, RefreshCw } from 'lucide-react'
import { cn } from '../../lib/utils.js'
import { useWorkspace } from '../../store/WorkspaceContext.jsx'

export function describeSync(status) {
  switch (status.state) {
    case 'local':
      return { label: 'This device only', detail: 'Cloud sync is not configured. Data stays in this browser.', icon: HardDrive, tone: 'muted' }
    case 'standby':
      return { label: 'Synced by another tab', detail: 'Another open NEXUS OS tab is handling sync for this account.', icon: Cloud, tone: 'muted' }
    case 'offline':
      return {
        label: status.pending ? `Offline · ${status.pending} waiting` : 'Offline',
        detail: 'Changes are saved on this device and upload automatically when you reconnect.',
        icon: CloudOff,
        tone: 'warn',
      }
    case 'error':
      return { label: 'Sync problem', detail: status.error || 'Some changes could not be uploaded yet.', icon: AlertTriangle, tone: 'danger' }
    case 'syncing':
      return { label: status.pending ? `Syncing ${status.pending}` : 'Syncing', detail: 'Uploading and downloading changes.', icon: RefreshCw, tone: 'accent', spin: true }
    case 'synced':
      return {
        label: status.failed ? `${status.failed} not synced` : 'Synced',
        detail: status.failed ? 'Some records were rejected by the server. See Settings → Sync.' : 'All changes are saved in the cloud.',
        icon: status.failed ? AlertTriangle : Cloud,
        tone: status.failed ? 'danger' : 'ok',
      }
    default:
      return { label: 'Starting sync', detail: '', icon: RefreshCw, tone: 'muted', spin: true }
  }
}

const TONES = {
  muted: 'text-faint',
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
  accent: 'text-accent',
}

export default function SyncIndicator({ onClick }) {
  const { status } = useWorkspace()
  const d = describeSync(status)
  const Icon = d.icon
  return (
    <button
      type="button"
      onClick={onClick}
      title={d.detail}
      aria-label={`Sync status: ${d.label}. ${d.detail}`}
      className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-2xs font-medium text-muted transition-colors hover:bg-line/[0.07] hover:text-ink"
    >
      <Icon size={14} className={cn(TONES[d.tone], d.spin && 'animate-spin [animation-duration:2s]')} />
      <span className="hidden sm:inline">{d.label}</span>
    </button>
  )
}
