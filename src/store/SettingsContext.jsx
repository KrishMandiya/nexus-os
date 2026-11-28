import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { DEFAULT_SETTINGS, getAllSettings, setSetting as persistSetting } from '../lib/db.js'
import { relativeLuminance, shiftTriplet } from '../lib/utils.js'

const SettingsContext = createContext(null)

function applyTheme(theme) {
  const root = document.documentElement
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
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

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    getAllSettings().then((loaded) => {
      if (!alive) return
      setSettings(loaded)
      setReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  const dark = useMemo(() => applyTheme(settings.theme), [settings.theme, ready])

  useEffect(() => {
    applyAccent(settings.accent || DEFAULT_SETTINGS.accent, dark)
  }, [settings.accent, dark])

  useEffect(() => {
    if (settings.theme !== 'system') return undefined
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme('system')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [settings.theme])

  const update = useCallback(async (patch) => {
    const entries = Object.entries(patch)
    setSettings((prev) => {
      const next = { ...prev }
      for (const [k, v] of entries) next[k] = v
      return next
    })
    await Promise.all(entries.map(([k, v]) => persistSetting(k, v)))
  }, [])

  const setSetting = useCallback(async (key, value) => {
    await update({ [key]: value })
  }, [update])

  const value = useMemo(() => ({ settings, setSetting, update, ready, dark }), [settings, setSetting, update, ready, dark])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings() {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider')
  return ctx
}
