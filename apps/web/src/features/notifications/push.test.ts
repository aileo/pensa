import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, json } from '../../api'
import { reconcilePushAccount } from './push'

vi.mock('../../api', async original => ({ ...await original<typeof import('../../api')>(), api: vi.fn() }))

const payload = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/existing-device',
  keys: { p256dh: 'public-key', auth: 'auth-key' },
}
const unsubscribe = vi.fn()
const requestPermission = vi.fn()
beforeEach(() => {
  vi.mocked(api).mockReset()
  unsubscribe.mockReset().mockResolvedValue(true)
  requestPermission.mockReset()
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
    },
  })
})
afterEach(() => {
  localStorage.removeItem('pensa-push-owner')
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
