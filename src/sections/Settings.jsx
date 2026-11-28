import { useLiveQuery } from 'dexie-react-hooks'
import {
  Bell, Cloud, Database, Download, History, Info, KeyRound, LogOut, Monitor, Palette, RotateCcw, Sparkles, Timer, Trash2, Upload, User, UserX,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { SYNCED_TABLES, databaseNameFor, db, deleteDatabase } from '../lib/db.js'
import { backupFileName, downloadJson, eraseAllData, exportAllData, importBackup, validateBackup } from '../lib/backup.js'
import { firestore } from '../lib/firebase.js'
import { deleteCloudData } from '../lib/sync/accountData.js'
import { hexToRgbTriplet, rgbTripletToHex } from '../lib/utils.js'
import { playAmbient } from '../lib/audio.js'
import { authErrorMessage, useAuth, validatePassword } from '../store/AuthContext.jsx'
import { useSettings } from '../store/SettingsContext.jsx'
import { useToast } from '../store/ToastContext.jsx'
import { useWorkspace } from '../store/WorkspaceContext.jsx'
import { describeSync } from '../components/layout/SyncIndicator.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Badge } from '../components/ui/Display.jsx'
import { Checkbox, Field, Input, Select, Switch } from '../components/ui/Field.jsx'
import { Panel, PanelHeader } from '../components/ui/Panel.jsx'
import { ConfirmDialog, Modal } from '../components/ui/Modal.jsx'

const ACCENTS = ['#6366f1', '#8b5cf6', '#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#f43f5e', '#94a3b8']

const TABLE_LABELS = {
  tasks: 'Tasks',
  timeBlocks: 'Time blocks',
  focusSessions: 'Focus sessions',
  habits: 'Habits',
  habitLogs: 'Habit check-ins',
  goals: 'Goals',
  milestones: 'Milestones',
  goalLogs: 'Goal history',
  notes: 'Vault notes',
  journal: 'Journal entries',
  settings: 'Settings',
}

/** Number input that lets you type freely and only saves valid values (on blur or Enter). */
function NumberSetting({ id, label, value, min, max, step = 1, onCommit, hint }) {
  const [text, setText] = useState(String(value))
  const [error, setError] = useState(null)
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const n = Number(text)
    if (text.trim() === '' || !Number.isFinite(n) || n < min || n > max) {
      setError(`Enter a number from ${min} to ${max}.`)
      return
    }
    setError(null)
    const rounded = Math.round(n)
    if (rounded !== value) onCommit(rounded)
    setText(String(rounded))
  }
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint}>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={step}
        value={text}
        invalid={Boolean(error)}
        aria-invalid={Boolean(error)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </Field>
  )
}

function Scope({ device }) {
  return device ? (
    <Badge tone="neutral" icon={Monitor}>
      This device
    </Badge>
  ) : (
    <Badge tone="accent" icon={Cloud}>
      Synced
    </Badge>
  )
}

