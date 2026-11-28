/**
 * Device-specific preferences. These describe how *this* screen should look
 * and behave, so they are stored in localStorage and never synchronised:
 * a phone can follow the system theme while the laptop stays dark.
 * Account-wide settings (work hours, timer lengths, targets…) live in the
 * synced `settings` table instead.
 */

const PREFIX = 'nexus.device.'

export const DEFAULT_DEVICE_PREFS = {
  theme: 'dark', // 'dark' | 'light' | 'system'
  accent: '99 102 241', // "r g b"
  sidebarCollapsed: false,
  plannerView: 'full', // 'full' | 'work' | 'custom'
  plannerCustomStart: '07:00',
  plannerCustomEnd: '22:00',
}

export const DEVICE_PREF_KEYS = new Set(Object.keys(DEFAULT_DEVICE_PREFS))

export function loadDevicePrefs() {
  const out = { ...DEFAULT_DEVICE_PREFS }
  try {
    for (const key of DEVICE_PREF_KEYS) {
      const raw = window.localStorage.getItem(PREFIX + key)
      if (raw !== null) out[key] = JSON.parse(raw)
    }
  } catch {
    /* storage unavailable (private mode) — defaults are fine */
  }
  return out
}

export function saveDevicePref(key, value) {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    /* storage unavailable — the preference applies for this session only */
  }
}
