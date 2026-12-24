// TestLab 3D offline web app (docs/MASTER_SOP.md · Devices, accessibility and platforms).
// Same-origin GET requests inside this folder only: the app's own files. Nothing is sent anywhere, and project data
// stays in the browser's IndexedDB, never in this cache. The scope is this folder, so it works under a GitHub Pages subpath.
// Each release registers as sw.js?v=<bundle name>; it waits until no page uses the old release, then replaces its cache.
const VERSION = new URL(self.location.href).searchParams.get('v') || 'web'
const CACHE = 'testlab3d-' + VERSION
const PAGE = new URL('./', self.location.href).href
const inScope = url => url.startsWith(PAGE)
const hashed = url => url.startsWith(PAGE + 'assets/')

async function store(cache, url) {
  try {
    const response = await fetch(url, {cache: 'no-cache'})
    if (response.ok) await cache.put(url, response)
  } catch { /* offline: kept for the next visit */ }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    const page = await fetch(PAGE, {cache: 'no-cache'})
    if (!page.ok) throw new Error('Page unavailable')
    const html = await page.clone().text()
    await cache.put(PAGE, page)
    const urls = new Set(['chip.svg', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'].map(u => PAGE + u))
    for (const [, ref] of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) urls.add(PAGE + ref)
    // Models and other unversioned files an earlier release cached are fetched fresh, so offline use keeps working.
    for (const key of await caches.keys())
      if (key.startsWith('testlab3d-') && key !== CACHE)
        for (const request of await (await caches.open(key)).keys())
          if (!hashed(request.url) && request.url !== PAGE) urls.add(request.url)
    await Promise.all([...urls].map(url => store(cache, url)))
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('testlab3d-') && key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})

// The page lists what it loaded before this worker took control, so the first visit is complete offline.
self.addEventListener('message', event => {
  const urls = Array.isArray(event.data?.cache) ? event.data.cache.filter(u => typeof u === 'string' && inScope(u)) : []
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await Promise.all(urls.map(async url => { if (!(await cache.match(url))) await store(cache, url) }))
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || !inScope(request.url)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const key = request.mode === 'navigate' ? PAGE : request.url
    // Hashed bundles never change: cache first. Everything else: network first, so an online visit is always current.
    if (hashed(request.url)) {
      const cached = await cache.match(key)
      if (cached) return cached
    }
    try {
      const response = await fetch(request)
      if (response.ok && response.type === 'basic') await cache.put(key, response.clone())
      return response
    } catch (error) {
      const cached = await cache.match(key)
      if (cached) return cached
      throw error
    }
  })())
})
