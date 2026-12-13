import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, json } from '../../api'
import { enablePush, reconcilePushAccount } from './push'

vi.mock('../../api', async original => ({ ...await original<typeof import('../../api')>(), api: vi.fn() }))

const payload = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/existing-device',
  keys: { p256dh: 'public-key', auth: 'auth-key' },
}
const unsubscribe = vi.fn()
const requestPermission = vi.fn()
const register = vi.fn()
beforeEach(() => {
  vi.mocked(api).mockReset()
  unsubscribe.mockReset().mockResolvedValue(true)
  requestPermission.mockReset()
  register.mockReset()
  localStorage.setItem('pensa-push-owner', 'viewer')
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { requestPermission })
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: vi.fn().mockResolvedValue({
        pushManager: {
          getSubscription: vi.fn().mockResolvedValue({
            endpoint: payload.endpoint, toJSON: () => payload, unsubscribe,
          }),
        },
      }),
      register,
      ready: Promise.resolve(),
    },
  })
})
afterEach(() => {
  localStorage.removeItem('pensa-push-owner')
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('rebinds an existing same-account device to the authenticated session without prompting or changing preferences', async () => {
  await reconcilePushAccount('viewer')
  expect(api).toHaveBeenCalledExactlyOnceWith('/notifications/subscriptions', json('POST', payload))
  expect(requestPermission).not.toHaveBeenCalled()
  expect(unsubscribe).not.toHaveBeenCalled()
})

it('unsubscribes a different account instead of transferring its device to the new account', async () => {
  await reconcilePushAccount('another-viewer')
  expect(unsubscribe).toHaveBeenCalledOnce()
  expect(api).not.toHaveBeenCalled()
  expect(requestPermission).not.toHaveBeenCalled()
  expect(localStorage.getItem('pensa-push-owner')).toBeNull()
})

it('surfaces a failed session refresh without removing the existing browser subscription', async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error('Subscription refresh failed'))
  await expect(reconcilePushAccount('viewer')).rejects.toThrow('Subscription refresh failed')
  expect(unsubscribe).not.toHaveBeenCalled()
  expect(localStorage.getItem('pensa-push-owner')).toBe('viewer')
})

it('registers the PWA worker as a module in development before enabling push', async () => {
  vi.stubEnv('DEV', true)
  requestPermission.mockResolvedValue('granted')
  const registration = {
    pushManager: {
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn().mockResolvedValue({ toJSON: () => payload }),
    },
  }
  register.mockResolvedValue(registration)
  vi.mocked(api).mockResolvedValue(undefined)

  await enablePush('viewer', 'AQID')

  expect(register).toHaveBeenCalledExactlyOnceWith('/dev-sw.js?dev-sw', { scope: '/', type: 'module' })
})
