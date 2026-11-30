import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthenticatedApp } from './AppShell'
import { LocaleContext } from './language-context'
import { activateLocale } from './locale'

const me = { id: 'me', firstName: 'Alice', householdAdmin: true }
const managed = { id: 'child', firstName: 'Child', managed: true }
const relative = { id: 'relative', firstName: 'Bob' }
const outsider = { id: 'outsider', firstName: 'Outsider' }
const wishes = Array.from({ length: 12 }, (_, i) => ({ id: `wish-${i}`, title: `Wish ${i}`, ownerId: 'me' }))
const childWishes = wishes.map(wish => ({ ...wish, id: `child-${wish.id}`, ownerId: 'child' }))
let host: HTMLDivElement
let root: Root
let requests: { path: string; method: string; body?: string }[]
let rejectSave: boolean
let data: Record<string, unknown>

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  activateLocale('en')
  vi.useFakeTimers()
  requests = []
  rejectSave = false
  data = {
    '/notifications': { items: [], unreadCount: 0, nextCursor: null },
    '/dashboard': { onboarding: { hasWishes: false, hasNameDay: false, hasSharedFamily: false, hasReservation: false } },
    '/families': [{ id: 'family', name: 'Family', admin: true, members: [relative], households: [{ id: 'other', name: 'Other home', members: [relative] }] }],
    '/users': [me, managed, relative, outsider], '/wishes': wishes,
    '/reservations': [], '/households': [{ id: 'home', name: 'Home', mine: true, members: [me, managed] }],
    '/users/child/wishes': childWishes, '/users/child/off-list': [],
    '/users/relative/wishes': [], '/users/relative/off-list': [],
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace('/api', '')
    const method = init?.method ?? 'GET'
    if (!path.startsWith('/notifications')) requests.push({ path, method, body: init?.body as string | undefined })
    if (method === 'PATCH') return Response.json(rejectSave ? { error: 'Too many requests' } : { ok: true }, { status: rejectSave ? 429 : 200 })
    return Response.json(data[path.split('?')[0]] ?? [])
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function render(path: string, locale: 'en' | 'fr' = 'en', person = me) {
  activateLocale(locale)
  await act(async () => root.render(<LocaleContext.Provider value={{ locale, setLocale: () => {} }}><MemoryRouter initialEntries={[path]}><AuthenticatedApp me={person} onLogout={() => {}} onProfile={() => {}}/></MemoryRouter></LocaleContext.Provider>))
}
async function clickText(label: string, within: ParentNode = host) {
  const button = [...within.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
  expect(button).toBeDefined()
  await act(async () => button!.click())
}
async function click(label: string) {
  const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(button).not.toBeNull()
  await act(async () => button!.click())
}
async function settleSave() { await act(async () => { await vi.advanceTimersByTimeAsync(500) }) }
function sortableRows() {
  const rows = [...host.querySelectorAll<HTMLElement>('[data-sortable="true"]')]
  rows.forEach((row, i) => { row.getBoundingClientRect = () => new DOMRect(0, 200 + i * 100, 600, 80) })
  return rows
}
function pointer(type: string, clientY: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY })
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' } })
  return event
}
async function pointerDrag(row: HTMLElement, fromY: number, toY: number, end = 'pointerup') {
  await act(async () => row.querySelector('h2')!.dispatchEvent(pointer('pointerdown', fromY)))
  for (const y of [fromY + 2, (fromY + toY) / 2, toY]) await act(async () => window.dispatchEvent(pointer('pointermove', y)))
  await act(async () => window.dispatchEvent(end === 'Escape' ? new KeyboardEvent('keydown', { key: 'Escape' }) : pointer(end, toY)))
}

