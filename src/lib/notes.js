import { db } from './db.js'
import { uid } from './utils.js'

/**
 * Knowledge Vault notes.
 * note = { id, title, body (Markdown), summary, category, tags[], source, pinned, archived }
 */

export const NOTE_LIMITS = { title: 300, body: 200000, summary: 1000, source: 2000, tags: 20, tag: 32, category: 64 }

export function cleanTags(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(',')
  return [...new Set(list.map((t) => String(t).trim().replace(/^#/, '')).filter(Boolean))]
}

export function validateNote(n) {
  if (String(n.title || '').length > NOTE_LIMITS.title) throw new Error('Keep the title under 300 characters.')
  if (String(n.body || '').length > NOTE_LIMITS.body) throw new Error('This note is too long (200,000 characters maximum). Split it into several notes.')
  if (String(n.summary || '').length > NOTE_LIMITS.summary) throw new Error('Keep the summary under 1,000 characters.')
  if (String(n.source || '').length > NOTE_LIMITS.source) throw new Error('The source is too long.')
  if ((n.tags || []).length > NOTE_LIMITS.tags) throw new Error('Use at most 20 tags.')
  if ((n.tags || []).some((t) => t.length > NOTE_LIMITS.tag)) throw new Error('Each tag must be 32 characters or fewer.')
  if (String(n.category || '').length > NOTE_LIMITS.category) throw new Error('The category name is too long.')
  if (!String(n.title || '').trim() && !String(n.body || '').trim()) throw new Error('A note needs a title or some content.')
}

const FIELDS = ['title', 'body', 'summary', 'category', 'tags', 'source', 'pinned', 'archived']

export async function addNote(data = {}) {
  const note = { id: uid(), title: '', body: '', summary: '', category: '', tags: [], source: '', pinned: false, archived: false }
  for (const f of FIELDS) if (data[f] !== undefined) note[f] = data[f]
  note.tags = cleanTags(note.tags)
  validateNote(note)
  await db.notes.add(note)
  return note.id
}

export async function updateNote(id, changes) {
  const clean = {}
  for (const f of FIELDS) if (changes[f] !== undefined) clean[f] = changes[f]
  if (clean.tags) clean.tags = cleanTags(clean.tags)
  const current = await db.notes.get(id)
  if (!current) throw new Error('This note no longer exists.')
  validateNote({ ...current, ...clean })
  await db.notes.update(id, clean)
}

export async function deleteNote(id) {
  await db.notes.delete(id)
}

/** Case-insensitive search across title, body, summary, tags and category. */
export function matchesNote(note, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return q.split(/\s+/).every(
    (word) =>
      note.title?.toLowerCase().includes(word) ||
      note.body?.toLowerCase().includes(word) ||
      note.summary?.toLowerCase().includes(word) ||
      note.category?.toLowerCase().includes(word) ||
      (note.tags || []).some((t) => t.toLowerCase().includes(word.replace(/^#/, ''))),
  )
}
