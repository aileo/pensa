import { createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { registerRoute } from 'workbox-routing'
import { isAppNavigation } from './pwa/navigation'

precacheAndRoute(self.__WB_MANIFEST)
registerRoute(
  ({ request, url }) => request.mode === 'navigate'
    && isAppNavigation(url, self.location.origin, import.meta.env.DEV),
  createHandlerBoundToURL('/index.html'),
)

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    try {
      const payload = event.data?.json()
      if (!payload || typeof payload.userId !== 'string') return
      const session = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' })
      if (!session.ok || String((await session.json()).id) !== payload.userId) return
      if (payload.kind === 'test') {
        await self.registration.showNotification('Pensa', {
          body: payload.locale === 'fr' ? 'Les notifications de test fonctionnent sur cet appareil.' : 'Test notifications are working on this device.',
          tag: 'pensa-test', data: { test: true },
        })
        return
      }
      if (typeof payload.notificationId !== 'string') return
      const response = await fetch(`/api/notifications/${encodeURIComponent(payload.notificationId)}`, { credentials: 'include', cache: 'no-store' })
      if (!response.ok) return
      const item = await response.json()
      await self.registration.showNotification(item.title.slice(0, 120), {
        body: item.body.slice(0, 700), tag: String(payload.tag).slice(0, 200),
        data: { notificationId: item.id },
      })
    } catch {
      console.warn('Pensa could not verify the notification recipient; push was not displayed.')
    }
  })())
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  if (event.notification.data?.test === true) {
    event.waitUntil(self.clients.openWindow('/notifications'))
    return
  }
  const id = event.notification.data?.notificationId
  if (typeof id !== 'string') return
  event.waitUntil(self.clients.openWindow(`/notifications?notification=${encodeURIComponent(id)}`))
})
