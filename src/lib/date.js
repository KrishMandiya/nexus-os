/** Local-date helpers. All date keys are "YYYY-MM-DD" in the user's local timezone. */

export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

export function dateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function todayKey() {
  return dateKey(new Date())
}

export function parseKey(key) {
  if (!key) return null
  const [y, m, d] = String(key).split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d)
}

export function addDays(date, days) {
  const d = new Date(date instanceof Date ? date.getTime() : date)
  d.setDate(d.getDate() + days)
  return d
}

export function addDaysKey(key, days) {
  const d = parseKey(key)
  return d ? dateKey(addDays(d, days)) : null
}

export function diffDays(aKey, bKey) {
  const a = parseKey(aKey)
  const b = parseKey(bKey)
  if (!a || !b) return 0
  return Math.round((a - b) / 86400000)
}

/** Monday-based start of week. */
export function startOfWeek(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const shift = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - shift)
  return d
}

export function endOfWeek(date = new Date()) {
  return addDays(startOfWeek(date), 6)
}

export function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export function lastNDays(n, endDate = new Date()) {
  const out = []
  for (let i = n - 1; i >= 0; i -= 1) out.push(addDays(endDate, -i))
  return out
}

export function formatLongDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  return d.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

export function formatShortDate(date) {
  const d = date instanceof Date ? date : parseKey(date)
  if (!d) return ''
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function formatTime(date) {
  const d = date instanceof Date ? date : new Date(date)
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

export function greetingFor(date = new Date()) {
  const h = date.getHours()
  if (h < 5) return 'Still up'
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  if (h < 21) return 'Good evening'
  return 'Good night'
}

/** "Today" | "Tomorrow" | "Yesterday" | "in 4 days" | "3 days overdue" | "Mar 12" */
export function dueLabel(key, today = todayKey()) {
  if (!key) return null
  const delta = diffDays(key, today)
  if (delta === 0) return 'Today'
  if (delta === 1) return 'Tomorrow'
  if (delta === -1) return 'Yesterday'
  if (delta > 1 && delta <= 6) return `in ${delta} days`
  if (delta < -1 && delta >= -6) return `${Math.abs(delta)} days overdue`
  return formatShortDate(key)
}

export function isOverdue(key, today = todayKey()) {
  return Boolean(key) && diffDays(key, today) < 0
}

export function minutesFromTimeInput(value) {
  if (!value || !value.includes(':')) return null
  const [h, m] = value.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return h * 60 + m
}
