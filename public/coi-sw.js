// Cross-origin isolation for static hosts that cannot send response headers (e.g. GitHub Pages).
// Isolation lets the natural-voice worker use WebAssembly threads. This worker only adds three
// headers to same-origin responses; it caches nothing and leaves other origins untouched.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  const r = e.request
  if (new URL(r.url).origin !== self.location.origin) return
  if (r.cache === 'only-if-cached' && r.mode !== 'same-origin') return
  e.respondWith(
    fetch(r).then((res) => {
      if (res.status === 0 || res.type === 'opaqueredirect') return res
      const h = new Headers(res.headers)
      h.set('Cross-Origin-Opener-Policy', 'same-origin')
      h.set('Cross-Origin-Embedder-Policy', 'credentialless')
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
    }),
  )
})
