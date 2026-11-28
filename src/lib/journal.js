import { db } from './db.js'
import { cleanTags } from './notes.js'

/**
 * Journal — one primary entry per calendar day (the entry id *is* the date),
 * so writing on two devices on the same day edits the same entry instead of
 * creating duplicates.
 *
 * entry = { id: 'YYYY-MM-DD', date, title, content, mood, tags[], category,
 *           prompts: { wentWell, improve, accomplishment, lessons, tomorrow } }
 */

export const MOODS = [
  { id: 'great', label: 'Great', emoji: '😄', color: '#10b981' },
  { id: 'good', label: 'Good', emoji: '🙂', color: '#84cc16' },
  { id: 'okay', label: 'Okay', emoji: '😐', color: '#f59e0b' },
  { id: 'low', label: 'Low', emoji: '😕', color: '#f97316' },
  { id: 'bad', label: 'Bad', emoji: '😞', color: '#f43f5e' },
]
export const MOOD_MAP = Object.fromEntries(MOODS.map((m) => [m.id, m]))

export const PROMPTS = [
  { id: 'wentWell', label: 'What went well?' },
  { id: 'improve', label: 'What could have gone better?' },
  { id: 'accomplishment', label: 'Biggest accomplishment' },
  { id: 'lessons', label: 'Lessons learned' },
  { id: 'tomorrow', label: 'Focus for tomorrow' },
]

export function emptyEntry(date) {
  return { id: date, date, title: '', content: '', mood: null, tags: [], category: '', prompts: {} }
}

export function hasContent(e) {
  return Boolean(e && (e.title?.trim() || e.content?.trim() || e.mood || (e.tags || []).length || Object.values(e.prompts || {}).some((v) => String(v || '').trim())))
}

export function validateEntry(e) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || e.id !== e.date) throw new Error('Invalid journal date.')
  if (String(e.title || '').length > 300) throw new Error('Keep the title under 300 characters.')
  if (String(e.content || '').length > 100000) throw new Error('This entry is too long (100,000 characters maximum).')
  if (e.mood && !MOOD_MAP[e.mood]) throw new Error('Unknown mood.')
  if ((e.tags || []).length > 20) throw new Error('Use at most 20 tags.')
  for (const v of Object.values(e.prompts || {})) if (String(v || '').length > 10000) throw new Error('A reflection answer is too long.')
}

/** Creates or replaces the entry for a date. Saving an empty entry deletes it. */
export async function saveEntry(entry) {
  const clean = {
    id: entry.date,
    date: entry.date,
    title: entry.title || '',
    content: entry.content || '',
    mood: entry.mood || null,
    tags: cleanTags(entry.tags),
    category: (entry.category || '').trim(),
    prompts: Object.fromEntries(PROMPTS.map((p) => [p.id, String(entry.prompts?.[p.id] || '')]).filter(([, v]) => v)),
  }
  validateEntry(clean)
  if (!hasContent(clean)) {
    await db.journal.delete(clean.id)
    return null
  }
  await db.journal.put(clean)
  return clean.id
}

export async function deleteEntry(date) {
  await db.journal.delete(date)
}

export function matchesEntry(e, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const hay = [e.title, e.content, e.category, ...(e.tags || []), ...Object.values(e.prompts || {})].join(' ').toLowerCase()
  return q.split(/\s+/).every((w) => hay.includes(w.replace(/^#/, '')))
}

export function entryText(e) {
  return [e.title, e.content, ...PROMPTS.map((p) => e.prompts?.[p.id])].filter(Boolean).join(' ')
}
