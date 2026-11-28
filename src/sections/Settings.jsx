import { useLiveQuery } from 'dexie-react-hooks'
import {
  Database, Download, Info, Palette, Sparkles, Trash2, Upload, User,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { clearDemoData, db, exportAllData, importAllData } from '../lib/db.js'
import { hexToRgbTriplet, rgbTripletToHex } from '../lib/utils.js'
import { useSettings } from '../store/SettingsContext.jsx'
import { useToast } from '../store/ToastContext.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Badge, EmptyState } from '../components/ui/Display.jsx'
import { Field, Input, Select, Switch } from '../components/ui/Field.jsx'
import { Panel, PanelHeader } from '../components/ui/Panel.jsx'
import { ConfirmDialog } from '../components/ui/Modal.jsx'

const ACCENTS = ['#6366f1', '#8b5cf6', '#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#f43f5e', '#94a3b8']

export default function Settings() {
  const { settings, setSetting, update } = useSettings()
  const toast = useToast()
  const fileRef = useRef(null)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false)

  const counts = useLiveQuery(async () => ({
    tasks: await db.tasks.count(),
    timeBlocks: await db.timeBlocks.count(),
    focusSessions: await db.focusSessions.count(),
    habits: await db.habits.count(),
    notes: await db.notes.count(),
    journal: await db.journal.count(),
    goals: await db.goals.count(),
    demoTasks: await db.tasks.filter((t) => t.demo === true || t.demo === 1).count(),
  }), [])

  const accentHex = rgbTripletToHex(settings.accent)

  const doExport = async () => {
    setBusy(true)
    try {
      const payload = await exportAllData()
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `nexus-os-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('Backup downloaded', { description: 'A full JSON copy of your local data was saved.' })
    } catch (err) {
      toast.error('Backup failed', { description: err.message })
    } finally {
      setBusy(false)
    }
  }

  const doImport = async (file) => {
    if (!file) return
    setBusy(true)
    try {
      const text = await file.text()
      const payload = JSON.parse(text)
      await importAllData(payload, { replace: confirm === 'import-replace' })
      toast.success('Backup restored', { description: `${file.name} imported into your local database.` })
    } catch (err) {
      toast.error('Restore failed', { description: err.message })
    } finally {
      setBusy(false)
      setConfirm(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const rows = counts
    ? [
        ['Tasks', counts.tasks],
        ['Time blocks', counts.timeBlocks],
        ['Focus sessions', counts.focusSessions],
        ['Habits', counts.habits],
        ['Goals', counts.goals],
        ['Notes', counts.notes],
        ['Journal entries', counts.journal],
      ]
    : []

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-5 pb-10">
      <Panel>
        <PanelHeader title="Profile" subtitle="Used for your local greeting only." icon={User} />
        <div className="space-y-4 p-4 pt-3">
          <Field label="Display name" htmlFor="set-name">
            <Input
              id="set-name"
              value={settings.userName || ''}
              onChange={(e) => setSetting('userName', e.target.value)}
              placeholder="Your name"
              maxLength={40}
            />
          </Field>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Appearance" subtitle="Theme and accent are applied instantly and stored locally." icon={Palette} />
        <div className="space-y-4 p-4 pt-3">
          <Field label="Theme">
            <Select value={settings.theme} onChange={(e) => setSetting('theme', e.target.value)} aria-label="Theme">
              <option value="dark">Dark</option>
              <option value="light">Light</option>
              <option value="system">Match system</option>
            </Select>
          </Field>

          <Field label="Accent colour" hint="Pick a preset or any custom colour.">
            <div className="flex flex-wrap items-center gap-2">
              {ACCENTS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Accent ${hex}`}
                  onClick={() => setSetting('accent', hexToRgbTriplet(hex))}
                  className={`h-7 w-7 rounded-lg border-2 transition-transform hover:scale-105 ${
                    accentHex.toLowerCase() === hex ? 'border-ink/70' : 'border-transparent'
                  }`}
                  style={{ background: hex }}
                />
              ))}
              <label className="flex h-7 cursor-pointer items-center gap-2 rounded-lg border hairline px-2.5 text-2xs text-muted">
                <Palette size={12} />
                <input
                  type="color"
                  value={accentHex}
                  onChange={(e) => setSetting('accent', hexToRgbTriplet(e.target.value) || settings.accent)}
                  className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                  aria-label="Custom accent colour"
                />
                <span className="font-mono">{accentHex}</span>
              </label>
            </div>
          </Field>

          <Switch
            label="Collapse sidebar by default"
            description="Keeps more horizontal room for content."
            checked={Boolean(settings.sidebarCollapsed)}
            onChange={(v) => setSetting('sidebarCollapsed', v)}
          />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Targets & working hours" subtitle="These feed the productivity score and, in Phase 2, the scheduling engine." icon={Sparkles} />
        <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
          <Field label="Daily focus target (minutes)" htmlFor="set-focus">
            <Input
              id="set-focus"
              type="number"
              min="0"
              max="960"
              step="15"
              value={settings.dailyFocusTargetMin}
              onChange={(e) => setSetting('dailyFocusTargetMin', Number(e.target.value) || 0)}
            />
          </Field>
          <Field label="Preferred Pomodoro (minutes)" htmlFor="set-pomo">
            <Input
              id="set-pomo"
              type="number"
              min="5"
              max="180"
              step="5"
              value={settings.pomodoroMin}
              onChange={(e) => setSetting('pomodoroMin', Number(e.target.value) || 25)}
            />
          </Field>
          <Field label="Short break (minutes)" htmlFor="set-short">
            <Input
              id="set-short"
              type="number"
              min="1"
              max="60"
              value={settings.shortBreakMin}
              onChange={(e) => setSetting('shortBreakMin', Number(e.target.value) || 5)}
            />
          </Field>
          <Field label="Long break (minutes)" htmlFor="set-long">
            <Input
              id="set-long"
              type="number"
              min="5"
              max="90"
              value={settings.longBreakMin}
              onChange={(e) => setSetting('longBreakMin', Number(e.target.value) || 15)}
            />
          </Field>
          <Field label="Work starts" htmlFor="set-start">
            <Input id="set-start" type="time" value={settings.workStart} onChange={(e) => setSetting('workStart', e.target.value)} />
          </Field>
          <Field label="Work ends" htmlFor="set-end">
            <Input id="set-end" type="time" value={settings.workEnd} onChange={(e) => setSetting('workEnd', e.target.value)} />
          </Field>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Data" subtitle="Everything lives in IndexedDB on this computer. Export regularly." icon={Database} />
        <div className="space-y-4 p-4 pt-3">
          {!counts ? (
            <div className="skeleton h-16 w-full rounded-xl" />
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {rows.map(([label, value]) => (
                <div key={label} className="rounded-xl border hairline bg-sunken/50 px-3 py-2">
                  <p className="font-mono text-lg font-semibold tabular-nums text-ink">{value}</p>
                  <p className="text-2xs text-muted">{label}</p>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={doExport} disabled={busy}>
              <Download size={14} /> Export JSON backup
            </Button>
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload size={14} /> Restore from backup
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) setConfirm({ kind: 'import', file })
              }}
            />
            {settings.demoDataLoaded && (
              <Button variant="danger" size="sm" onClick={() => setConfirm({ kind: 'demo' })} disabled={busy}>
                <Trash2 size={14} /> Remove demo data
              </Button>
            )}
            <Button variant="danger" size="sm" onClick={() => setConfirm({ kind: 'wipe' })} disabled={busy}>
              <Trash2 size={14} /> Erase everything
            </Button>
          </div>

          {counts?.demoTasks > 0 && (
            <p className="flex items-center gap-2 text-2xs text-muted">
              <Badge tone="info">{counts.demoTasks} demo tasks</Badge>
              Demonstration records are tagged and never counted as your real history.
            </p>
          )}
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="About" icon={Info} />
        <div className="space-y-2 p-4 pt-3 text-2xs leading-relaxed text-muted">
          <p>
            <span className="font-semibold text-ink">NEXUS OS</span> — a personal life operating system. Version 0.1.0,
            Phase 1 of 6.
          </p>
          <p>
            Runs entirely offline. No accounts, no API keys, no cloud storage, no telemetry. Your data is stored in this
            browser profile using IndexedDB, so clearing browser data for this site will delete it — keep a JSON backup.
          </p>
          <p className="text-faint">
            Built with React, Vite, Tailwind CSS, Dexie, Framer Motion, Recharts and Lucide.
          </p>
        </div>
      </Panel>

      <ConfirmDialog
        open={confirm?.kind === 'demo'}
        onClose={() => setConfirm(null)}
        title="Remove demo data?"
        message="All records tagged as demonstration data will be deleted. Your real records stay untouched."
        confirmLabel="Remove demo data"
        onConfirm={async () => {
          await clearDemoData()
          await update({ demoDataLoaded: false })
          toast.success('Demo data removed')
        }}
      />

      <ConfirmDialog
        open={confirm?.kind === 'wipe'}
        onClose={() => setConfirm(null)}
        title="Erase all NEXUS OS data?"
        message="Every task, session, habit, note and journal entry in this browser will be permanently deleted. Export a backup first if you might want it back. This cannot be undone."
        confirmLabel="Erase everything"
        onConfirm={async () => {
          await db.transaction('rw', db.tables.map((t) => t), async () => {
            for (const t of db.tables) await t.clear()
          })
          await update({ onboarded: true, demoDataLoaded: false })
          toast.success('All local data erased')
        }}
      />

      <ConfirmDialog
        open={confirm?.kind === 'import'}
        onClose={() => {
          setConfirm(null)
          if (fileRef.current) fileRef.current.value = ''
        }}
        title="Restore from backup?"
        message={`Records from "${confirm?.file?.name}" will be merged into your current data, matching existing entries by id. Nothing is deleted.`}
        confirmLabel="Merge backup"
        tone="accent"
        onConfirm={() => doImport(confirm.file)}
      />

      {counts && counts.tasks === 0 && counts.notes === 0 && counts.habits === 0 && (
        <EmptyState compact icon={Database} title="Your database is empty" description="Nothing has been recorded yet." />
      )}
    </div>
  )
}
