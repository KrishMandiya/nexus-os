import clsx from 'clsx'

export function cn(...inputs) {
  return clsx(inputs)
}

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

export function round(n, digits = 0) {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

export function hexToRgbTriplet(hex) {
  const clean = String(hex).replace('#', '').trim()
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null
  const num = parseInt(full, 16)
  return `${(num >> 16) & 255} ${(num >> 8) & 255} ${num & 255}`
}

export function rgbTripletToHex(triplet) {
  const parts = String(triplet).trim().split(/\s+/).map((p) => parseInt(p, 10))
  if (parts.length !== 3 || parts.some((p) => Number.isNaN(p))) return '#6366f1'
  return `#${parts.map((p) => clamp(p, 0, 255).toString(16).padStart(2, '0')).join('')}`
}

/** Darken/lighten an "r g b" triplet by mixing toward black or white. */
export function shiftTriplet(triplet, amount) {
  const parts = String(triplet).trim().split(/\s+/).map((p) => parseInt(p, 10))
  if (parts.length !== 3) return triplet
  const target = amount < 0 ? 0 : 255
  const t = Math.abs(amount)
  return parts.map((p) => Math.round(p + (target - p) * t)).join(' ')
}

export function relativeLuminance(triplet) {
  const [r, g, b] = String(triplet).trim().split(/\s+/).map((p) => parseInt(p, 10) / 255)
  const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function formatMinutes(totalMinutes) {
  const m = Math.max(0, Math.round(totalMinutes))
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  const rem = m % 60
  return rem === 0 ? `${h}h` : `${h}h ${rem}m`
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`
}

export function pluralize(count, singular, plural) {
  return count === 1 ? singular : plural || `${singular}s`
}

export function sortBy(arr, fn) {
  return [...arr].sort((a, b) => {
    const va = fn(a)
    const vb = fn(b)
    if (va === vb) return 0
    return va > vb ? 1 : -1
  })
}
