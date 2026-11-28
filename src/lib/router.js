import { useCallback, useEffect, useState } from 'react'
import { SECTION_MAP } from './nav.js'

/**
 * Tiny hash router: `#/section` or `#/section/param`.
 * Hash routes work on any static host (no server rewrites needed), keep the
 * browser back/forward buttons meaningful and never reload the page.
 */

export function parseHash(hash = window.location.hash) {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  const section = SECTION_MAP[parts[0]] ? parts[0] : 'command'
  return { section, param: SECTION_MAP[parts[0]] ? parts[1] ?? null : null }
}

export function hrefFor(section, param) {
  return `#/${section}${param ? `/${encodeURIComponent(param)}` : ''}`
}

export function navigate(section, param = null, { replace = false } = {}) {
  const href = hrefFor(section, param)
  if (window.location.hash === href) return
  if (replace) window.history.replaceState(null, '', href)
  else window.history.pushState(null, '', href)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseHash())
  useEffect(() => {
    const onChange = () => setRoute(parseHash())
    window.addEventListener('hashchange', onChange)
    window.addEventListener('popstate', onChange)
    // Normalise unknown or empty hashes once.
    if (window.location.hash !== hrefFor(route.section, route.param)) {
      window.history.replaceState(null, '', hrefFor(route.section, route.param))
    }
    return () => {
      window.removeEventListener('hashchange', onChange)
      window.removeEventListener('popstate', onChange)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const go = useCallback((section, param = null, opts) => navigate(section, param, opts), [])
  return { ...route, go }
}
