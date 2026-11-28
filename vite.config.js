import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

/** Emits sw.js with this build's file list and a unique cache version. */
function serviceWorker() {
  return {
    name: 'nexus-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'sw.js')
      const precache = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon.svg', ...files.map((f) => `/${f}`)]
      const template = readFileSync(new URL('./build/sw-template.js', import.meta.url), 'utf8')
      const version = `${pkg.version}-${Date.now().toString(36)}`
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify([...new Set(precache)], null, 2)),
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: {
    port: 5173,
    open: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Firebase must load before sign-in; split vendors into stable chunks so
    // a release only invalidates the app code, not every library.
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Vite normalises module ids to forward slashes on every OS.
          if (!id.includes('/node_modules/')) return undefined
          const pkg = id.split('/node_modules/').pop()
          const name = pkg.startsWith('@') ? pkg.split('/').slice(0, 2).join('/') : pkg.split('/')[0]
          if (name === 'firebase' || name.startsWith('@firebase/')) return 'vendor-firebase'
          if (['react', 'react-dom', 'scheduler'].includes(name)) return 'vendor-react'
          if (['framer-motion', 'motion-dom', 'motion-utils'].includes(name)) return 'vendor-motion'
          if (name === 'lucide-react') return 'vendor-icons'
          if (name === 'dexie' || name === 'dexie-react-hooks') return 'vendor-dexie'
          return undefined
        },
      },
    },
  },
  test: {
    include: ['tests/unit/**/*.test.{js,jsx}'],
    environment: 'node',
    setupFiles: ['tests/unit/setup.js'],
  },
})
