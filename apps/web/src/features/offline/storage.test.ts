import 'fake-indexeddb/auto'
import { beforeEach, expect, it } from 'vitest'
import { clearOfflineSnapshot, offlineWish, offlineWishList, readOfflineSnapshot, saveOfflineSnapshot } from './storage'

beforeEach(async () => clearOfflineSnapshot())

it('stores one account snapshot with only wish details and a reservation flag', async () => {
  const sourceWish = {
    id: 'wish-1', title: 'Book', url: 'https://shop.example/book', image: 'https://shop.example/book.png',
    description: 'A book', price: '12.00', tags: ['reading'], ownerId: 'managed-1',
    reservation: { id: 'reservation-1', creator: { id: 'person-1', firstName: 'A' }, participants: [{ id: 'person-2' }] },
  }
  const wish = offlineWish(sourceWish)
  const snapshot = {
    schemaVersion: 1 as const,
    accountId: 'account-1',
    accountName: 'Alex',
    lists: [offlineWishList('managed-1', 'Sam', true, [sourceWish])],
  }

  await saveOfflineSnapshot(snapshot)

  expect(await readOfflineSnapshot()).toEqual(snapshot)
  expect(wish).toEqual({
    id: 'wish-1',
    title: 'Book',
    description: 'A book',
    url: 'https://shop.example/book',
    price: '12.00',
    tags: ['reading'],
    reserved: true,
  })
  expect(wish).not.toHaveProperty('reservation')
})

it('omits unsafe product URLs from the offline copy', () => {
  const wish = offlineWish({ id: 'wish-2', title: 'Unsafe', url: 'javascript:alert(1)' })
  expect(wish.url).toBeNull()
})

it('replaces the active account snapshot instead of retaining another account’s lists', async () => {
  const snapshot = (accountId: string) => ({
    schemaVersion: 1 as const,
    accountId,
    accountName: accountId,
    lists: [offlineWishList(accountId, accountId, false, [])],
  })
  const second = snapshot('account-2')
  await saveOfflineSnapshot(snapshot('account-1'))
  await saveOfflineSnapshot(second)

  expect(await readOfflineSnapshot()).toEqual(second)
})

it('clears saved data on request', async () => {
  await saveOfflineSnapshot({
    schemaVersion: 1,
    accountId: 'account-1',
    accountName: 'Alex',
    lists: [offlineWishList('account-1', 'Alex', false, [])],
  })

  await clearOfflineSnapshot()

  expect(await readOfflineSnapshot()).toBeNull()
})

it('keeps a logout clear ordered after an in-flight save', async () => {
  const saving = saveOfflineSnapshot({
    schemaVersion: 1,
    accountId: 'account-1',
    accountName: 'Alex',
    lists: [offlineWishList('account-1', 'Alex', false, [])],
  })
  const clearing = clearOfflineSnapshot()

  await Promise.all([saving, clearing])

  expect(await readOfflineSnapshot()).toBeNull()
})
