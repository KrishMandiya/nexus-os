import { useCallback, useEffect, useRef, useState } from 'react'
import { db } from './db.js'

/**
 * Debounced autosave for long-form editors (notes, journal).
 *
 *  - Edits are saved `delay` ms after typing stops, and immediately on
 *    unmount, on tab hide and before unload — nothing typed is dropped.
 *  - While a save is pending, a copy of the draft is kept in localStorage
 *    (`draftKey`) so a crash or closed tab can be recovered.
 *  - `remote` is the stored record. If it changes underneath the editor
 *    (another device) while there are no local edits, the editor follows it;
 *    if there ARE unsaved local edits, the local text is kept and
 *    `externalChange` is raised so the UI can offer to load the other version.
 *
 * Returns { value, setValue, status ('saved'|'pending'|'saving'|'error'),
 *           error, flush, externalChange, acceptExternal, dismissExternal }.
 */
export function useAutosave({ remote, toEditable, save, draftKey, delay = 900, isEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b) }) {
  const [value, setValueState] = useState(() => toEditable(remote))
  const [status, setStatus] = useState('saved')
  const [error, setError] = useState(null)
  const [externalChange, setExternalChange] = useState(null)
  const valueRef = useRef(value)
  const dirtyRef = useRef(false)
  const timerRef = useRef(null)
  const lastSavedRef = useRef(toEditable(remote))
  const saveRef = useRef(save)
  saveRef.current = save
  const savingRef = useRef(Promise.resolve())
  // The account database this editor was opened on. A save that runs after it
  // was closed or swapped for another account's (e.g. the unmount flush on
  // sign-out) is refused and the draft is kept, so it never lands elsewhere.
  const dbRef = useRef(db)

  const writeDraft = (v) => {
    if (!draftKey) return
    try {
      window.localStorage.setItem(draftKey, JSON.stringify({ v, at: Date.now() }))
    } catch {
      /* storage full or unavailable */
    }
  }
  const clearDraft = () => {
    if (!draftKey) return
    try {
      window.localStorage.removeItem(draftKey)
    } catch {
      /* ignore */
    }
  }

  const flush = useCallback(async () => {
    clearTimeout(timerRef.current)
    if (!dirtyRef.current) return savingRef.current
    const snapshot = valueRef.current
    dirtyRef.current = false
    setStatus('saving')
    const run = savingRef.current.then(async () => {
      try {
        if (db !== dbRef.current) throw new Error('Signed out before this could be saved.')
        await saveRef.current(snapshot)
        lastSavedRef.current = snapshot
        if (!dirtyRef.current) {
          setStatus('saved')
          clearDraft()
        }
        setError(null)
      } catch (err) {
        dirtyRef.current = true
        setStatus('error')
        setError(err?.message || 'Could not save.')
      }
    })
    savingRef.current = run
    return run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])

  const setValue = useCallback(
    (updater) => {
      const next = typeof updater === 'function' ? updater(valueRef.current) : updater
      valueRef.current = next
      setValueState(next)
      dirtyRef.current = true
      setStatus('pending')
      writeDraft(next)
      clearTimeout(timerRef.current)
      timerRef.current = setTimeout(flush, delay)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [delay, flush, draftKey],
  )

  // Follow remote changes when there is nothing unsaved locally.
  useEffect(() => {
    const incoming = toEditable(remote)
    if (isEqual(incoming, lastSavedRef.current) || isEqual(incoming, valueRef.current)) return
    if (dirtyRef.current || status === 'saving') {
      setExternalChange(incoming)
      return
    }
    lastSavedRef.current = incoming
    valueRef.current = incoming
    setValueState(incoming)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote])

  // Save on tab hide / unload / unmount.
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush()
    const onUnload = () => flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('beforeunload', onUnload)
      flush()
    }
  }, [flush])

  const acceptExternal = useCallback(() => {
    if (!externalChange) return
    clearTimeout(timerRef.current)
    dirtyRef.current = false
    lastSavedRef.current = externalChange
    valueRef.current = externalChange
    setValueState(externalChange)
    setExternalChange(null)
    setStatus('saved')
    clearDraft()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalChange])

  const dismissExternal = useCallback(() => setExternalChange(null), [])

  return { value, setValue, status, error, flush, externalChange, acceptExternal, dismissExternal }
}

/** Reads a recoverable draft written by useAutosave (or null). */
export function readDraft(draftKey) {
  try {
    const raw = JSON.parse(window.localStorage.getItem(draftKey))
    return raw && raw.v !== undefined ? raw : null
  } catch {
    return null
  }
}

export function discardDraft(draftKey) {
  try {
    window.localStorage.removeItem(draftKey)
  } catch {
    /* ignore */
  }
}
