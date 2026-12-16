import { api, json } from '../../api'

const ownerKey = 'pensa-push-owner'
const storedOwner = () => {
  try { return localStorage.getItem(ownerKey) }
  catch { console.warn('Push device ownership cannot be read from browser storage.'); return null }
}
const storeOwner = (userId?: string) => {
  try { if (userId) localStorage.setItem(ownerKey, userId); else localStorage.removeItem(ownerKey) }
  catch { console.warn('Push device ownership cannot be saved in browser storage.') }
}
export const supportsPush = () => window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export async function currentSubscription() {
  if (!supportsPush()) return null
  const registration = await navigator.serviceWorker.getRegistration('/')
  return registration?.pushManager.getSubscription() ?? null
}
function subscriptionPayload(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('Push subscription is incomplete')
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }
}
export async function registeredDevice(userId: string) {
  if (!supportsPush() || Notification.permission !== 'granted' || storedOwner() !== userId) return false
  const subscription = await currentSubscription()
  if (!subscription) return false
  const result = await api<{ registered: boolean }>('/notifications/subscriptions/status', json('POST', { endpoint: subscription.endpoint }))
  if (!result.registered) await api('/notifications/subscriptions', json('POST', subscriptionPayload(subscription)))
  return true
}
export async function testDevicePush() {
  const subscription = await currentSubscription()
  if (!subscription) throw new Error('No push subscription')
  await api('/notifications/test', json('POST', { endpoint: subscription.endpoint }))
}
export async function reconcilePushAccount(userId: string) {
  if (!supportsPush()) return
  const subscription = await currentSubscription()
  if (subscription && storedOwner() !== userId) {
    if (!(await subscription.unsubscribe())) throw new Error('Push unsubscribe failed')
    storeOwner()
  } else if (subscription) {
    await api('/notifications/subscriptions', json('POST', subscriptionPayload(subscription)))
  }
}
export async function enablePush(userId: string, key: string) {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Push permission not granted')
  const registration = await navigator.serviceWorker.register(
    import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/notification-worker.js',
    { scope: '/', type: import.meta.env.DEV ? 'module' : 'classic' },
  )
  await navigator.serviceWorker.ready
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
  let subscription = await registration.pushManager.getSubscription()
  if (subscription && storedOwner() !== userId) {
    if (!(await subscription.unsubscribe())) throw new Error('Push unsubscribe failed')
    subscription = null
    storeOwner()
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
  await api('/notifications/subscriptions', json('POST', subscriptionPayload(subscription)))
  storeOwner(userId)
}
export async function disableDevicePush() {
  const subscription = await currentSubscription()
  if (subscription) {
    await api('/notifications/subscriptions', json('DELETE', { endpoint: subscription.endpoint }))
    if (!(await subscription.unsubscribe())) throw new Error('Push unsubscribe failed')
  }
  storeOwner()
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/')
    for (const notification of await registration?.getNotifications() ?? []) notification.close()
  }
}
