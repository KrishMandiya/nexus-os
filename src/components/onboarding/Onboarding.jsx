import { motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check, Monitor, Moon, Palette, Sparkles, Sun, User } from 'lucide-react'
import { useState } from 'react'
import { db, setSetting } from '../../lib/db.js'
import { loadDemoData } from '../../lib/demo.js'
import { cn, hexToRgbTriplet, rgbTripletToHex } from '../../lib/utils.js'
import { useSettings } from '../../store/SettingsContext.jsx'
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

const STEPS = ['Welcome', 'Profile', 'Appearance', 'Data']

export default function Onboarding({ onComplete }) {
  const { settings, update } = useSettings()
  const [step, setStep] = useState(0)
  const [name, setName] = useState(settings.userName || '')
  const [theme, setTheme] = useState(settings.theme === 'system' ? 'dark' : settings.theme)
  const [accentHex, setAccentHex] = useState(rgbTripletToHex(settings.accent))
  const [demo, setDemo] = useState(false)
  const [busy, setBusy] = useState(false)

  const finish = async () => {
    setBusy(true)
    try {
      if (demo) await loadDemoData()
      await update({
        onboarded: true,
        userName: name.trim(),
        theme,
        accent: hexToRgbTriplet(accentHex) || settings.accent,
        demoDataLoaded: demo,
      })
      await setSetting('onboardedAt', Date.now())
      onComplete?.()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-app p-6">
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
                  A personal life operating system that runs entirely on this computer. No accounts, no cloud, no
                  subscriptions — your data lives in your browser&apos;s local database and never leaves this machine.
                </p>
              </div>
              <ul className="space-y-2 rounded-xl border hairline bg-sunken/50 p-4">
                {[
                  'Tasks, planning, focus sessions and habits',
                  'Goals, XP and a private journal',
                  'Honest analytics built only from your real activity',
                  'Full JSON backup and restore',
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
                <p className="mt-1 text-2xs text-muted">Used only in your local greeting. You can change it later.</p>
              </div>
              <Field label="Your name" htmlFor="ob-name">
                <Input
                  id="ob-name"
                  data-autofocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Alex"
                  maxLength={40}
                  onKeyDown={(e) => e.key === 'Enter' && setStep(2)}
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
                <p className="mt-1 text-2xs text-muted">Theme and accent colour are applied instantly.</p>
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
                <h2 className="text-lg font-semibold tracking-tight text-ink">Start clean or see a demo?</h2>
                <p className="mt-1 text-2xs text-muted">
                  Demo records are clearly tagged and can be removed in one click from Settings.
                </p>
              </div>
              <div className="space-y-2">
                {[
                  {
                    id: false,
                    title: 'Start empty',
                    body: 'A clean database. Every number you see will come from your own activity.',
                    icon: User,
                  },
                  {
                    id: true,
                    title: 'Load demo data',
                    body: 'A week of sample tasks, focus sessions, habits and notes so you can explore the interface. Tagged as demo.',
                    icon: Sparkles,
                  },
                ].map((opt) => (
                  <button
                    key={String(opt.id)}
                    type="button"
                    onClick={() => setDemo(opt.id)}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors',
                      demo === opt.id ? 'border-accent/50 bg-accent-soft' : 'hairline bg-sunken/50 hover:border-line/25',
                    )}
                  >
                    <span className={cn('mt-0.5 shrink-0', demo === opt.id ? 'text-accent' : 'text-faint')}>
                      <opt.icon size={16} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[0.8125rem] font-medium text-ink">{opt.title}</span>
                      <span className="mt-0.5 block text-2xs leading-relaxed text-muted">{opt.body}</span>
                    </span>
                  </button>
                ))}
              </div>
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

export { db }