it.each([
  ['en', 'My household', 'My families', 'Add a member without an account', 'Join a family', 'Back to household', 'See Child’s wishes'],
  ['fr', 'Mon foyer', 'Mes familles', 'Ajouter un membre sans compte', 'Rejoindre une famille', 'Retour au foyer', 'Voir les envies de Child'],
] as const)('separates household and family navigation in %s', async (locale, household, families, addMember, joinFamily, back, childLabel) => {
  await render('/household', locale)
  expect(host.textContent).toContain(addMember)
  expect(host.textContent).not.toContain(joinFamily)
  expect(host.querySelector('nav [aria-current="page"]')?.textContent).toBe(household)
  await click(childLabel)
  expect(host.textContent).toContain('Wish 0')
  await clickText(back)
  expect(host.textContent).toContain(addMember)
  await clickText(families, host.querySelector('nav')!)
  expect(host.textContent).toContain(joinFamily)
  expect(host.textContent).not.toContain(addMember)
  expect(host.querySelector('nav [aria-current="page"]')?.textContent).toBe(families)
})

it('preserves family administration and member wishlists, and dashboard family entry points', async () => {
  await render('/dashboard')
  await clickText('My families', host.querySelector('main')!)
  expect(host.textContent).toContain('Join a family')
  await clickText('View family')
  expect(host.textContent).toContain('Manage family')
  await click('See Bob’s wishes')
  expect(host.textContent).toContain('Bob’s wishes')
  await clickText('Back to families')
  expect(host.textContent).toContain('Join a family')
})

it('keeps household and family administration unavailable to non-admins', async () => {
  const member = { ...me, householdAdmin: false }
  data['/households'] = [{ id: 'home', name: 'Home', mine: true, members: [member, managed] }]
  data['/families'] = [{ id: 'family', name: 'Family', admin: false, members: [relative] }]
  await render('/household', 'en', member)
  expect(host.textContent).not.toContain('Add a member without an account')
  await clickText('My families', host.querySelector('nav')!)
  expect(host.textContent).not.toContain('Join a family')
  await clickText('View family')
  expect(host.textContent).not.toContain('Manage family')
})

it('opens and closes the mobile navigation when choosing a destination', async () => {
  await render('/dashboard')
  await click('Open menu')
  expect(host.querySelector('button[aria-label="Close menu"]')).not.toBeNull()
  await clickText('My household', host.querySelector('nav')!)
  expect(host.querySelector('button[aria-label="Close menu"]')).toBeNull()
  expect(host.textContent).toContain('Add a member without an account')
})

it('lists each family member once and opens their list even without an occasion or wishes', async () => {
  data['/families'] = [
    { id: 'one', name: 'One', members: [me, managed, relative] },
    { id: 'two', name: 'Two', members: [me, relative] },
  ]
  await render('/dashboard')
  const section = host.querySelector<HTMLElement>('section[aria-label="People in my families"]')!
  expect(section.querySelectorAll('li')).toHaveLength(3)
  expect(section.textContent).not.toContain('Outsider')
  expect(section.querySelectorAll('button[aria-label="See Bob’s wishes"]')).toHaveLength(1)
  await act(async () => section.querySelector<HTMLButtonElement>('button[aria-label="See Bob’s wishes"]')!.click())
  expect(host.textContent).toContain('Bob’s wishes')
  expect(requests.some(request => request.path === '/users/relative/wishes')).toBe(true)
})

it('opens my own list from the family people section', async () => {
  data['/families'] = [{ id: 'one', name: 'One', members: [me] }]
  await render('/dashboard')
  const section = host.querySelector<HTMLElement>('section[aria-label="People in my families"]')!
  await act(async () => section.querySelector<HTMLButtonElement>('button[aria-label="See my wishes"]')!.click())
  expect(host.textContent).toContain('Wish 0')
  expect(host.querySelector('[data-sortable="true"]')).not.toBeNull()
})

it('shows a localized empty state when there are no family members', async () => {
  data['/families'] = []
  await render('/dashboard')
  expect(host.querySelector('section[aria-label="People in my families"]')?.textContent).toContain('No people in your families')
  activateLocale('fr')
  await act(async () => root.render(<LocaleContext.Provider value={{ locale: 'fr', setLocale: () => {} }}><MemoryRouter initialEntries={['/dashboard']}><AuthenticatedApp me={me} onLogout={() => {}} onProfile={() => {}}/></MemoryRouter></LocaleContext.Provider>))
  expect(host.querySelector('section[aria-label="Les personnes de mes familles"]')?.textContent).toContain('Aucune personne dans vos familles')
})

