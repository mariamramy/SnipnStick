// SnipNStick service worker. Built by the plugin in vite.config.ts, which
// fills in VERSION and PRECACHE (the list of files from this build).
//
// What it does:
//  - Install: download the whole app (HTML, JS, CSS, icons) into a cache, so
//    the app opens with no internet, like an installed app.
//  - Navigation (opening a page): try the network first so updates arrive,
//    fall back to the cached index.html when offline.
//  - Other files: cache first. Build files have a content hash in their name,
//    so a cached copy can never be stale.
//  - The background-removal AI model (fetched from IMG.LY's CDN on first use)
//    is cached too, so background removal also works offline afterwards.
// Your stickers are NOT in here: they live in IndexedDB, which this file never touches.

const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__
const APP_CACHE = `snipnstick-app-${VERSION}`
const RUNTIME_CACHE = 'snipnstick-runtime-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('snipnstick-app-') && k !== APP_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

async function cacheFirst(request) {
  // ignoreVary: hosts often send "Vary: Origin", and module scripts are requested
  // with an Origin header the install download didn't have. Without this, nothing matches.
  const cached = await caches.match(request, { ignoreVary: true })
  if (cached) return cached
  const response = await fetch(request)
  // Only keep complete, successful responses (opaque CDN responses are status 0).
  if (response.ok || response.type === 'opaque') {
    const cache = await caches.open(RUNTIME_CACHE)
    cache.put(request, response.clone())
  }
  return response
}

async function networkFirstPage(request) {
  try {
    return await fetch(request)
  } catch {
    return (await caches.match('/', { ignoreVary: true })) || Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(networkFirstPage(request))
    return
  }
  if (url.origin === self.location.origin || url.hostname.endsWith('staticimgly.com')) {
    event.respondWith(cacheFirst(request))
  }
})
