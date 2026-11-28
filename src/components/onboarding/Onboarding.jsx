import { motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check, Monitor, Moon, Palette, Sparkles, Sun } from 'lucide-react'
import { useState } from 'react'
import { cn, hexToRgbTriplet, rgbTripletToHex } from '../../lib/utils.js'
import { useSettings } from '../../store/SettingsContext.jsx'
import { useAuth } from '../../store/AuthContext.jsx'
import { Button } from '../ui/Button.jsx'
import { Field, Input } from '../ui/Field.jsx'

const ACCENTS = [
  { name: 'Indigo', hex: '#6366f1' },
  { name: 'Violet', hex: '#8b5cf6' },
  { name: 'Azure', hex: '#3b82f6' },
  { name: 'Cyan', hex: '#06b6d4' },
  { name: 'Emerald', hex: '#10b981' },
  { name: 'Amber', hex: '#f59e0b' },
  { name: 'Rose', hex: '#f43f5e' },
  { name: 'Graphite', hex: '#94a3b8' },
]

const STEPS = ['Welcome', 'Profile', 'Appearance', 'Your day']

export default function Onboarding({ onComplete }) {
  const { settings, update } = useSettings()
  const { user, firebaseEnabled } = useAuth()
  const [step, setStep] = useState(0)
  const [name, setName] = useState(settings.userName || user?.displayName || '')
  const [theme, setTheme] = useState(settings.theme === 'system' ? 'dark' : settings.theme)
  const [accentHex, setAccentHex] = useState(rgbTripletToHex(settings.accent))
  const [workStart, setWorkStart] = useState(settings.workStart)
  const [workEnd, setWorkEnd] = useState(settings.workEnd)
  const [focusTarget, setFocusTarget] = useState(String(settings.dailyFocusTargetMin))
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const finish = async () => {
    if (!workStart || !workEnd || workEnd <= workStart) {
      setError('Work should end after it starts.')
      return
    }
    const target = Math.round(Number(focusTarget))
    if (!Number.isFinite(target) || target < 0 || target > 960) {
      setError('The focus target must be between 0 and 960 minutes.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await update({
        userName: name.trim(),
        theme,
        accent: hexToRgbTriplet(accentHex) || settings.accent,
        workStart,
        workEnd,
        dailyFocusTargetMin: target,
        onboarded: true,
      })
      onComplete?.()
    } catch (err) {
      setError(err?.message || 'Could not save your preferences.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex h-full w-full items-start justify-center overflow-y-auto bg-app p-4 sm:items-center sm:p-6">
      <div className="pointer-events-none absolute inset-0 hero-gradient noise" aria-hidden="true" />

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="panel relative w-full max-w-lg overflow-hidden shadow-pop"
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/70 to-transparent" />

        <div className="flex items-center gap-2 border-b hairline px-6 py-4">
          {STEPS.map((label, i) => (
            <div key={label} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[0.5625rem] font-semibold transition-colors',
                  i < step
                    ? 'border-accent bg-accent text-accent-ink'
                    : i === step
                      ? 'border-accent/50 bg-accent-soft text-accent'
                      : 'hairline-strong text-faint',
                )}
              >
                {i < step ? <Check size={11} strokeWidth={3} /> : i + 1}
              </span>
              <span className={cn('hidden text-2xs font-medium sm:block', i === step ? 'text-ink' : 'text-faint')}>{label}</span>
              {i < STEPS.length - 1 && <span className="h-px flex-1 bg-line/12" />}
            </div>
          ))}
        </div>

        <div className="min-h-[19rem] px-6 py-6">
          {step === 0 && (
            <div className="space-y-4">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-accent-ink shadow-glow">
                <Sparkles size={20} strokeWidth={2.1} />
              </span>
              <div className="space-y-2">
                <h2 className="text-xl font-semibold tracking-tight text-ink">Welcome to NEXUS OS</h2>
                <p className="text-[0.8125rem] leading-relaxed text-muted">
                  {firebaseEnabled
                    ? 'A personal life operating system. Everything works offline on this device and syncs privately to your account, so the same data is on your laptop and your phone.'
                    : 'A personal life operating system that runs entirely in this browser. Cloud sync is not configured, so your data stays on this device.'}
                </p>
              </div>
              <ul className="space-y-2 rounded-xl border hairline bg-sunken/50 p-4">
                {[
                  'Tasks, planning, focus sessions and habits',
                  'Goals with milestones and a private journal',
                  'Honest analytics built only from your real activity',
                  'A knowledge vault and full JSON backup and restore',
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5 text-2xs text-muted">
                    <Check size={13} className="mt-0.5 shrink-0 text-accent" strokeWidth={2.6} />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">What should NEXUS call you?</h2>
                <p className="mt-1 text-2xs text-muted">Used for your greeting. You can change it later in Settings.</p>
              </div>
              <Field label="Your name" htmlFor="ob-name">
                <Input
                  id="ob-name"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Alex"
                  maxLength={40}
                  onKeyDown={(e) => e.key === 'Enter' && setStep(2)}
                  autoComplete="given-name"
                />
              </Field>
              <div className="rounded-xl border hairline bg-sunken/50 p-3.5">
                <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">Preview</p>
                <p className="mt-1.5 text-sm text-ink">
                  Good evening{name.trim() ? `, ${name.trim()}` : ''} — here is your day.
                </p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">Make it yours</h2>
                <p className="mt-1 text-2xs text-muted">Theme and accent colour are applied instantly and saved for this device.</p>
              </div>

              <Field label="Theme">
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'dark', label: 'Dark', icon: Moon },
                    { id: 'light', label: 'Light', icon: Sun },
                    { id: 'system', label: 'System', icon: Monitor },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTheme(opt.id)}
                      className={cn(
                        'flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-2xs font-medium transition-colors',
                        theme === opt.id
                          ? 'border-accent/50 bg-accent-soft text-accent'
                          : 'hairline bg-sunken/50 text-muted hover:text-ink',
                      )}
                    >
                      <opt.icon size={16} />
                      {opt.label}
                    </button>
                  ))}
                </div>
              </Field>

              <Field label="Accent colour">
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENTS.map((a) => (
                    <button
                      key={a.hex}
                      type="button"
                      title={a.name}
                      aria-label={a.name}
                      onClick={() => setAccentHex(a.hex)}
                      className={cn(
                        'flex h-8 w-8 items-center justify-center rounded-xl border-2 transition-transform hover:scale-105',
                        accentHex.toLowerCase() === a.hex ? 'border-ink/70' : 'border-transparent',
                      )}
                      style={{ background: a.hex }}
                    >
                      {accentHex.toLowerCase() === a.hex && <Check size={14} className="text-white" strokeWidth={3} />}
                    </button>
                  ))}
                  <label className="flex h-8 cursor-pointer items-center gap-2 rounded-xl border hairline px-2.5 text-2xs text-muted">
                    <Palette size={13} />
                    <input
                      type="color"
                      value={accentHex}
                      onChange={(e) => setAccentHex(e.target.value)}
                      className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                      aria-label="Custom accent colour"
                    />
                  </label>
                </div>
              </Field>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">Shape your day</h2>
                <p className="mt-1 text-2xs text-muted">
                  The planner schedules work inside these hours, and the focus target feeds your daily score. Both can be changed later.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Work starts" htmlFor="ob-start">
                  <Input id="ob-start" type="time" value={workStart} onChange={(e) => setWorkStart(e.target.value)} />
                </Field>
                <Field label="Work ends" htmlFor="ob-end">
                  <Input id="ob-end" type="time" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} />
                </Field>
              </div>
              <Field label="Daily focus target (minutes)" htmlFor="ob-focus" hint="0 turns the target off.">
                <Input id="ob-focus" type="number" inputMode="numeric" min="0" max="960" step="15" value={focusTarget} onChange={(e) => setFocusTarget(e.target.value)} />
              </Field>
              {error && <p role="alert" className="text-2xs font-medium text-danger">{error}</p>}
              <p className="rounded-xl border hairline bg-sunken/50 p-3 text-2xs leading-relaxed text-muted">
                You start with a clean slate — every number in NEXUS OS comes from your own activity.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t hairline bg-sunken/40 px-6 py-3.5">
          <Button variant="ghost" size="sm" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
            <ArrowLeft size={14} />
            Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button variant="primary" size="sm" onClick={() => setStep((s) => s + 1)}>
              Continue
              <ArrowRight size={14} />
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={finish} disabled={busy}>
              {busy ? 'Preparing…' : 'Enter NEXUS OS'}
              <ArrowRight size={14} />
            </Button>
          )}
        </div>
      </motion.div>
    </div>
  )
}

