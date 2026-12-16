import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { notificationTypes, type NotificationPreferences } from '../../../../../packages/contracts/src/index'
import { api } from '../../api'
import { LocaleContext } from '../../language-context'
import { NotificationInbox, NotificationSettings } from './Notifications'
import { enablePush, registeredDevice, supportsPush, testDevicePush } from './push'

vi.mock('../../api', async original => ({ ...await original<typeof import('../../api')>(), api: vi.fn() }))
vi.mock('./push', () => ({
  supportsPush: vi.fn(() => false), registeredDevice: vi.fn(async () => false),
  enablePush: vi.fn(), disableDevicePush: vi.fn(), testDevicePush: vi.fn(),
}))
let host: HTMLDivElement
let root: Root
let prefs: NotificationPreferences
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  prefs = {
    locale: 'en', timeZone: 'Europe/Paris',
    types: Object.fromEntries(notificationTypes.map(type => [type, { in_app: true, push: false }])) as NotificationPreferences['types'],
  }
  vi.mocked(api).mockReset()
  vi.mocked(supportsPush).mockReturnValue(false)
  vi.mocked(registeredDevice).mockResolvedValue(false)
  vi.mocked(testDevicePush).mockReset()
  vi.mocked(api).mockImplementation(async (path, options) => {
    if (path === '/notifications/preferences' && options?.method === 'PATCH') {
      const patch = JSON.parse(String(options.body)) as { types: Partial<NotificationPreferences['types']> }
      for (const type of notificationTypes) if (patch.types[type]) prefs.types[type] = { ...prefs.types[type], ...patch.types[type] }
      return structuredClone(prefs) as never
    }
    if (path === '/notifications/preferences' || path === '/notifications/preferences/initialize') return structuredClone(prefs) as never
    if (path === '/notifications/push') return { configured: false, publicKey: null } as never
    return { items: [], unreadCount: 0, nextCursor: null } as never
  })
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const render = (element: React.ReactNode, path = '/notifications') => act(async () => root.render(
  <LocaleContext.Provider value={{ locale: 'en', setLocale: () => {} }}><MemoryRouter initialEntries={[path]}>{element}</MemoryRouter></LocaleContext.Provider>,
))

it('gives all nine types two independent accessible switches, including push-only', async () => {
  await render(<NotificationSettings userId="viewer"/>)
  const rows = [...host.querySelectorAll('tbody tr')]
  expect(rows).toHaveLength(9)
  for (const row of rows) {
    const [inApp, push] = [...row.querySelectorAll<HTMLInputElement>('input')]
    expect(inApp.getAttribute('aria-label')).toContain('In-app')
    expect(push.getAttribute('aria-label')).toContain('Browser push')
    await act(async () => inApp.click())
    await act(async () => push.click())
    expect(inApp.checked).toBe(false)
    expect(push.checked).toBe(true)
  }
  expect(enablePush).not.toHaveBeenCalled()
  expect(host.textContent).toContain('lock screen')
  expect(host.textContent).toContain('unavailable')
})

it('keeps saved preferences when a change fails and shows an explicit error', async () => {
  await render(<NotificationSettings userId="viewer"/>)
  vi.mocked(api).mockRejectedValueOnce(new Error('Preference update failed'))
  const checkbox = host.querySelector<HTMLInputElement>('tbody input')!
  await act(async () => checkbox.click())
  expect(checkbox.checked).toBe(true)
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Preference update failed')
  expect(host.textContent).not.toContain('Preferences saved.')
})

it('offers a real device test and distinguishes provider acceptance from display', async () => {
  vi.stubGlobal('Notification', { permission: 'granted' })
  vi.mocked(supportsPush).mockReturnValue(true)
  vi.mocked(registeredDevice).mockResolvedValue(true)
  vi.mocked(api).mockImplementation(async path => {
    if (path === '/notifications/preferences/initialize') return structuredClone(prefs) as never
    if (path === '/notifications/push') return { configured: true, publicKey: 'key' } as never
    return undefined as never
  })
  await render(<NotificationSettings userId="viewer"/>)
  const button = [...host.querySelectorAll('button')].find(item => item.textContent === 'Send a test notification')
  expect(button).toBeDefined()
  await act(async () => button!.click())
  expect(testDevicePush).toHaveBeenCalledOnce()
  expect(host.textContent).toContain('Check whether a notification appears')
})

it('opens a push-only item before acknowledging it, even with an empty inbox', async () => {
  const changed = vi.fn()
  vi.mocked(api).mockImplementation(async path => {
    if (path === '/notifications/push-item') return {
      id: 'push-item', type: 'wishlist_additions', title: 'Push-only wish', body: 'One new idea',
      read: false, createdAt: new Date().toISOString(), links: [{ label: 'Wishlist', path: '/users/owner/wishes' }],
    } as never
    return { items: [], unreadCount: 0, nextCursor: null } as never
  })
  await render(<NotificationInbox onChanged={changed}/>, '/notifications?notification=push-item')
  expect(host.textContent).toContain('Push-only wish')
  expect(host.textContent).toContain('No notifications.')
  expect(vi.mocked(api).mock.calls.some(([path]) => path === '/notifications/push-item/read')).toBe(true)
  expect(changed).toHaveBeenCalled()
})
