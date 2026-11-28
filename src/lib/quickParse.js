import { addDays, addDaysKey, dateKey, todayKey } from './date.js'

const DAY_NAMES = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5, sat: 6, saturday: 6,
}

const PRIORITIES = { urgent: 'urgent', high: 'high', medium: 'medium', normal: 'medium', low: 'low' }

/**
 * Rule-based quick-capture parser.
 *   !urgent / !high / !low     -> priority
 *   #Work                      -> category + tag
 *   today / tomorrow / fri     -> due date
 *   ~45m / ~2h                 -> estimate
 *   HH:MM at the end           -> due time
 */
export function parseQuickInput(raw) {
  let text = String(raw || '')
  const result = { title: '', priority: null, category: null, tags: [], due: null, dueTime: null, estimateMinutes: null }

  text = text.replace(/!(urgent|high|medium|normal|low)\b/gi, (_, p) => {
    result.priority = PRIORITIES[p.toLowerCase()]
    return ' '
  })

  text = text.replace(/~(\d+(?:\.\d+)?)\s*(m|min|mins|h|hr|hrs)\b/gi, (_, n, unit) => {
    const value = parseFloat(n)
    result.estimateMinutes = Math.round(unit.toLowerCase().startsWith('h') ? value * 60 : value)
    return ' '
  })

  text = text.replace(/#([\p{L}\p{N}_-]+)/gu, (_, tag) => {
    const clean = tag.trim()
    if (!result.category) result.category = clean
    if (!result.tags.includes(clean)) result.tags.push(clean)
    return ' '
  })

  // Explicit ISO date
  text = text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => {
    result.due = `${y}-${m}-${d}`
    return ' '
  })

  // Relative words
  text = text.replace(/\b(today|tonight|tomorrow|tmrw)\b/gi, (word) => {
    const w = word.toLowerCase()
    result.due = w === 'today' || w === 'tonight' ? todayKey() : addDaysKey(todayKey(), 1)
    return ' '
  })

  text = text.replace(/\b(next\s+)?([a-z]{3,9})\b/gi, (match, next, name) => {
    const key = DAY_NAMES[name.toLowerCase()]
    if (key === undefined) return match
    const now = new Date()
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    let delta = (key - target.getDay() + 7) % 7
    if (next || delta === 0) delta += 7
    result.due = dateKey(addDays(target, delta))
    return ' '
  })

  // Due time (only when a due date was captured, otherwise it is part of the title)
  text = text.replace(/\b(?:at|@)\s*(\d{1,2}):(\d{2})\s*(am|pm)?\b/gi, (_, h, m, mer) => {
    let hour = parseInt(h, 10)
    if (mer) {
      const isPm = mer.toLowerCase() === 'pm'
      if (hour === 12) hour = 0
      if (isPm) hour += 12
    }
    if (hour > 23) return ' '
    result.dueTime = `${String(hour).padStart(2, '0')}:${m}`
    if (!result.due) result.due = todayKey()
    return ' '
  })

  result.title = text.replace(/\s{2,}/g, ' ').trim()
  return result
}

export function describeParsed(p) {
  const bits = []
  if (p.priority) bits.push(p.priority)
  if (p.due) bits.push(p.due === todayKey() ? 'today' : p.due)
  if (p.dueTime) bits.push(`at ${p.dueTime}`)
  if (p.estimateMinutes) bits.push(`${p.estimateMinutes}m`)
  if (p.category) bits.push(`#${p.category}`)
  return bits
}
