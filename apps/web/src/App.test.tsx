import 'fake-indexeddb/auto'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { api, ApiError } from './api'
import { LocaleContext } from './language-context'
import { clearOfflineSnapshot, offlineWishList, readOfflineSnapshot, saveOfflineSnapshot } from './features/offline/storage'

vi.mock('./api', async importOriginal => ({ ...await importOriginal<typeof import('./api')>(), api: vi.fn() }))
vi.mock('./AppShell', () => ({ AuthenticatedApp: ({ onLogout }: { onLogout: () => void }) => {
  const [moves, setMoves] = useState(0)
  return <><p>authenticated {moves}</p><button onClick={() => setMoves(value => value + 1)}>move</button><button onClick={onLogout}>logout</button></>
} }))
vi.mock('./features/auth/Auth', () => ({ Auth: () => <p>login form</p> }))

let root: Root
let host: HTMLDivElement
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.mocked(api).mockReset()
  await clearOfflineSnapshot()
})
afterEach(async () => { await act(async () => root.unmount()); host.remove() })
const render = async (locale: 'fr' | 'en' = 'en') => {
  await act(async () => { root.render(<LocaleContext.Provider value={{ locale, setLocale: () => {} }}><App/></LocaleContext.Provider>) })
  for (let attempt = 0; attempt < 10 && host.textContent.includes('Loading Pensa…'); attempt++) {
    await act(async () => { await readOfflineSnapshot() })
  }
  await act(async () => { await new Promise(resolve => window.setTimeout(resolve, 0)) })
}

it.each([429, 500, 0])('shows recovery, not login, for session check status %s', async status => {
  vi.mocked(api).mockRejectedValueOnce(new ApiError('Temporary failure', status)).mockResolvedValueOnce({ id: 'me' })
  await render()
  expect(host.textContent).toContain('Could not check your session')
  expect(host.textContent).not.toContain('login form')
  await act(async () => { host.querySelector('button')!.click(); await new Promise(resolve => window.setTimeout(resolve, 100)) })
  expect(host.textContent).toContain('authenticated')
  expect(api).toHaveBeenCalledTimes(2)
})

it('shows login for a confirmed 401', async () => {
  vi.mocked(api).mockRejectedValueOnce(new ApiError('Sign in required', 401))
  await render()
  expect(host.textContent).toContain('login form')
})

it('shows the saved lists when session verification fails because the device is offline', async () => {
  await saveOfflineSnapshot({
    schemaVersion: 1,
    accountId: 'me',
    accountName: 'Alex',
    lists: [offlineWishList('me', 'Alex', false, [{ id: 'wish-1', title: 'Book' }])],
  })
  vi.mocked(api).mockRejectedValueOnce(new ApiError('Offline', 0))

  await render()

  expect(host.textContent).toContain('Your offline lists')
  expect(host.textContent).toContain('Book')
  expect(host.textContent).toContain('Reservations may have changed')
})

it('clears the saved snapshot after the server confirms the session is invalid', async () => {
  await saveOfflineSnapshot({
    schemaVersion: 1,
    accountId: 'me',
    accountName: 'Alex',
    lists: [offlineWishList('me', 'Alex', false, [])],
  })
  vi.mocked(api).mockRejectedValueOnce(new ApiError('Sign in required', 401))

  await render()

  expect(host.textContent).toContain('login form')
  expect(await readOfflineSnapshot()).toBeNull()
})

it('removes a snapshot belonging to a different authenticated account', async () => {
  await saveOfflineSnapshot({
    schemaVersion: 1,
    accountId: 'old-account',
    accountName: 'Old account',
    lists: [offlineWishList('old-account', 'Old account', false, [])],
  })
  vi.mocked(api).mockResolvedValueOnce({ id: 'new-account' })

  await render()

  expect(host.textContent).toContain('authenticated')
  expect(await readOfflineSnapshot()).toBeNull()
})

it('lets the user remove the saved copy from the offline screen', async () => {
  await saveOfflineSnapshot({
    schemaVersion: 1,
    accountId: 'me',
    accountName: 'Alex',
    lists: [offlineWishList('me', 'Alex', false, [])],
  })
  vi.mocked(api).mockRejectedValueOnce(new ApiError('Offline', 0))
  await render()

  await act(async () => { host.querySelectorAll('button')[1].click(); await new Promise(resolve => window.setTimeout(resolve, 100)) })

  expect(await readOfflineSnapshot()).toBeNull()
  expect(host.textContent).not.toContain('Your offline lists')
})

it('preserves an established account when a language-triggered check is rate limited', async () => {
  vi.mocked(api).mockResolvedValueOnce({ id: 'me' }).mockRejectedValueOnce(new ApiError('Too many requests', 429))
  await render()
  await render('fr')
  expect(host.textContent).toContain('authenticated')
  expect(host.textContent).not.toContain('login form')
  expect(host.textContent).toContain('Vérification de la session impossible')
  await act(async () => { host.querySelectorAll('button')[2].click(); await new Promise(resolve => window.setTimeout(resolve, 100)) })
  expect(host.textContent).toContain('login form')
  expect(host.textContent).not.toContain('Vérification de la session impossible')
})

it('does not remount the authenticated app or lose pending moves after a successful session recheck', async () => {
  vi.mocked(api).mockResolvedValue({ id: 'me' })
  await render()
  await act(async () => { host.querySelector('button')!.click(); await new Promise(resolve => window.setTimeout(resolve, 100)) })
  await render('fr')
  expect(host.textContent).toContain('authenticated 1')
})
