import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '../../api'
import { LocaleContext } from '../../language-context'
import { OffListForm, ReservationForm, ReservationRow } from './ReservationComponents'

vi.mock('../../api', async importOriginal => ({ ...await importOriginal<typeof import('../../api')>(), api: vi.fn() }))

const me = { id: 'me', firstName: 'Organizer' }
const recipient = { id: 'recipient', firstName: 'Recipient' }
const otherRecipient = { id: 'other', firstName: 'Other recipient' }
const eligible = { id: 'eligible', firstName: 'Eligible' }
const remote = { id: 'remote', firstName: 'Recipient family only' }
const senderOnly = { id: 'sender', firstName: 'Sender family only' }
const occasion = { id: 'occasion', name: 'Birthday', nextDate: '2027-01-01' }
let host: HTMLDivElement
let root: Root
const perform = async (action: () => Promise<unknown>) => { await action(); return true }

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async path => {
    if (path === '/users/recipient/participant-candidates') return [me, eligible, remote] as never
    if (path === '/users/other/participant-candidates') return [me, senderOnly] as never
    if (path.startsWith('/occasions')) return [occasion] as never
    if (path.endsWith('/requests')) return [] as never
    return {} as never
  })
})
afterEach(async () => { await act(async () => root.unmount()); host.remove() })
const render = (element: React.ReactNode) => act(async () => root.render(<LocaleContext.Provider value={{ locale: 'en', setLocale: () => {} }}>{element}</LocaleContext.Provider>))
const people = [me, recipient, otherRecipient, eligible, senderOnly]
const labels = () => [...host.querySelectorAll('fieldset label')].map(label => label.textContent)
const selectParticipant = async (name: string) => {
  const label = [...host.querySelectorAll('label')].find(item => item.textContent === name)
  expect(label).toBeDefined()
  await act(async () => label!.querySelector('input')!.click())
}

it('uses recipient-family candidates for wishlist creation and editing', async () => {
  await render(<ReservationForm wish={{ id: 'wish', title: 'Gift', ownerId: recipient.id }} reservations={[]} occasions={[occasion]} people={people} me={me} busy={false} perform={perform}/>)
  expect(labels()).toContain('Recipient family only')
  expect(labels()).not.toContain('Sender family only')
  await selectParticipant('Recipient family only')
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(vi.mocked(api).mock.calls.at(-1)?.[1]?.body).toContain('"participantIds":["remote"]')
})

it('refreshes off-list candidates and clears selected participants on recipient change', async () => {
  await render(<OffListForm recipient={recipient} people={people} me={me} busy={false} perform={perform}/>)
  await selectParticipant('Recipient family only')
  const select = host.querySelector<HTMLSelectElement>('#off-list-recipient')!
  await act(async () => { select.value = 'other'; select.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(labels()).not.toContain('Recipient family only')
  expect(labels()).toContain('Sender family only')
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(vi.mocked(api).mock.calls.at(-1)?.[1]?.body).toContain('"participantIds":[]')
})

it('ignores a late candidate response for the previous recipient', async () => {
  let resolveFirst!: (value: unknown) => void
  vi.mocked(api).mockImplementation(async path => {
    if (path === '/users/recipient/participant-candidates') return await new Promise<unknown>(resolve => { resolveFirst = resolve }) as never
    if (path === '/users/other/participant-candidates') return [senderOnly] as never
    if (path.startsWith('/occasions')) return [occasion] as never
    return {} as never
  })
  await render(<OffListForm recipient={recipient} people={people} me={me} busy={false} perform={perform}/>)
  const select = host.querySelector<HTMLSelectElement>('#off-list-recipient')!
  await act(async () => { select.value = 'other'; select.dispatchEvent(new Event('change', { bubbles: true })) })
  await act(async () => resolveFirst([remote]))
  expect(labels()).toContain('Sender family only')
  expect(labels()).not.toContain('Recipient family only')
})

it('does not save when candidate loading fails', async () => {
  vi.mocked(api).mockRejectedValue(new Error('Candidate lookup failed'))
  await render(<ReservationForm wish={{ id: 'wish', title: 'Gift', ownerId: recipient.id }} reservations={[]} occasions={[occasion]} people={people} me={me} busy={false} perform={perform}/>)
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Candidate lookup failed')
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"], form button')?.disabled).toBe(true)
})

it('uses recipient-family candidates when editing a reservation', async () => {
  const reservation = { id: 'reservation', wishId: 'wish', creator: me, recipient, status: 'reserved', occasions: [{ ...occasion, year: 2027 }], participants: [me, remote] }
  await render(<ReservationRow reservation={reservation} users={people} me={me} busy={false} perform={perform} onStatus={async () => true}/>)
  const button = [...host.querySelectorAll('button')].find(item => item.textContent?.includes('Manage'))!
  await act(async () => button.click())
  expect(labels()).toContain('Recipient family only')
  expect(labels()).not.toContain('Sender family only')
  expect([...host.querySelectorAll('label')].find(item => item.textContent === 'Recipient family only')?.querySelector('input')?.checked).toBe(true)
})
