import type { Wish } from '../../api'

export type OfflineWish = {
  id: string
  title: string
  description: string | null
  url: string | null
  price: string | number | null
  tags: string[]
  reserved: boolean
}

export type OfflineWishList = {
  ownerId: string
  ownerName: string
  managed: boolean
  savedAt: string
  wishes: OfflineWish[]
}

export type OfflineWishSnapshot = {
  schemaVersion: 1
  accountId: string
  accountName: string
  lists: OfflineWishList[]
}

const databaseName = 'pensa-offline-wishes'
const databaseVersion = 1
const storeName = 'snapshots'
const activeKey = 'active'
let mutationQueue: Promise<void> = Promise.resolve()

function serializeMutation(operation: () => Promise<void>): Promise<void> {
  const result = mutationQueue.then(operation)
  mutationQueue = result.catch(() => {})
  return result
}

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Le stockage hors ligne est indisponible sur cet appareil.'))
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error ?? new Error('Impossible d’ouvrir le stockage hors ligne.'))
    request.onblocked = () => reject(new Error('Fermez les autres onglets de Pensa puis réessayez.'))
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function safeProductUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url.href
  } catch {
    return null
  }
}

function isOfflineWish(value: unknown): value is OfflineWish {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.title === 'string'
    && (value.description === null || typeof value.description === 'string')
    && (value.url === null || (typeof value.url === 'string' && safeProductUrl(value.url) === value.url))
    && (value.price === null || typeof value.price === 'string' || typeof value.price === 'number')
    && Array.isArray(value.tags) && value.tags.every(tag => typeof tag === 'string')
    && typeof value.reserved === 'boolean'
}

function isOfflineList(value: unknown): value is OfflineWishList {
  return isRecord(value)
    && typeof value.ownerId === 'string'
    && typeof value.ownerName === 'string'
    && typeof value.managed === 'boolean'
    && typeof value.savedAt === 'string' && !Number.isNaN(Date.parse(value.savedAt))
    && Array.isArray(value.wishes) && value.wishes.every(isOfflineWish)
}

function isSnapshot(value: unknown): value is OfflineWishSnapshot {
  return isRecord(value)
    && value.schemaVersion === 1
    && typeof value.accountId === 'string'
    && typeof value.accountName === 'string'
    && Array.isArray(value.lists) && value.lists.length > 0 && value.lists.every(isOfflineList)
}

export function offlineWish(wish: Wish): OfflineWish {
  return {
    id: String(wish.id),
    title: wish.title,
    description: wish.description ?? null,
    url: safeProductUrl(wish.url),
    price: wish.price ?? null,
    tags: Array.isArray(wish.tags) ? wish.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    reserved: !!wish.reservation,
  }
}

export function offlineWishList(
  ownerId: string,
  ownerName: string,
  managed: boolean,
  wishes: Wish[],
  savedAt = new Date().toISOString(),
): OfflineWishList {
  return { ownerId, ownerName, managed, savedAt, wishes: wishes.map(offlineWish) }
}

export async function readOfflineSnapshot(): Promise<OfflineWishSnapshot | null> {
  if (typeof indexedDB === 'undefined') return null
  const database = await openDatabase()
  let value: unknown
  try {
    value = await new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readonly')
      const request = transaction.objectStore(storeName).get(activeKey)
      request.onsuccess = () => { value = request.result ?? null }
      transaction.oncomplete = () => resolve(value ?? null)
      transaction.onerror = () => reject(transaction.error ?? new Error('Impossible de lire la copie hors ligne.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Impossible de lire la copie hors ligne.'))
    })
  } finally { database.close() }
  if (value === null || isSnapshot(value)) return value
  console.warn('Pensa removed an invalid offline wish-list snapshot.')
  await clearOfflineSnapshot()
  return null
}

export async function saveOfflineSnapshot(snapshot: OfflineWishSnapshot): Promise<void> {
  const sanitized: OfflineWishSnapshot = {
    schemaVersion: 1,
    accountId: String(snapshot.accountId),
    accountName: String(snapshot.accountName),
    lists: snapshot.lists.map(saved => ({
      ownerId: String(saved.ownerId),
      ownerName: String(saved.ownerName),
      managed: saved.managed === true,
      savedAt: saved.savedAt,
      wishes: saved.wishes.map(wish => ({
        id: String(wish.id),
        title: String(wish.title),
        description: typeof wish.description === 'string' ? wish.description : null,
        url: safeProductUrl(wish.url),
        price: typeof wish.price === 'string' || typeof wish.price === 'number' ? wish.price : null,
        tags: Array.isArray(wish.tags) ? wish.tags.filter((tag): tag is string => typeof tag === 'string') : [],
        reserved: wish.reserved === true,
      })),
    })),
  }
  if (!sanitized.lists.length) throw new Error('Impossible d’enregistrer la copie hors ligne.')
  await serializeMutation(async () => {
    const database = await openDatabase()
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readwrite')
        transaction.objectStore(storeName).put(sanitized, activeKey)
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error ?? new Error('Impossible d’enregistrer la copie hors ligne.'))
        transaction.onabort = () => reject(transaction.error ?? new Error('Impossible d’enregistrer la copie hors ligne.'))
      })
    } finally { database.close() }
  })
}

export async function clearOfflineSnapshot(): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  await serializeMutation(async () => {
    const database = await openDatabase()
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readwrite')
        transaction.objectStore(storeName).clear()
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error ?? new Error('Impossible de supprimer la copie hors ligne.'))
        transaction.onabort = () => reject(transaction.error ?? new Error('Impossible de supprimer la copie hors ligne.'))
      })
    } finally { database.close() }
  })
}
