import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// Writes dist/sw.js (the service worker) from pwa/sw.js, filling in the list of
// files this build produced, so the installed app can work offline.
// The big AI runtime files (.wasm, ort.*) are left out of the install download;
// they are cached the first time background removal actually uses them.
function serviceWorker(): Plugin {
  return {
    name: 'snipnstick-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle)
        .filter((f) => !f.endsWith('.wasm') && !f.endsWith('.map') && !/ort\..*\.m?js$/.test(f))
        .map((f) => '/' + f)
      const precache = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-180.png', '/icon-192.png', '/icon-512.png', ...built]
      const template = readFileSync(new URL('./pwa/sw.js', import.meta.url), 'utf8')
      // New version whenever the file list or the worker itself changes.
      const version = createHash('sha256').update(precache.join('\n') + template).digest('hex').slice(0, 12)
      const source = template
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(precache, null, 2))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    }
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorker()],
})
