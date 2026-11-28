import { useSyncExternalStore } from 'react'

/**
 * Service worker registration (production builds only, so the dev server
 * never serves stale cached modules) and the "update ready" signal.
 *
 * A new deploy installs in the background and waits. The app shows an
 * "Update ready" button; clicking it activates the new version and reloads.
 * It never reloads on its own, so nothing being typed is interrupted.
 */

let waiting = null
const listeners = new Set()
const emit = () => listeners.forEach((fn) => fn())

export function registerServiceWorker() {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js')
      const track = (worker) => {
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            waiting = worker
            emit()
          }
        })
      }
      if (reg.waiting && navigator.serviceWorker.controller) {
        waiting = reg.waiting
        emit()
      }
      reg.addEventListener('updatefound', () => reg.installing && track(reg.installing))
      // Check for a new deploy now and then while the app stays open.
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
      let reloading = false
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return
        reloading = true
        window.location.reload()
      })
    } catch (err) {
      console.warn('[nexus] service worker registration failed:', err?.message)
    }
  })
}

export function applyUpdate() {
  waiting?.postMessage('SKIP_WAITING')
}

export function useUpdateReady() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => Boolean(waiting),
  )
}
