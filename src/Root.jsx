import { AlertTriangle, CloudDownload } from 'lucide-react'
import App from './App.jsx'
import AuthScreen from './components/auth/AuthScreen.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { Button } from './components/ui/Button.jsx'
import { useAuth } from './store/AuthContext.jsx'
import { SettingsProvider } from './store/SettingsContext.jsx'
import { WorkspaceProvider, useWorkspace } from './store/WorkspaceContext.jsx'

export function Splash({ message, icon: Icon }) {
  return (
    <div className="flex h-full items-center justify-center bg-app p-6">
      <div className="flex flex-col items-center gap-3 text-center">
        {Icon ? (
          <Icon size={22} className="animate-pulse text-accent" />
        ) : (
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-line/20 border-t-accent" />
        )}
        <p className="text-2xs text-faint">{message}</p>
      </div>
    </div>
  )
}

function WorkspaceGate() {
  const { phase, error } = useWorkspace()
  if (phase === 'opening') return <Splash message="Opening your data…" />
  if (phase === 'first-sync') return <Splash icon={CloudDownload} message="Downloading your data to this device…" />
  if (phase === 'error') {
    return (
      <div className="flex h-full items-center justify-center bg-app p-6">
        <div className="panel max-w-md p-6 text-center">
          <AlertTriangle className="mx-auto text-danger" size={22} />
          <h1 className="mt-3 text-sm font-semibold text-ink">The local database could not be opened</h1>
          <p className="mt-2 text-2xs leading-relaxed text-muted">
            {error?.name === 'VersionError'
              ? 'This device has data from a newer version of NEXUS OS. Reload after updating.'
              : 'Your browser may be blocking storage for this site (private browsing, or site data disabled). Allow site data and reload.'}
          </p>
          <Button variant="primary" size="sm" className="mt-4" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      </div>
    )
  }
  return (
    <SettingsProvider>
      <App />
    </SettingsProvider>
  )
}

export default function Root() {
  const { status, accountId } = useAuth()
  if (status === 'loading') return <Splash message="Checking your session…" />
  if (status === 'signedOut') return <AuthScreen />
  return (
    <ErrorBoundary>
      <WorkspaceProvider key={accountId || 'local'} accountId={accountId}>
        <WorkspaceGate />
      </WorkspaceProvider>
    </ErrorBoundary>
  )
}
