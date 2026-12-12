// Web Push must show a visible notification even when there are no open windows.
// The payload contains only an opaque route. Contact names and messages stay local.
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    const scope = self.registration.scope
    let payload = {}
    let routes
    try {
      payload = event.data?.json() || {}
      const cache = await caches.open('tp-push-v1')
      routes = await (await cache.match(new URL('push-routes', scope)))?.json()
    } catch { /* Missing cache after a storage eviction: open the inbox. */ }
    const peer = routes?.chats?.[payload.topic]
    const test = payload.test === true
    const to = test ? '/settings/permissions' : /^[a-f0-9]{64}$/.test(peer) ? '/chat/' + peer : '/'
    const fa = routes?.language === 'fa'
    const body = test
      ? (fa ? 'اعلان آزمایشی تلپتی رسید.' : 'Your Telepatty test notification arrived.')
      : (fa ? 'پیام جدید دارید.' : 'You have a new message.')
    await self.registration.showNotification('Telepatty', {
      body, data: { to }, icon: new URL('icons/icon-192.png', scope).href,
      tag: test ? 'telepatty-test' : 'telepatty-incoming', renotify: true,
    })
  })())
})

// Loaded by Workbox. Only the tab holding the account lock listens for this message.
self.addEventListener('notificationclick', (event) => {
  const { to } = event.notification.data || {}
  if (to !== '/' && !/^\/(chat\/[a-f0-9]{64}|friends\?tab=requests|settings\/permissions)$/.test(to)) return
  event.notification.close()
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const app = windows.filter((client) => client.url.startsWith(self.registration.scope))
    if (!app.length) {
      await self.clients.openWindow(new URL(to.slice(1), self.registration.scope).href)
      return
    }
    for (const client of app) client.postMessage({ type: 'telepatty-notification', to })
    await app[0].focus()
  })())
})