export default function Settings({ param }) {
  const { settings, setSetting } = useSettings()
  const auth = useAuth()
  const { status, engine, accountId } = useWorkspace()
  const toast = useToast()
  const fileRef = useRef(null)
  const syncRef = useRef(null)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [nameText, setNameText] = useState(settings.userName || '')

  useEffect(() => setNameText(settings.userName || ''), [settings.userName])
  useEffect(() => {
    if (param === 'sync') syncRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [param])

  const counts = useLiveQuery(async () => {
    const out = {}
    for (const name of SYNCED_TABLES) if (name !== 'settings') out[name] = await db.table(name).count()
    return out
  }, [])
  const conflicts = useLiveQuery(() => db._conflicts.orderBy('at').reverse().toArray(), [])
  const failed = useLiveQuery(() => db._outbox.filter((e) => e.failed).toArray(), [])

  const accentHex = rgbTripletToHex(settings.accent)
  const syncInfo = describeSync(status)

  const doExport = async () => {
    setBusy(true)
    try {
      downloadJson(await exportAllData(), backupFileName())
      toast.success('Backup downloaded', { description: 'Keep it somewhere safe — it contains your private journal and notes.' })
    } catch (err) {
      toast.error('Backup failed', { description: err.message })
    } finally {
      setBusy(false)
    }
  }

  const pickFile = async (file) => {
    if (!file) return
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error('The file is larger than 50 MB.')
      const payload = JSON.parse(await file.text())
      const result = validateBackup(payload)
      if (!result.ok) throw new Error(result.errors[0])
      setConfirm({ kind: 'import', file, result, mode: 'merge' })
    } catch (err) {
      toast.error('Cannot restore this file', { description: err instanceof SyntaxError ? 'The file is not valid JSON.' : err.message })
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const doImport = async () => {
    const { result, mode } = confirm
    const { written, keptNewer } = await importBackup(result.clean, { mode })
    toast.success('Backup restored', {
      description: `${written} record${written === 1 ? '' : 's'} restored${keptNewer ? `, ${keptNewer} newer existing record${keptNewer === 1 ? '' : 's'} kept` : ''}${result.skipped ? `, ${result.skipped} invalid skipped` : ''}.`,
    })
  }

  const restoreConflict = async (c) => {
    const { createdAt: _c, updatedAt: _u, ...record } = c.local
    await db.transaction('rw', db.table(c.table), db._conflicts, async () => {
      await db.table(c.table).put(record)
      await db._conflicts.delete(c.id)
    })
    toast.success('Your version was restored', { description: 'It is now the latest version on all devices.' })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pb-10 sm:p-5">
      {auth.firebaseEnabled && auth.user && (
        <AccountPanel auth={auth} status={status} accountId={accountId} onBusy={setBusy} busy={busy} />
      )}

      <section ref={syncRef} className="scroll-mt-4">
        <Panel>
          <PanelHeader title="Sync" subtitle={syncInfo.detail} icon={Cloud} />
          <div className="space-y-3 p-4 pt-3">
            <div className="flex flex-wrap items-center gap-2 text-2xs text-muted">
              <Badge tone={syncInfo.tone === 'ok' ? 'ok' : syncInfo.tone === 'danger' ? 'danger' : syncInfo.tone === 'warn' ? 'warn' : 'neutral'}>{syncInfo.label}</Badge>
              {status.lastSyncedAt && <span>Last activity {new Date(status.lastSyncedAt).toLocaleTimeString()}</span>}
              {engine && status.state !== 'standby' && (
                <Button variant="ghost" size="xs" onClick={() => engine.flush()}>
                  <RotateCcw size={12} /> Sync now
                </Button>
              )}
            </div>
            {failed?.length > 0 && (
              <div className="rounded-xl border border-danger/30 bg-danger/10 p-3 text-2xs text-danger">
                <p className="font-semibold">{failed.length} change{failed.length === 1 ? ' was' : 's were'} rejected by the server</p>
                <p className="mt-1 text-muted">They are still saved on this device. Editing the record again, or retrying, sends it again.</p>
                <Button variant="secondary" size="xs" className="mt-2" onClick={() => engine?.retryFailed()}>
                  Retry rejected changes
                </Button>
              </div>
            )}
            {conflicts?.length > 0 && (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-[0.07em] text-muted">
                  <History size={12} /> Replaced edits ({conflicts.length})
                </p>
                <p className="text-2xs leading-relaxed text-faint">
                  These are versions edited on this device that a newer edit from another device replaced. Restore one to make it the latest version again.
                </p>
                <ul className="space-y-1.5">
                  {conflicts.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl border hairline bg-sunken/50 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-2xs font-medium text-ink">{c.local?.title || c.local?.name || c.local?.date || c.recordId}</p>
                        <p className="text-[0.625rem] text-faint">
                          {TABLE_LABELS[c.table] || c.table} · replaced {new Date(c.at).toLocaleString()}
                          {c.remoteDeleted ? ' · deleted on another device' : ''}
                        </p>
                      </div>
                      <Button variant="secondary" size="xs" onClick={() => restoreConflict(c)}>
                        Restore mine
                      </Button>
                      <Button variant="ghost" size="xs" onClick={() => db._conflicts.delete(c.id)}>
                        Discard
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-2xs leading-relaxed text-faint">
              Everything is saved on this device first and works offline. When signed in, changes upload in the background and other devices receive them within seconds.
              If the same item is edited on two devices before they sync, the most recent edit wins and the other is kept here for recovery.
            </p>
          </div>
        </Panel>
      </section>

      <Panel>
        <PanelHeader title="Profile" subtitle="How NEXUS greets you." icon={User} action={<Scope />} />
        <div className="space-y-4 p-4 pt-3">
          <Field label="Display name" htmlFor="set-name">
            <Input
              id="set-name"
              value={nameText}
              onChange={(e) => setNameText(e.target.value)}
              onBlur={() => nameText.trim() !== (settings.userName || '') && setSetting('userName', nameText.trim())}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              placeholder="Your name"
              maxLength={40}
              autoComplete="given-name"
            />
          </Field>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Appearance" subtitle="Applied instantly. Each device can look different." icon={Palette} action={<Scope device />} />
        <div className="space-y-4 p-4 pt-3">
          <Field label="Theme" htmlFor="set-theme">
            <Select id="set-theme" value={settings.theme} onChange={(e) => setSetting('theme', e.target.value)}>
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
                  aria-pressed={accentHex.toLowerCase() === hex}
                  onClick={() => setSetting('accent', hexToRgbTriplet(hex))}
                  className={`h-8 w-8 rounded-lg border-2 transition-transform hover:scale-105 ${accentHex.toLowerCase() === hex ? 'border-ink/70' : 'border-transparent'}`}
                  style={{ background: hex }}
                />
              ))}
              <label className="flex h-8 cursor-pointer items-center gap-2 rounded-lg border hairline px-2.5 text-2xs text-muted">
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
            label="Collapse sidebar"
            description="Keeps more horizontal room for content on large screens."
            checked={Boolean(settings.sidebarCollapsed)}
            onChange={(v) => setSetting('sidebarCollapsed', v)}
          />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Time & planning" subtitle="Used by the planner, Auto Plan, habits and analytics." icon={Sparkles} action={<Scope />} />
        <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
          <Field label="Work starts" htmlFor="set-start">
            <Input id="set-start" type="time" value={settings.workStart} onChange={(e) => e.target.value && e.target.value < settings.workEnd && setSetting('workStart', e.target.value)} />
          </Field>
          <Field label="Work ends" htmlFor="set-end" hint="Auto Plan schedules work inside these hours.">
            <Input id="set-end" type="time" value={settings.workEnd} onChange={(e) => e.target.value && e.target.value > settings.workStart && setSetting('workEnd', e.target.value)} />
          </Field>
          <Field label="Clock" htmlFor="set-clock">
            <Select id="set-clock" value={settings.hour12 ? '12' : '24'} onChange={(e) => setSetting('hour12', e.target.value === '12')}>
              <option value="12">12-hour (2:30 PM)</option>
              <option value="24">24-hour (14:30)</option>
            </Select>
          </Field>
          <Field label="Week starts on" htmlFor="set-week">
            <Select id="set-week" value={settings.weekStartsMonday ? 'mon' : 'sun'} onChange={(e) => setSetting('weekStartsMonday', e.target.value === 'mon')}>
              <option value="mon">Monday</option>
              <option value="sun">Sunday</option>
            </Select>
          </Field>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Focus timer" subtitle="Pomodoro lengths and your daily focus target." icon={Timer} action={<Scope />} />
        <div className="grid gap-4 p-4 pt-3 sm:grid-cols-2">
          <NumberSetting id="set-focus" label="Daily focus target (minutes)" value={settings.dailyFocusTargetMin} min={0} max={960} step={15} onCommit={(v) => setSetting('dailyFocusTargetMin', v)} hint="0 turns the target off." />
          <NumberSetting id="set-pomo" label="Pomodoro (minutes)" value={settings.pomodoroMin} min={1} max={180} onCommit={(v) => setSetting('pomodoroMin', v)} />
          <NumberSetting id="set-short" label="Short break (minutes)" value={settings.shortBreakMin} min={1} max={60} onCommit={(v) => setSetting('shortBreakMin', v)} />
          <NumberSetting id="set-long" label="Long break (minutes)" value={settings.longBreakMin} min={1} max={90} onCommit={(v) => setSetting('longBreakMin', v)} />
          <NumberSetting id="set-every" label="Long break after (pomodoros)" value={settings.longBreakEvery} min={2} max={12} onCommit={(v) => setSetting('longBreakEvery', v)} />
          <div className="sm:pt-5">
            <Switch label="Start breaks automatically" checked={Boolean(settings.autoStartBreaks)} onChange={(v) => setSetting('autoStartBreaks', v)} />
          </div>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Notifications" subtitle="Browser notifications only work while NEXUS OS is open in a tab or installed app window." icon={Bell} action={<Scope />} />
        <div className="space-y-2 p-4 pt-3">
          <NotificationPermission />
          <Switch
            label="Focus session alerts"
            description="Notify when a focus session or break ends while NEXUS is in the background."
            checked={Boolean(settings.focusNotifications)}
            onChange={(v) => setSetting('focusNotifications', v)}
          />
          <Switch
            label="Habit reminders"
            description="Remind you at each habit's reminder time if it is not done yet. Not delivered while the app is closed."
            checked={Boolean(settings.habitRemindersEnabled)}
            onChange={(v) => setSetting('habitRemindersEnabled', v)}
          />
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Data" subtitle="Export a full backup regularly. Restores are validated before anything is written." icon={Database} />
        <div className="space-y-4 p-4 pt-3">
          {!counts ? (
            <div className="skeleton h-16 w-full rounded-xl" />
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {Object.entries(counts).map(([name, value]) => (
                <div key={name} className="rounded-xl border hairline bg-sunken/50 px-3 py-2">
                  <p className="font-mono text-lg font-semibold tabular-nums text-ink">{value}</p>
                  <p className="text-2xs text-muted">{TABLE_LABELS[name]}</p>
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
            <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => pickFile(e.target.files?.[0])} />
            <Button variant="danger" size="sm" onClick={() => setConfirm({ kind: 'wipe' })} disabled={busy}>
              <Trash2 size={14} /> Erase all data
            </Button>
          </div>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="About" icon={Info} />
        <div className="space-y-2 p-4 pt-3 text-2xs leading-relaxed text-muted">
          <p>
            <span className="font-semibold text-ink">NEXUS OS</span> {__APP_VERSION__} — an open-source personal productivity operating system.
          </p>
          <p>
            {auth.firebaseEnabled
              ? 'Your data is stored on this device and in your private area of the cloud database. Security rules allow only your account to read or change it.'
              : 'Cloud sync is not configured for this installation, so data lives only in this browser. Clearing site data deletes it — keep a backup.'}
          </p>
          <p className="text-faint">Built with React, Vite, Tailwind CSS, Dexie, Firebase, Framer Motion, Recharts and Lucide.</p>
        </div>
      </Panel>

      <ConfirmDialog
        open={confirm?.kind === 'wipe'}
        onClose={() => setConfirm(null)}
        title="Erase all data?"
        message={
          auth.firebaseEnabled
            ? 'Every task, plan, session, habit, goal, note and journal entry in this account will be permanently deleted — on this device and every other signed-in device. Export a backup first if you might want it back.'
            : 'Every record in this browser will be permanently deleted. Export a backup first if you might want it back.'
        }
        confirmLabel="Erase everything"
        onConfirm={async () => {
          await eraseAllData()
          toast.success('All data erased')
        }}
      />

      <ConfirmDialog
        open={confirm?.kind === 'import'}
        onClose={() => setConfirm(null)}
        title="Restore from backup?"
        tone={confirm?.mode === 'replace' ? 'danger' : 'accent'}
        confirmLabel={confirm?.mode === 'replace' ? 'Replace all data' : 'Merge backup'}
        onConfirm={doImport}
      >
        {confirm?.kind === 'import' && (
          <div className="space-y-3 text-2xs text-muted">
            <p>
              <span className="font-medium text-ink">{confirm.file.name}</span> contains{' '}
              {Object.entries(confirm.result.counts)
                .filter(([, n]) => n > 0)
                .map(([t, n]) => `${n} ${TABLE_LABELS[t]?.toLowerCase() || t}`)
                .join(', ') || 'no records'}
              .
            </p>
            {confirm.result.skipped > 0 && <p className="text-warn">{confirm.result.skipped} invalid record(s) will be skipped.</p>}
            <div className="space-y-2">
              {[
                { id: 'merge', title: 'Merge', body: 'Add missing records and update older ones. Nothing is deleted; newer records already here are kept.' },
                { id: 'replace', title: 'Replace', body: 'Delete all current data (on every device) and load the backup exactly.' },
              ].map((opt) => (
                <label key={opt.id} className="flex cursor-pointer items-start gap-2 rounded-xl border hairline bg-sunken/50 p-2.5">
                  <input type="radio" name="restore-mode" checked={confirm.mode === opt.id} onChange={() => setConfirm({ ...confirm, mode: opt.id })} className="mt-0.5 accent-[rgb(var(--c-accent))]" />
                  <span>
                    <span className="block font-medium text-ink">{opt.title}</span>
                    {opt.body}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
      </ConfirmDialog>
    </div>
  )
}

function NotificationPermission() {
  const supported = typeof Notification !== 'undefined'
  const [permission, setPermission] = useState(supported ? Notification.permission : 'unsupported')
  if (!supported) return <p className="text-2xs text-faint">This browser does not support notifications.</p>
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border hairline bg-sunken/50 px-3 py-2 text-2xs text-muted">
      <span className="flex-1">
        Browser permission:{' '}
        <span className="font-medium text-ink">{permission === 'granted' ? 'allowed' : permission === 'denied' ? 'blocked (change it in site settings)' : 'not asked yet'}</span>
      </span>
      {permission === 'default' && (
        <Button variant="secondary" size="xs" onClick={async () => setPermission(await Notification.requestPermission())}>
          Allow notifications
        </Button>
      )}
    </div>
  )
}

function AccountPanel({ auth, status, accountId, busy, onBusy }) {
  const toast = useToast()
  const [dialog, setDialog] = useState(null) // 'signout' | 'password' | 'delete'
  const [removeLocal, setRemoveLocal] = useState(false)
  const [currentPw, setCurrentPw] = useState('')
  const [nextPw, setNextPw] = useState('')
  const [deleteText, setDeleteText] = useState('')
  const [error, setError] = useState(null)
  const [progress, setProgress] = useState(null)

  const open = (d) => {
    setDialog(d)
    setError(null)
    setCurrentPw('')
    setNextPw('')
    setDeleteText('')
    setRemoveLocal(false)
  }

  const signOut = async () => {
    playAmbient(null)
    const name = databaseNameFor(accountId)
    await auth.signOut()
    if (removeLocal) {
      await deleteDatabase(name)
      try {
        // Timer state for this account and any unsaved note/journal drafts.
        const keys = [`nexus.focus.state.${accountId}`, `nexus.focus.pending.${accountId}`]
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i)
          if (k?.startsWith('nexus.draft.') || k?.startsWith('nexus.reminders.')) keys.push(k)
        }
        keys.forEach((k) => window.localStorage.removeItem(k))
      } catch {
        /* storage unavailable */
      }
    }
  }

  const changePassword = async () => {
    const problem = validatePassword(nextPw)
    if (problem) return setError(problem)
    onBusy(true)
    try {
      await auth.changePassword(currentPw, nextPw)
      toast.success('Password changed')
      setDialog(null)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      onBusy(false)
    }
  }

  const deleteAccount = async () => {
    if (deleteText !== 'DELETE') return setError('Type DELETE to confirm.')
    if (auth.isPasswordAccount && !currentPw) return setError('Enter your password to confirm.')
    onBusy(true)
    setError(null)
    try {
      // Re-authenticate first so we fail before deleting any data.
      await auth.reauthenticate(currentPw)
      setProgress(0)
      await deleteCloudData(firestore, accountId, setProgress)
      const name = databaseNameFor(accountId)
      await auth.deleteAccount()
      await deleteDatabase(name)
    } catch (err) {
      setError(err?.code?.startsWith('auth/') ? authErrorMessage(err) : err?.message || 'Could not delete the account.')
      setProgress(null)
    } finally {
      onBusy(false)
    }
  }

  return (
    <Panel>
      <PanelHeader title="Account" subtitle="Signed in. Your data syncs to every device using this account." icon={KeyRound} />
      <div className="space-y-3 p-4 pt-3">
        <div className="rounded-xl border hairline bg-sunken/50 px-3 py-2">
          <p className="text-[0.5625rem] font-semibold uppercase tracking-[0.1em] text-faint">Email</p>
          <p className="truncate text-[0.8125rem] font-medium text-ink">{auth.user.email || 'Signed in with Google'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => open('signout')}>
            <LogOut size={14} /> Sign out
          </Button>
          {auth.isPasswordAccount && (
            <Button variant="secondary" size="sm" onClick={() => open('password')}>
              <KeyRound size={14} /> Change password
            </Button>
          )}
          <Button variant="danger" size="sm" onClick={() => open('delete')}>
            <UserX size={14} /> Delete account
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === 'signout'}
        onClose={() => setDialog(null)}
        title="Sign out?"
        tone="accent"
        confirmLabel="Sign out"
        onConfirm={signOut}
      >
        <div className="space-y-3 text-[0.8125rem] text-muted">
          {status.pending > 0 ? (
            <p className="text-warn">
              {status.pending} change{status.pending === 1 ? ' has' : 's have'} not reached the cloud yet. They stay on this device and upload next time you sign in here
              {removeLocal ? ' — unless you remove the offline copy, which deletes them.' : '.'}
            </p>
          ) : (
            <p>All your changes are saved in the cloud.</p>
          )}
          <Checkbox checked={removeLocal} onChange={setRemoveLocal} label="Also remove this account's offline copy from this device (recommended on shared computers)" />
        </div>
      </ConfirmDialog>

      <Modal
        open={dialog === 'password'}
        onClose={() => setDialog(null)}
        size="sm"
        title="Change password"
        icon={KeyRound}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={changePassword} disabled={busy}>
              {busy ? 'Saving…' : 'Change password'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Current password" htmlFor="pw-current">
            <Input id="pw-current" type="password" autoComplete="current-password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} data-autofocus />
          </Field>
          <Field label="New password" htmlFor="pw-next" hint="At least 8 characters, with letters and numbers.">
            <Input id="pw-next" type="password" autoComplete="new-password" value={nextPw} onChange={(e) => setNextPw(e.target.value)} />
          </Field>
          {error && <p role="alert" className="text-2xs font-medium text-danger">{error}</p>}
        </div>
      </Modal>

      <Modal
        open={dialog === 'delete'}
        onClose={() => !busy && setDialog(null)}
        size="sm"
        title="Delete your account?"
        icon={UserX}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={deleteAccount} disabled={busy}>
              {busy ? (progress !== null ? `Deleting… ${progress}` : 'Checking…') : 'Delete account and data'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[0.8125rem] text-muted">
          <p>
            This permanently deletes your account and <span className="font-medium text-ink">all of your data in the cloud</span> — tasks, plans, habits, goals, notes and
            journal — and this device&apos;s offline copy. It cannot be undone. Export a backup first if you want to keep anything.
          </p>
          {auth.isPasswordAccount && (
            <Field label="Password" htmlFor="del-pw">
              <Input id="del-pw" type="password" autoComplete="current-password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} />
            </Field>
          )}
          <Field label='Type "DELETE" to confirm' htmlFor="del-confirm">
            <Input id="del-confirm" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} autoComplete="off" />
          </Field>
          {error && <p role="alert" className="text-2xs font-medium text-danger">{error}</p>}
        </div>
      </Modal>
    </Panel>
  )
}
