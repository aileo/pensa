import { beforeAll, beforeEach, expect, it, vi } from 'vitest'

vi.mock('workbox-precaching', () => ({ precacheAndRoute: vi.fn(), createHandlerBoundToURL: vi.fn() }))
vi.mock('workbox-routing', () => ({ registerRoute: vi.fn() }))

const handlers: Record<string, (event: never) => void> = {}
const showNotification = vi.fn()
const fetchMock = vi.fn()

beforeAll(async () => {
  vi.stubGlobal('self', {
    __WB_MANIFEST: [], location: { origin: 'https://pensa.example' },
    addEventListener: (type: string, handler: (event: never) => void) => { handlers[type] = handler },
    registration: { showNotification }, clients: { openWindow: vi.fn() },
  })
  vi.stubGlobal('fetch', fetchMock)
  // @ts-expect-error The service worker is plain JavaScript.
  await import('./notification-worker.js')
})
beforeEach(() => { showNotification.mockReset(); fetchMock.mockReset() })

async function receive(payload: object) {
  let operation: Promise<void> | undefined
  handlers.push({ data: { json: () => payload }, waitUntil: (promise: Promise<void>) => { operation = promise } } as never)
  await operation
}

it('shows a real test push only after verifying the authenticated recipient', async () => {
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'viewer' }) })
  await receive({ kind: 'test', userId: 'viewer', locale: 'en' })
  expect(showNotification).toHaveBeenCalledWith('Pensa', expect.objectContaining({ body: 'Test notifications are working on this device.' }))
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('does not display a test push for a different authenticated account', async () => {
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'other' }) })
  await receive({ kind: 'test', userId: 'viewer', locale: 'en' })
  expect(showNotification).not.toHaveBeenCalled()
})

it('continues to retrieve normal notification content from the authenticated API', async () => {
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'viewer' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'notice', title: 'Title', body: 'Body' }) })
  await receive({ userId: 'viewer', notificationId: 'notice', tag: 'group' })
  expect(showNotification).toHaveBeenCalledWith('Title', expect.objectContaining({ body: 'Body' }))
})
