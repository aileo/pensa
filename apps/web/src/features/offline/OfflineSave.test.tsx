import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthenticatedApp } from '../../AppShell'
import { LocaleContext } from '../../language-context'
import { activateLocale } from '../../locale'
import { clearOfflineSnapshot, offlineWishList, readOfflineSnapshot, saveOfflineSnapshot } from './storage'

const me = { id: 'me', firstName: 'Alex', householdAdmin: true }
const managed = { id: 'child', firstName: 'Sam', managed: true }
const relative = { id: 'relative', firstName: 'Jo' }
const wishLists: Record<string, unknown> = {
  '/wishes': [{ id: 'my-wish', title: 'My book' }],
  '/users/child/wishes': [{ id: 'child-wish', title: 'Sam’s book', reservation: { id: 'reservation' } }],
  '/users/relative/wishes': [{ id: 'relative-wish', title: 'Jo’s book' }],
}

let host: HTMLDivElement
let root: Root
let requests: string[]

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  activateLocale('en')
  await clearOfflineSnapshot()
  requests = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = url.replace('/api', '')
    requests.push(path)
    if (path === '/notifications') return Response.json({ items: [], unreadCount: 0, nextCursor: null })
    if (path === '/dashboard') return Response.json({ onboarding: {} })
    if (path === '/families') return Response.json([])
    if (path === '/users') return Response.json([me, managed, relative])
    if (path === '/households') return Response.json([{ id: 'home', mine: true, members: [me, managed] }])
    if (path === '/reservations' || path.endsWith('/off-list')) return Response.json([])
    return Response.json(wishLists[path] ?? [])
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  await clearOfflineSnapshot()
  host.remove()
  vi.unstubAllGlobals()
})

it('saves only the signed-in person and currently managed household members', async () => {
  await act(async () => {
    root.render(
      <LocaleContext.Provider value={{ locale: 'en', setLocale: () => {} }}>
        <MemoryRouter initialEntries={['/wishes']}>
          <AuthenticatedApp me={me} onLogout={() => {}} onProfile={() => {}}/>
        </MemoryRouter>
      </LocaleContext.Provider>,
    )
    for (let attempt = 0; attempt < 30; attempt++) {
      const button = [...host.querySelectorAll('button')].find(item => item.textContent?.includes('Save my lists for offline use'))
      if (button && !button.disabled) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  })

  const saveButton = [...host.querySelectorAll('button')].find(item => item.textContent?.includes('Save my lists for offline use'))
  expect(saveButton?.disabled, `requests: ${requests.join(', ')}; UI: ${host.textContent}`).toBe(false)
  await act(async () => {
    saveButton!.click()
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await readOfflineSnapshot()) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  })

  const snapshot = await readOfflineSnapshot()
  expect(snapshot?.lists.map(saved => saved.ownerId)).toEqual(['me', 'child'])
  expect(snapshot?.lists.flatMap(saved => saved.wishes.map(wish => wish.id))).toEqual(['my-wish', 'child-wish'])
  expect(snapshot?.lists[1].wishes[0].reserved).toBe(true)
  expect(requests).toContain('/users/child/wishes')
  expect(snapshot?.lists.some(saved => saved.ownerId === 'relative')).toBe(false)
})

it('refreshes saved lists on reconnect and discards lists no longer managed', async () => {
  await saveOfflineSnapshot({
    schemaVersion: 1,
    accountId: 'me',
    accountName: 'Alex',
    lists: [
      offlineWishList('me', 'Alex', false, [{ id: 'my-wish', title: 'Old title' }]),
      offlineWishList('child', 'Sam', true, [{ id: 'child-wish', title: 'Old title' }]),
      offlineWishList('relative', 'Jo', true, [{ id: 'relative-wish', title: 'No longer managed' }]),
    ],
  })

  let snapshot = await readOfflineSnapshot()
  await act(async () => root.render(
    <LocaleContext.Provider value={{ locale: 'en', setLocale: () => {} }}>
      <MemoryRouter initialEntries={['/wishes']}>
        <AuthenticatedApp me={me} onLogout={() => {}} onProfile={() => {}}/>
      </MemoryRouter>
    </LocaleContext.Provider>,
  ))
  for (let attempt = 0; attempt < 30 && (snapshot?.lists.length !== 2 || snapshot.lists[0].wishes[0]?.title !== 'My book'); attempt++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
    snapshot = await readOfflineSnapshot()
  }

  expect(snapshot?.lists.map(saved => saved.ownerId)).toEqual(['me', 'child'])
  expect(snapshot?.lists[0].wishes[0].title).toBe('My book')
  expect(snapshot?.lists[1].wishes[0].title).toBe('Sam’s book')
  expect(snapshot?.lists[1].wishes[0].reserved).toBe(true)
})
