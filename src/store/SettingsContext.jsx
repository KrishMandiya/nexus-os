import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { DEFAULT_SETTINGS, db, setSetting as persistSetting } from '../lib/db.js'
import { DEVICE_PREF_KEYS, loadDevicePrefs, saveDevicePref } from '../lib/devicePrefs.js'
import { relativeLuminance, shiftTriplet } from '../lib/utils.js'

/* ------------------------------------------------------------------ */
/* Device preferences (theme, accent, layout) — available before login */
/* ------------------------------------------------------------------ */

const DevicePrefsContext = createContext(null)

function applyTheme(theme) {
  const root = document.documentElement
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#08090c' : '#f8f9fb')
  return dark
}

function applyAccent(triplet, dark) {
  const root = document.documentElement
  const hover = dark ? shiftTriplet(triplet, 0.14) : shiftTriplet(triplet, -0.12)
  const accentInk = relativeLuminance(triplet) > 0.45 ? '17 20 26' : '255 255 255'
  root.style.setProperty('--c-accent', triplet)
  root.style.setProperty('--c-accent-hover', hover)
  root.style.setProperty('--c-accent-ink', accentInk)
}

export function DevicePrefsProvider({ children }) {
  const [prefs, setPrefs] = useState(loadDevicePrefs)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystemDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const dark = useMemo(() => applyTheme(prefs.theme), [prefs.theme, systemDark]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    applyAccent(prefs.accent, dark)
  }, [prefs.accent, dark])

  const setPref = useCallback((key, value) => {
    saveDevicePref(key, value)
    setPrefs((prev) => ({ ...prev, [key]: value }))
  }, [])

  const value = useMemo(() => ({ prefs, setPref, dark }), [prefs, setPref, dark])
  return <DevicePrefsContext.Provider value={value}>{children}</DevicePrefsContext.Provider>
}

export function useDevicePrefs() {
  const ctx = useContext(DevicePrefsContext)
  if (!ctx) throw new Error('useDevicePrefs must be used inside DevicePrefsProvider')
  return ctx
}

/* ------------------------------------------------------------------ */
/* Settings = account-wide (synced) + device prefs, one API            */
/* ------------------------------------------------------------------ */

const SettingsContext = createContext(null)

export function SettingsProvider({ children }) {
  const { prefs, setPref, dark } = useDevicePrefs()
  // Live query: a change made on another device appears here as soon as it syncs.
  const rows = useLiveQuery(() => db.settings.toArray(), [])

  const settings = useMemo(() => {
    const account = {}
    for (const row of rows || []) account[row.id] = row.value
    return { ...DEFAULT_SETTINGS, ...account, ...prefs }
  }, [rows, prefs])

  const update = useCallback(
    async (patch) => {
      const writes = []
      for (const [key, value] of Object.entries(patch)) {
        if (DEVICE_PREF_KEYS.has(key)) setPref(key, value)
        else writes.push(persistSetting(key, value))
      }
      await Promise.all(writes)
    },
    [setPref],
  )

  const setSetting = useCallback((key, value) => update({ [key]: value }), [update])

  const value = useMemo(
    () => ({ settings, setSetting, update, ready: rows !== undefined, dark }),
    [settings, setSetting, update, rows, dark],
  )
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings() {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider')
  return ctx
}
