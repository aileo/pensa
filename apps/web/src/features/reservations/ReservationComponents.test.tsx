import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '../../api'
import { LocaleContext } from '../../language-context'
import { OffListForm, ReservationForm, ReservationRow } from './ReservationComponents'
import { occurrences } from './model'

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
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks() })
const render = (element: React.ReactNode) => act(async () => root.render(<LocaleContext.Provider value={{ locale: 'en', setLocale: () => {} }}>{element}</LocaleContext.Provider>))
const people = [me, recipient, otherRecipient, eligible, senderOnly]
const labels = () => [...host.querySelectorAll('fieldset label')].map(label => label.textContent)
const selectParticipant = async (name: string) => {
  const label = [...host.querySelectorAll('label')].find(item => item.textContent === name)
  expect(label).toBeDefined()
  await act(async () => label!.querySelector('input')!.click())
}

it('offers only real leap-day years and preserves an existing selection', () => {
  const leapBirthday = { id: 'leap', kind: 'birthday' as const, name: 'Birthday', nextDate: '2028-02-29' }
  const options = occurrences([leapBirthday], [{ ...leapBirthday, year: 2029 }])
  expect(options.map(({ selection, date }) => [selection.year, date])).toEqual([
    [2028, '2028-02-29'], [2029, null], [2032, '2032-02-29'],
  ])
})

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
  const reservation = { id: 'reservation', wishId: 'wish', creator: me, canManage: true, recipient, status: 'reserved', occasions: [{ ...occasion, year: 2027 }], participants: [me, remote] }
  await render(<ReservationRow reservation={reservation} users={people} me={me} busy={false} perform={perform} onStatus={async () => true}/>)
  const button = [...host.querySelectorAll('button')].find(item => item.textContent?.includes('Manage'))!
  await act(async () => button.click())
  expect(labels()).toContain('Recipient family only')
  expect(labels()).not.toContain('Sender family only')
  expect([...host.querySelectorAll('label')].find(item => item.textContent === 'Recipient family only')?.querySelector('input')?.checked).toBe(true)
})

it('lets a co-manager edit from a wish without dropping their own participation', async () => {
  const reservation = { id: 'reservation', wishId: 'wish', creator: eligible, canManage: true, participants: [eligible, me], occasions: [{ ...occasion, year: 2027 }] }
  await render(<ReservationForm wish={{ id: 'wish', title: 'Gift', ownerId: recipient.id, reservation }} reservations={[]} occasions={[occasion]} people={people} me={me} busy={false} perform={perform}/>)
  expect(host.querySelector('form')).not.toBeNull()
  expect(labels()).toContain('Organizer')
  expect(labels()).not.toContain('Eligible')
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(vi.mocked(api).mock.calls.at(-1)?.[0]).toBe('/reservations/reservation')
  expect(vi.mocked(api).mock.calls.at(-1)?.[1]?.body).toContain('"participantIds":["me"]')
})

it('lets a co-manager progress, edit, cancel and respond to requests', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(api).mockImplementation(async path => {
    if (path === '/users/recipient/participant-candidates') return [me, eligible, remote] as never
    if (path.startsWith('/occasions')) return [occasion] as never
    if (path.endsWith('/requests')) return [{ id: 'request', status: 'pending', firstName: 'Requester' }] as never
    return {} as never
  })
  const reservation = { id: 'reservation', wishId: 'wish', creator: eligible, canManage: true, recipient, offList: true, wish: { id: 'wish', title: 'Surprise' }, status: 'purchased', occasions: [{ ...occasion, year: 2027 }], participants: [eligible, me] }
  const onStatus = vi.fn(async () => true)
  await render(<ReservationRow reservation={reservation} users={people} me={me} busy={false} perform={perform} onStatus={onStatus}/>)
  const click = async (label: string) => {
    const button = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
    expect(button).toBeDefined()
    await act(async () => button!.click())
  }
  await click('Mark as wrapped')
  expect(onStatus).toHaveBeenLastCalledWith('reservation', 'wrapped', 'Surprise')
  await click('Accept')
  expect(vi.mocked(api).mock.calls.at(-1)?.[0]).toBe('/reservations/reservation/requests/request')
  expect(vi.mocked(api).mock.calls.at(-1)?.[1]?.body).toContain('"status":"accepted"')
  await click('Manage')
  expect(host.querySelector<HTMLInputElement>('input[name="title"]')?.value).toBe('Surprise')
  expect([...host.querySelectorAll('label')].find(item => item.textContent === 'Organizer')?.querySelector('input')?.checked).toBe(true)
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(vi.mocked(api).mock.calls.at(-1)?.[1]?.body).toContain('"participantIds":["me"]')
  await click('Manage')
  await click('Cancel reservation')
  expect(vi.mocked(api).mock.calls.at(-1)).toEqual(['/reservations/reservation', { method: 'DELETE' }])
})

it('hides an open editor when co-management is revoked', async () => {
  const reservation = { id: 'reservation', creator: eligible, canManage: true, recipient, status: 'reserved', occasions: [{ ...occasion, year: 2027 }], participants: [eligible, me] }
  await render(<ReservationRow reservation={reservation} users={people} me={me} busy={false} perform={perform} onStatus={async () => true}/>)
  await act(async () => [...host.querySelectorAll('button')].find(item => item.textContent?.includes('Manage'))!.click())
  expect(host.querySelector('form')).not.toBeNull()
  await render(<ReservationRow reservation={{ ...reservation, canManage: false }} users={people} me={me} busy={false} perform={perform} onStatus={async () => true}/>)
  expect(host.querySelector('form')).toBeNull()
  expect(host.querySelector('button')).toBeNull()
})

it('keeps the wish reservation form read-only without management access', async () => {
  const reservation = { id: 'reservation', creator: eligible, canManage: false, participants: [eligible, me] }
  await render(<ReservationForm wish={{ id: 'wish', title: 'Gift', ownerId: recipient.id, reservation }} reservations={[]} occasions={[occasion]} people={people} me={me} busy={false} perform={perform}/>)
  expect(host.querySelector('form')).toBeNull()
  expect(host.textContent).toContain('You are already contributing to this gift.')
})

it('keeps ordinary participants read-only and does not fetch organizer requests', async () => {
  const reservation = { id: 'reservation', creator: eligible, canManage: false, recipient, status: 'reserved', participants: [eligible, me] }
  await render(<ReservationRow reservation={reservation} users={people} me={me} busy={false} perform={perform} onStatus={async () => true}/>)
  expect(host.querySelector('button')).toBeNull()
  expect(host.textContent).toContain('The organiser and participants in their household can move this gift forward.')
  expect(api).not.toHaveBeenCalled()
})

it.each(['gifted', 'cancelled'])('keeps %s gifts non-editable even for a co-manager', async state => {
  const reservation = { id: 'reservation', creator: eligible, canManage: true, recipient, status: state === 'gifted' ? 'gifted' : 'reserved', cancelled: state === 'cancelled', participants: [eligible, me] }
  await render(<ReservationRow reservation={reservation} users={people} me={me} busy={false} perform={perform} onStatus={async () => true}/>)
  expect(host.querySelector('button')).toBeNull()
})
