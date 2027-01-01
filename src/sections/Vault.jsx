import { useLiveQuery } from 'dexie-react-hooks'
import {
  Archive, ArchiveRestore, ArrowLeft, BookOpen, Eye, FileText, Link as LinkIcon, NotebookPen, Pencil, Pin, PinOff, Plus, Search, Trash2, Vault as VaultIcon,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../lib/db.js'
import { Markdown, excerpt, safeUrl } from '../lib/markdown.jsx'
import { addNote, cleanTags, deleteNote, matchesNote, updateNote } from '../lib/notes.js'
import { entryText, matchesEntry } from '../lib/journal.js'
import { discardDraft, readDraft, useAutosave } from '../lib/useAutosave.js'
import { cn } from '../lib/utils.js'
import { useToast } from '../store/ToastContext.jsx'
import { useWorkspace } from '../store/WorkspaceContext.jsx'
import { Badge, EmptyState } from '../components/ui/Display.jsx'
import { Button } from '../components/ui/Button.jsx'
import { Input, SegmentedControl, Select, Textarea } from '../components/ui/Field.jsx'
import { Panel } from '../components/ui/Panel.jsx'
import { ConfirmDialog } from '../components/ui/Modal.jsx'

const SORTS = [
  { value: 'updated', label: 'Recently edited' },
  { value: 'created', label: 'Newest' },
  { value: 'title', label: 'Title A–Z' },
]

export default function Vault({ param, onNavigate }) {
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [tag, setTag] = useState('all')
  const [sort, setSort] = useState('updated')
  const [showArchived, setShowArchived] = useState(false)
  const notes = useLiveQuery(() => db.notes.toArray(), [])
  const journal = useLiveQuery(() => (query.trim() ? db.journal.toArray() : []), [query.trim() !== ''])

  const categories = useMemo(() => [...new Set((notes || []).map((n) => n.category).filter(Boolean))].sort(), [notes])
  const tags = useMemo(() => [...new Set((notes || []).flatMap((n) => n.tags || []))].sort(), [notes])

  const listed = useMemo(() => {
    if (!notes) return []
    const list = notes.filter(
      (n) =>
        Boolean(n.archived) === showArchived &&
        (category === 'all' || n.category === category) &&
        (tag === 'all' || (n.tags || []).includes(tag)) &&
        matchesNote(n, query),
    )
    const sorter =
      sort === 'title'
        ? (a, b) => (a.title || 'Untitled').localeCompare(b.title || 'Untitled')
        : sort === 'created'
          ? (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
          : (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
    return list.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || sorter(a, b))
  }, [notes, showArchived, category, tag, query, sort])

  const journalHits = useMemo(() => (journal || []).filter((e) => matchesEntry(e, query)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5), [journal, query])

  const createNote = async () => {
    try {
      const id = await addNote({ title: 'Untitled note', category: category !== 'all' ? category : '', tags: tag !== 'all' ? [tag] : [] })
      onNavigate('vault', id)
    } catch (err) {
      toast.error('Could not create the note', { description: err.message })
    }
  }

  if (!notes) {
    return (
      <div className="mx-auto max-w-7xl space-y-3 p-4 sm:p-5">
        <div className="skeleton h-12 w-full rounded-xl" />
        <div className="skeleton h-96 w-full rounded-2xl" />
      </div>
    )
  }

  const selected = param ? notes.find((n) => n.id === param) : null

  return (
    <div className="mx-auto flex h-full max-w-7xl flex-col gap-4 p-4 sm:p-5 lg:flex-row">
      {/* List */}
      <aside className={cn('flex min-h-0 w-full flex-col gap-3 lg:w-80 lg:shrink-0', param && 'hidden lg:flex')}>
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes and journal…" aria-label="Search the vault" className="h-9 pl-8 text-2xs" />
          </div>
          <Button variant="primary" size="sm" onClick={createNote} aria-label="New note">
            <Plus size={14} /> <span className="hidden sm:inline">New</span>
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 w-auto max-w-[9rem] text-2xs">
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} className="h-8 w-auto max-w-[8rem] text-2xs">
            <option value="all">All tags</option>
            {tags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </Select>
          <Select aria-label="Sort notes" value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 w-auto text-2xs">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>
        <SegmentedControl
          value={showArchived ? 'archived' : 'notes'}
          onChange={(v) => setShowArchived(v === 'archived')}
          options={[
            { value: 'notes', label: 'Notes', count: notes.filter((n) => !n.archived).length },
            { value: 'archived', label: 'Archived', count: notes.filter((n) => n.archived).length },
          ]}
        />
        <Panel className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {listed.length === 0 ? (
            <EmptyState
              compact
              icon={VaultIcon}
              title={query || category !== 'all' || tag !== 'all' ? 'No matching notes' : showArchived ? 'No archived notes' : 'Your vault is empty'}
              description={query || category !== 'all' || tag !== 'all' ? 'Try another search or clear the filters.' : 'Store ideas, references, book notes — anything you want to find again.'}
            />
          ) : (
            <ul className="space-y-0.5">
              {listed.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate('vault', n.id)}
                    aria-current={n.id === param ? 'true' : undefined}
                    className={cn('w-full rounded-xl px-3 py-2 text-left transition-colors', n.id === param ? 'bg-accent-soft' : 'hover:bg-line/[0.05]')}
                  >
                    <p className="flex items-center gap-1.5 truncate text-[0.8125rem] font-medium text-ink">
                      {n.pinned && <Pin size={11} className="shrink-0 text-accent" />}
                      {n.title || 'Untitled'}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[0.6875rem] leading-snug text-faint">{n.summary || excerpt(n.body, 120) || 'Empty note'}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-1 text-[0.625rem] text-faint">
                      {n.category && <span className="text-muted">{n.category}</span>}
                      {(n.tags || []).slice(0, 3).map((t) => (
                        <span key={t}>#{t}</span>
                      ))}
                      <span className="ml-auto">{new Date(n.updatedAt || n.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {journalHits.length > 0 && (
            <div className="mt-2 border-t hairline px-1.5 pt-2">
              <p className="px-1.5 text-[0.625rem] font-semibold uppercase tracking-[0.1em] text-faint">In your journal</p>
              <ul className="mt-1 space-y-0.5">
                {journalHits.map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => onNavigate('journal', e.date)} className="w-full rounded-xl px-3 py-1.5 text-left hover:bg-line/[0.05]">
                      <p className="flex items-center gap-1.5 text-2xs font-medium text-ink">
                        <NotebookPen size={11} className="text-accent" />
                        {new Date(`${e.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                      </p>
                      <p className="truncate text-[0.625rem] text-faint">{e.title || excerpt(entryText(e), 80)}</p>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </aside>

      {/* Editor */}
      <section className={cn('min-h-0 min-w-0 flex-1', !param && 'hidden lg:block')}>
        {param && !selected ? (
          <Panel className="p-6">
            <EmptyState icon={FileText} title="Note not found" description="It may have been deleted on another device." action={<Button size="sm" onClick={() => onNavigate('vault')}>Back to the vault</Button>} />
          </Panel>
        ) : selected ? (
          <NoteEditor key={selected.id} note={selected} categories={categories} onNavigate={onNavigate} />
        ) : (
          <Panel className="flex h-full items-center justify-center p-6">
            <EmptyState
              icon={BookOpen}
              title="Select a note"
              description="Choose a note on the left, or create a new one. Notes support Markdown and sync to all your devices."
              action={
                <Button variant="subtleAccent" size="sm" onClick={createNote}>
                  <Plus size={13} /> New note
                </Button>
              }
            />
          </Panel>
        )}
      </section>
    </div>
  )
}

const toEditable = (n) => ({
  title: n?.title || '',
  body: n?.body || '',
  summary: n?.summary || '',
  category: n?.category || '',
  tags: (n?.tags || []).join(', '),
  source: n?.source || '',
})
// Compare the way the data is stored, so normalisation on save is not mistaken for a remote edit.
const normalise = (v) => ({ ...v, category: v.category.trim(), tags: cleanTags(v.tags).join(',') })
const sameNote = (a, b) => JSON.stringify(normalise(a)) === JSON.stringify(normalise(b))

function NoteEditor({ note, categories, onNavigate }) {
  const toast = useToast()
  // Drafts are per account, so another account on this device is never offered this one.
  const { accountId } = useWorkspace()
  const draftKey = `nexus.draft.${accountId || 'local'}.note.${note.id}`
  const [mode, setMode] = useState(() => (note.body ? 'preview' : 'write'))
  const [confirm, setConfirm] = useState(null)
  const [draft, setDraft] = useState(() => {
    const d = readDraft(draftKey)
    return d && d.at > (note.updatedAt || 0) && !sameNote(d.v, toEditable(note)) ? d : null
  })

  const { value, setValue, status, error, flush, externalChange, acceptExternal, dismissExternal } = useAutosave({
    remote: note,
    toEditable,
    isEqual: sameNote,
    draftKey,
    save: (v) => updateNote(note.id, { ...v, tags: cleanTags(v.tags) }),
  })

  useEffect(() => {
    if (draft) setMode('write')
  }, [draft])

  const set = (patch) => setValue((prev) => ({ ...prev, ...patch }))
  const source = safeUrl(value.source)
  const words = value.body.trim() ? value.body.trim().split(/\s+/).length : 0

  const run = async (fn, msg) => {
    try {
      await flush()
      await fn()
      if (msg) toast.success(msg)
    } catch (err) {
      toast.error('Something went wrong', { description: err.message })
    }
  }

  return (
    <Panel className="flex h-full min-h-[28rem] flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b hairline px-3 py-2">
        <Button variant="ghost" size="sm" className="lg:hidden" onClick={() => onNavigate('vault')}>
          <ArrowLeft size={14} /> Notes
        </Button>
        <SegmentedControl
          value={mode}
          onChange={setMode}
          options={[
            { value: 'write', label: 'Write' },
            { value: 'preview', label: 'Preview' },
          ]}
        />
        <span className={cn('text-[0.625rem]', status === 'error' ? 'text-danger' : 'text-faint')} role="status" aria-live="polite">
          {status === 'saved' ? 'Saved' : status === 'saving' ? 'Saving…' : status === 'pending' ? 'Unsaved changes' : `Not saved: ${error}`}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <IconBtn label={note.pinned ? 'Unpin' : 'Pin to top'} onClick={() => run(() => updateNote(note.id, { pinned: !note.pinned }))}>
            {note.pinned ? <PinOff size={14} /> : <Pin size={14} />}
          </IconBtn>
          <IconBtn label={note.archived ? 'Restore from archive' : 'Archive'} onClick={() => run(() => updateNote(note.id, { archived: !note.archived }), note.archived ? 'Note restored' : 'Note archived')}>
            {note.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
          </IconBtn>
          <IconBtn label="Delete note" danger onClick={() => setConfirm('delete')}>
            <Trash2 size={14} />
          </IconBtn>
        </div>
      </div>

      {draft && (
        <div className="flex flex-wrap items-center gap-2 border-b border-warn/30 bg-warn/10 px-4 py-2 text-2xs text-warn">
          <span className="flex-1">An unsaved draft from {new Date(draft.at).toLocaleString()} was found for this note.</span>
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
          <span className="flex-1">This note was changed on another device while you were editing. Your text is kept and will be saved.</span>
          <Button size="xs" variant="secondary" onClick={acceptExternal}>
            Load their version
          </Button>
          <Button size="xs" variant="ghost" onClick={dismissExternal}>
            Keep mine
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <input
          value={value.title}
          onChange={(e) => set({ title: e.target.value })}
          maxLength={300}
          aria-label="Note title"
          placeholder="Untitled"
          className="w-full bg-transparent text-xl font-semibold tracking-tight text-ink placeholder:text-faint focus:outline-none"
        />
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Input aria-label="Category" list="vault-categories" maxLength={64} placeholder="Category" value={value.category} onChange={(e) => set({ category: e.target.value })} className="h-8 text-2xs" />
          <datalist id="vault-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <Input aria-label="Tags (comma separated)" placeholder="Tags, comma separated" value={value.tags} onChange={(e) => set({ tags: e.target.value })} className="h-8 text-2xs" />
          <div className="relative">
            <LinkIcon size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <Input aria-label="Source or reference URL" placeholder="Source / reference" maxLength={2000} value={value.source} onChange={(e) => set({ source: e.target.value })} className="h-8 pl-7 text-2xs" />
          </div>
        </div>
        <Input aria-label="Summary" placeholder="One-line summary (optional, shown in the list)" maxLength={1000} value={value.summary} onChange={(e) => set({ summary: e.target.value })} className="mt-2 h-8 text-2xs" />

        <div className="mt-4">
          {mode === 'write' ? (
            <Textarea
              aria-label="Note content (Markdown)"
              value={value.body}
              onChange={(e) => set({ body: e.target.value })}
              rows={18}
              maxLength={200000}
              placeholder={'Write in Markdown…\n\n# Heading\n- list item\n**bold**, *italic*, `code`, [link](https://example.com)'}
              className="min-h-[18rem] resize-y font-mono text-[0.8125rem]"
            />
          ) : value.body.trim() ? (
            <Markdown source={value.body} />
          ) : (
            <p className="text-2xs text-faint">Nothing written yet. Switch to Write to add content.</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t hairline px-4 py-2 text-[0.625rem] text-faint">
        <span>{words} words</span>
        <span>Created {new Date(note.createdAt).toLocaleDateString()}</span>
        <span>Edited {new Date(note.updatedAt).toLocaleString()}</span>
        {source && (
          <a href={source} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-accent hover:underline">
            <LinkIcon size={10} /> Open source
          </a>
        )}
        {note.archived && <Badge tone="neutral">Archived</Badge>}
        {mode === 'preview' && (
          <button type="button" onClick={() => setMode('write')} className="ml-auto inline-flex items-center gap-1 text-accent hover:underline">
            <Pencil size={10} /> Edit
          </button>
        )}
        {mode === 'write' && (
          <button type="button" onClick={() => setMode('preview')} className="ml-auto inline-flex items-center gap-1 text-accent hover:underline">
            <Eye size={10} /> Preview
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        title="Delete this note?"
        message={`"${note.title || 'Untitled'}" will be permanently deleted on every device. Archive it instead to hide it but keep it.`}
        confirmLabel="Delete note"
        onConfirm={async () => {
          await deleteNote(note.id)
          discardDraft(draftKey)
          toast.success('Note deleted')
          onNavigate('vault')
        }}
      />
    </Panel>
  )
}

function IconBtn({ label, onClick, danger, children }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className={cn('rounded-lg p-1.5 text-faint transition-colors', danger ? 'hover:bg-danger/12 hover:text-danger' : 'hover:bg-line/10 hover:text-ink')}>
      {children}
    </button>
  )
}
