// Loaded by Workbox. Only the tab holding the account lock listens for this message.
self.addEventListener('notificationclick', (event) => {
  const { to } = event.notification.data || {}
  if (!/^\/(chat\/[a-f0-9]{64}|friends\?tab=requests|settings\/permissions)$/.test(to)) return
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
