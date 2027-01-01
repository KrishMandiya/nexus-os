import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, NotebookPen, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../lib/db.js'
import { addDaysKey, dateKey, parseKey, todayKey } from '../lib/date.js'
import { MOODS, MOOD_MAP, PROMPTS, deleteEntry, entryText, hasContent, matchesEntry, saveEntry } from '../lib/journal.js'
import { excerpt } from '../lib/markdown.jsx'
import { cleanTags } from '../lib/notes.js'
import { weekStartKey } from '../lib/habits.js'
import { discardDraft, readDraft, useAutosave } from '../lib/useAutosave.js'
import { cn } from '../lib/utils.js'
import { useSettings } from '../store/SettingsContext.jsx'
import { useToast } from '../store/ToastContext.jsx'
import { useWorkspace } from '../store/WorkspaceContext.jsx'
import { Badge } from '../components/ui/Display.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Input, SegmentedControl, Select, Textarea } from '../components/ui/Field.jsx'
import { Panel } from '../components/ui/Panel.jsx'
import { ConfirmDialog } from '../components/ui/Modal.jsx'

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '')
const longDate = (key) => parseKey(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

export default function Journal({ param, onNavigate }) {
  const { settings } = useSettings()
  const weekStartsMonday = settings.weekStartsMonday !== false
  const today = todayKey()
  const selected = isDate(param) && param <= today ? param : today
  const [view, setView] = useState('calendar')
  const [month, setMonth] = useState(selected.slice(0, 7))
  const [query, setQuery] = useState('')
  const [mood, setMood] = useState('all')
  const [tag, setTag] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const entries = useLiveQuery(() => db.journal.toArray(), [])
  useEffect(() => setMonth(selected.slice(0, 7)), [selected])

  const byDate = useMemo(() => new Map((entries || []).map((e) => [e.date, e])), [entries])
  const tags = useMemo(() => [...new Set((entries || []).flatMap((e) => e.tags || []))].sort(), [entries])
  const filtered = useMemo(
    () =>
      (entries || [])
        .filter((e) => matchesEntry(e, query) && (mood === 'all' || e.mood === mood) && (tag === 'all' || (e.tags || []).includes(tag)) && (!from || e.date >= from) && (!to || e.date <= to))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [entries, query, mood, tag, from, to],
  )

  if (!entries) {
    return (
      <div className="mx-auto max-w-6xl space-y-3 p-4 sm:p-5">
        <div className="skeleton h-80 w-full rounded-2xl" />
      </div>
    )
  }

  const [y, m] = month.split('-').map(Number)
  const first = dateKey(new Date(y, m - 1, 1))
  const gridStart = weekStartKey(first, weekStartsMonday)
  const cells = Array.from({ length: 42 }, (_, i) => addDaysKey(gridStart, i))
  const shiftMonth = (delta) => {
    const d = new Date(y, m - 1 + delta, 1)
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  const monthEntries = entries.filter((e) => e.date.startsWith(month)).length
  const streak = (() => {
    let n = 0
    for (let k = byDate.has(today) ? today : addDaysKey(today, -1); byDate.has(k); k = addDaysKey(k, -1)) n += 1
    return n
  })()
  const filtersActive = query || mood !== 'all' || tag !== 'all' || from || to

  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-4 sm:p-5 lg:grid-cols-[20rem_1fr] [&>*]:min-w-0">
      <aside className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <SegmentedControl
            value={view}
            onChange={setView}
            options={[
              { value: 'calendar', label: 'Calendar' },
              { value: 'timeline', label: 'Timeline' },
            ]}
          />
          <Button variant={selected === today ? 'subtleAccent' : 'secondary'} size="sm" onClick={() => onNavigate('journal', today)}>
            Today
          </Button>
        </div>

        {view === 'calendar' ? (
          <Panel className="p-3">
            <div className="flex items-center justify-between">
              <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
                <ChevronLeft size={15} />
              </Button>
              <div className="text-center">
                <p className="text-[0.8125rem] font-semibold text-ink">{new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</p>
                <p className="text-[0.625rem] text-faint">
                  {monthEntries} entr{monthEntries === 1 ? 'y' : 'ies'} · {streak}-day writing streak
                </p>
              </div>
              <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => shiftMonth(1)} disabled={month >= today.slice(0, 7)}>
                <ChevronRight size={15} />
              </Button>
            </div>
            <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[0.5625rem] font-semibold uppercase text-faint">
              {Array.from({ length: 7 }, (_, i) => (
                <span key={i}>{parseKey(addDaysKey(gridStart, i)).toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-7 gap-1">
              {cells.map((k) => {
                const e = byDate.get(k)
                const inMonth = k.slice(0, 7) === month
                const future = k > today
                return (
                  <button
                    key={k}
                    type="button"
                    disabled={future}
                    onClick={() => onNavigate('journal', k)}
                    aria-label={`${longDate(k)}${e ? `, has an entry${e.mood ? `, mood ${MOOD_MAP[e.mood]?.label}` : ''}` : ''}`}
                    aria-current={k === selected ? 'date' : undefined}
                    className={cn(
                      'relative flex aspect-square flex-col items-center justify-center rounded-lg font-mono text-[0.6875rem] tabular-nums transition-colors disabled:cursor-default',
                      !inMonth && 'opacity-30',
                      future ? 'text-faint/40' : 'hover:bg-line/[0.07]',
                      k === selected && 'bg-accent-soft text-accent ring-1 ring-accent/50',
                      k === today && k !== selected && 'ring-1 ring-line/30',
                      e && k !== selected && 'text-ink',
                    )}
                  >
                    {parseKey(k).getDate()}
                    {e && <span className="absolute bottom-1 h-1 w-1 rounded-full" style={{ background: e.mood ? MOOD_MAP[e.mood].color : 'rgb(var(--c-accent))' }} />}
                  </button>
                )
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-[0.625rem] text-faint">
              {MOODS.map((md) => (
                <span key={md.id} className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: md.color }} /> {md.label}
                </span>
              ))}
            </div>
          </Panel>
        ) : (
          <Panel className="space-y-2 p-3">
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search entries…" aria-label="Search journal" className="h-8 pl-8 text-2xs" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Select aria-label="Filter by mood" value={mood} onChange={(e) => setMood(e.target.value)} className="h-8 w-auto text-2xs">
                <option value="all">Any mood</option>
                {MOODS.map((md) => (
                  <option key={md.id} value={md.id}>
                    {md.emoji} {md.label}
                  </option>
                ))}
              </Select>
              <Select aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} className="h-8 w-auto text-2xs">
                <option value="all">Any tag</option>
                {tags.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-center gap-1.5">
              <Input type="date" aria-label="From date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className="h-8 text-2xs" />
              <span className="text-2xs text-faint">–</span>
              <Input type="date" aria-label="To date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="h-8 text-2xs" />
            </div>
            {filtersActive && (
              <button type="button" onClick={() => { setQuery(''); setMood('all'); setTag('all'); setFrom(''); setTo('') }} className="text-2xs text-accent hover:underline">
                Clear filters
              </button>
            )}
            <ul className="max-h-[28rem] space-y-1 overflow-y-auto pt-1">
              {filtered.length === 0 && <li className="px-1 py-3 text-2xs text-faint">{entries.length ? 'No entries match.' : 'No entries yet.'}</li>}
              {filtered.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => onNavigate('journal', e.date)} className={cn('w-full rounded-xl px-2.5 py-2 text-left', e.date === selected ? 'bg-accent-soft' : 'hover:bg-line/[0.05]')}>
                    <p className="flex items-center gap-1.5 text-2xs font-medium text-ink">
                      {e.mood && <span aria-hidden="true">{MOOD_MAP[e.mood]?.emoji}</span>}
                      {parseKey(e.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[0.625rem] text-faint">{e.title || excerpt(entryText(e), 110)}</p>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <p className="px-1 text-[0.625rem] leading-relaxed text-faint">One entry per day. Entries are private to your account and sync to your signed-in devices.</p>
      </aside>

      <EntryEditor key={selected} date={selected} entry={byDate.get(selected) || null} tagSuggestions={tags} onNavigate={onNavigate} />
    </div>
  )
}

const toEditable = (e, date) => ({
  title: e?.title || '',
  content: e?.content || '',
  mood: e?.mood || null,
  tags: (e?.tags || []).join(', '),
  category: e?.category || '',
  prompts: Object.fromEntries(PROMPTS.map((p) => [p.id, e?.prompts?.[p.id] || ''])),
  date,
})
const normalise = (v) => ({ ...v, tags: cleanTags(v.tags).join(','), category: v.category.trim() })
const sameEntry = (a, b) => JSON.stringify(normalise(a)) === JSON.stringify(normalise(b))

function EntryEditor({ date, entry, tagSuggestions, onNavigate }) {
  const toast = useToast()
  // Drafts are per account, so another account on this device is never offered this one.
  const { accountId } = useWorkspace()
  const draftKey = `nexus.draft.${accountId || 'local'}.journal.${date}`
  const [confirm, setConfirm] = useState(false)
  const [draft, setDraft] = useState(() => {
    const d = readDraft(draftKey)
    return d && d.at > (entry?.updatedAt || 0) && !sameEntry(d.v, toEditable(entry, date)) ? d : null
  })
  const { value, setValue, status, error, flush, externalChange, acceptExternal, dismissExternal } = useAutosave({
    remote: entry,
    toEditable: (e) => toEditable(e, date),
    isEqual: sameEntry,
    draftKey,
    save: (v) => saveEntry({ ...v, date, tags: cleanTags(v.tags) }),
  })
  const set = (patch) => setValue((prev) => ({ ...prev, ...patch }))
  const words = entryText({ ...value, prompts: value.prompts }).trim().split(/\s+/).filter(Boolean).length
  const isToday = date === todayKey()

  return (
    <Panel className="flex min-h-[32rem] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b hairline px-4 py-3">
        <NotebookPen size={15} className="text-accent" />
        <div className="min-w-0">
          <h2 className="text-[0.875rem] font-semibold text-ink">{longDate(date)}</h2>
          <p className={cn('text-[0.625rem]', status === 'error' ? 'text-danger' : 'text-faint')} role="status" aria-live="polite">
            {status === 'saved' ? (entry ? `Saved · edited ${new Date(entry.updatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'Start writing — it saves automatically') : status === 'saving' ? 'Saving…' : status === 'pending' ? 'Unsaved changes' : `Not saved: ${error}`}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous day" onClick={async () => { await flush(); onNavigate('journal', addDaysKey(date, -1)) }}>
            <ChevronLeft size={15} />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next day" disabled={isToday} onClick={async () => { await flush(); onNavigate('journal', addDaysKey(date, 1)) }}>
            <ChevronRight size={15} />
          </Button>
          {entry && (
            <Button variant="ghost" size="icon" aria-label="Delete this entry" onClick={() => setConfirm(true)} className="hover:text-danger">
              <Trash2 size={14} />
            </Button>
          )}
        </div>
      </div>

      {draft && (
        <div className="flex flex-wrap items-center gap-2 border-b border-warn/30 bg-warn/10 px-4 py-2 text-2xs text-warn">
          <span className="flex-1">An unsaved draft from {new Date(draft.at).toLocaleString()} was found for this day.</span>
          <Button size="xs" variant="secondary" onClick={() => { setValue(draft.v); setDraft(null) }}>
            Recover draft
          </Button>
          <Button size="xs" variant="ghost" onClick={() => { discardDraft(draftKey); setDraft(null) }}>
            Discard
          </Button>
        </div>
      )}
      {externalChange && (
        <div className="flex flex-wrap items-center gap-2 border-b border-info/30 bg-info/10 px-4 py-2 text-2xs text-info">
          <span className="flex-1">This entry was changed on another device while you were writing. Your text is kept and will be saved.</span>
          <Button size="xs" variant="secondary" onClick={acceptExternal}>
            Load their version
          </Button>
          <Button size="xs" variant="ghost" onClick={dismissExternal}>
            Keep mine
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">How was the day?</p>
          <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Mood">
            {MOODS.map((md) => (
              <button
                key={md.id}
                type="button"
                role="radio"
                aria-checked={value.mood === md.id}
                onClick={() => set({ mood: value.mood === md.id ? null : md.id })}
                className={cn('flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-2xs font-medium transition-colors', value.mood === md.id ? 'border-accent/50 bg-accent-soft text-ink' : 'hairline text-muted hover:text-ink')}
              >
                <span aria-hidden="true">{md.emoji}</span> {md.label}
              </button>
            ))}
          </div>
        </div>

        <input value={value.title} onChange={(e) => set({ title: e.target.value })} maxLength={300} aria-label="Entry title" placeholder="Title (optional)" className="w-full bg-transparent text-lg font-semibold tracking-tight text-ink placeholder:text-faint focus:outline-none" />

        <Textarea aria-label="Journal entry" value={value.content} onChange={(e) => set({ content: e.target.value })} maxLength={100000} rows={8} placeholder="Write freely about your day…" className="min-h-[10rem]" />

        <div className="grid gap-3 sm:grid-cols-2">
          {PROMPTS.map((p) => (
            <label key={p.id} className="block">
              <span className="text-2xs font-semibold uppercase tracking-[0.07em] text-muted">{p.label}</span>
              <Textarea rows={2} maxLength={10000} value={value.prompts[p.id]} onChange={(e) => set({ prompts: { ...value.prompts, [p.id]: e.target.value } })} className="mt-1.5 text-[0.8125rem]" />
            </label>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input aria-label="Tags (comma separated)" list="journal-tags" placeholder="Tags, comma separated" value={value.tags} onChange={(e) => set({ tags: e.target.value })} className="h-8 text-2xs" />
          <datalist id="journal-tags">
            {tagSuggestions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <Input aria-label="Category" placeholder="Category (optional)" maxLength={64} value={value.category} onChange={(e) => set({ category: e.target.value })} className="h-8 text-2xs" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t hairline px-4 py-2 text-[0.625rem] text-faint">
        <span>{words} words</span>
        {entry?.tags?.map((t) => (
          <Badge key={t} tone="neutral">
            #{t}
          </Badge>
        ))}
        {!hasContent(entry) && <span className="ml-auto">Empty entries are not saved.</span>}
      </div>

      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete this journal entry?"
        message={`Your entry for ${longDate(date)} will be permanently deleted on every device. This cannot be undone.`}
        confirmLabel="Delete entry"
        onConfirm={async () => {
          await deleteEntry(date)
          discardDraft(draftKey)
          toast.success('Entry deleted')
          setValue(toEditable(null, date))
          await flush()
        }}
      />
    </Panel>
  )
}

