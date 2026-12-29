// Retires the /knowledge/ scope of the standalone knowledge app. It served this URL as
// its worker with cache `knowledge-v1`; knowledge is now a module of the shell, and an installed copy
// would otherwise keep answering navigations from that cache with the old bundle. Keep this file at
// this exact path: the browser re-checks the registered script URL, and once it starts returning the
// SPA's index.html the update fails and the old worker stays. No fetch handler, so nothing is
// answered from cache.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await Promise.all((await caches.keys()).map((key) => caches.delete(key)))
      await self.registration.unregister()
      const windows = await self.clients.matchAll({ type: 'window' })
      windows.forEach((client) => client.navigate(client.url))
    })(),
  )
})
