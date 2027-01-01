import { addDaysKey, dateKey, parseKey } from './date.js'

/** How many days of focus history the Focus Room shows. */
export const HISTORY_DAYS = 30

/** "Today", "Yesterday", else e.g. "Fri, Nov 27". */
export function dayLabel(key, today) {
  if (key === today) return 'Today'
  if (key === addDaysKey(today, -1)) return 'Yesterday'
  const date = parseKey(key)
  return date ? date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : ''
}

/**
 * Groups sessions by the local day they ended, newest day first and newest
 * session first within a day. Each day carries its focus total (breaks
 * excluded) and how many focus sessions it had.
 */
export function groupSessionsByDay(sessions, today) {
  const days = new Map()
  for (const s of sessions) {
    const key = dateKey(new Date(s.endedAt))
    // An endedAt outside the Date range has no calendar day ("NaN-NaN-NaN"); leave it out.
    if (!parseKey(key)) continue
    if (!days.has(key)) days.set(key, { key, label: dayLabel(key, today), sessions: [], focusSec: 0, focusCount: 0 })
    const day = days.get(key)
    day.sessions.push(s)
    if (s.kind !== 'break') {
      day.focusSec += s.seconds || 0
      day.focusCount += 1
    }
  }
  const list = [...days.values()].sort((a, b) => (a.key < b.key ? 1 : -1))
  for (const day of list) day.sessions.sort((a, b) => b.endedAt - a.endedAt)
  return list
}