it.each(['/wishes', '/users/child/wishes'])('saves ten rapid arrow moves with one PATCH and no unrelated GETs on %s', async path => {
  await render(path)
  requests = []
  for (let i = 0; i < 10; i++) await click('Move Wish 0 down')
  expect(requests).toEqual([])
  await settleSave()
  expect(requests).toHaveLength(1)
  expect(requests[0].method).toBe('PATCH')
  expect(requests[0].path).toBe(path === '/wishes' ? '/wishes/order' : '/users/child/wishes/order')
  const ids = JSON.parse(requests[0].body!).ids
  expect(ids[10]).toBe(path === '/wishes' ? 'wish-0' : 'child-wish-0')
  expect(host.textContent).toContain('Order saved.')
})

it('saves a drag/drop once and retains a pending save across list navigation', async () => {
  await render('/wishes')
  requests = []
  const rows = sortableRows()
  await pointerDrag(rows[0], 240, 450)
  const navigation = [...host.querySelectorAll('button')].find(button => button.textContent === 'My families')!
  await act(async () => navigation.click())
  await settleSave()
  expect(requests).toHaveLength(1)
  expect(JSON.parse(requests[0].body!).ids.slice(0, 3)).toEqual(['wish-1', 'wish-2', 'wish-0'])
})

it.each(['/wishes', '/users/child/wishes'])('moves a wish to the top or bottom with one PATCH on %s', async path => {
  await render(path)
  requests = []
  const prefix = path === '/wishes' ? 'wish' : 'child-wish'
  expect(host.querySelector<HTMLButtonElement>('button[aria-label="Move Wish 0 to the top"]')!.disabled).toBe(true)
  await click('Move Wish 3 to the top')
  await click('Move Wish 1 to the bottom')
  await settleSave()
  expect(requests).toHaveLength(1)
  const ids: string[] = JSON.parse(requests[0].body!).ids
  expect(ids.slice(0, 2)).toEqual([`${prefix}-3`, `${prefix}-0`])
  expect(ids.at(-1)).toBe(`${prefix}-1`)
  expect(host.querySelector<HTMLButtonElement>('button[aria-label="Move Wish 1 to the bottom"]')!.disabled).toBe(true)
})

it('drags a row with the pointer, ignores tiny moves and cancels on Escape', async () => {
  await render('/users/child/wishes')
  requests = []
  let rows = sortableRows()
  await pointerDrag(rows[0], 240, 243)
  await pointerDrag(rows[0], 240, 650, 'Escape')
  await settleSave()
  expect(requests).toEqual([])
  expect(document.body.style.userSelect).toBe('')
  rows = sortableRows()
  await pointerDrag(rows[3], 540, 230)
  await settleSave()
  expect(requests).toHaveLength(1)
  expect(JSON.parse(requests[0].body!).ids.slice(0, 4)).toEqual(['child-wish-3', 'child-wish-0', 'child-wish-1', 'child-wish-2'])
})

it('disables managed-list reordering when filters are active', async () => {
  await render('/users/child/wishes?tag=books')
  expect(host.querySelectorAll('[data-sortable="true"]')).toHaveLength(0)
  expect(host.textContent).toContain('Clear the filters to reorder this list.')
})

it('shows a failed save without logout, retry storms, or false success', async () => {
  await render('/wishes')
  requests = []
  rejectSave = true
  await click('Move Wish 0 down')
  const leave = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(leave)
  expect(leave.defaultPrevented).toBe(true)
  await settleSave()
  expect(host.textContent).toContain('Order not saved.')
  expect(host.textContent).not.toContain('Order saved.')
  expect(host.textContent).toContain('Alice')
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(requests).toHaveLength(1)
  rejectSave = false
  const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Try again')!
  await act(async () => retry.click())
  expect(requests).toHaveLength(2)
  expect(host.textContent).toContain('Order saved.')
})
