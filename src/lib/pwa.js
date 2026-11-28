/**
 * Registers the service worker (public/sw.js) in production builds only, so
 * the dev server never serves stale cached modules.
 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('[nexus] service worker registration failed:', err?.message)
    })
  })
}
