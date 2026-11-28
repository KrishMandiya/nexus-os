import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Component } from 'react'

/**
 * Catches render errors so one broken view never blanks the whole app.
 * `resetKey` changes (e.g. navigating to another section) clear the error.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[nexus] view crashed:', error, info?.componentStack)
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="panel max-w-md p-6 text-center">
          <AlertTriangle className="mx-auto text-danger" size={22} />
          <h2 className="mt-3 text-sm font-semibold text-ink">This view ran into a problem</h2>
          <p className="mt-2 text-2xs leading-relaxed text-muted">
            Your data is safe — nothing was lost. Try again, or reload the app if it keeps happening.
          </p>
          <p className="mt-2 break-words font-mono text-[0.625rem] text-faint">{String(this.state.error?.message || '')}</p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border hairline-strong bg-raised px-3 text-[0.8125rem] font-medium text-ink"
            >
              <RotateCcw size={13} /> Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-8 items-center rounded-lg bg-accent px-3 text-[0.8125rem] font-medium text-accent-ink"
            >
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  }
}
