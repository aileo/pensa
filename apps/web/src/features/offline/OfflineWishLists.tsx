import { useState } from 'react'
import { money } from '../../api'
import { useTranslation } from '../../language-context'
import type { OfflineWishSnapshot } from './storage'

export function OfflineWishLists({ snapshot, onRetry, onRemove, error }: {
  snapshot: OfflineWishSnapshot
  onRetry: () => void
  onRemove: () => void
  error?: string
}) {
  const { locale, t } = useTranslation()
  const [ownerId, setOwnerId] = useState(snapshot.lists[0]?.ownerId ?? '')
  const list = snapshot.lists.find(item => item.ownerId === ownerId) ?? snapshot.lists[0]
  const savedAt = list
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(list.savedAt))
    : ''

  return <main className="min-h-screen bg-surface px-4 py-8 text-ink-900 sm:px-6">
    <div className="mx-auto max-w-4xl">
      <header className="card mb-6 p-6 sm:p-8">
        <p className="eyebrow mb-2">{t('HORS CONNEXION')}</p>
        <h1 className="font-['Outfit'] text-3xl font-bold">{t('Vos listes hors ligne')}</h1>
        <p className="muted mt-2">{t('Copie enregistrée pour {name}.', { name: snapshot.accountName })}</p>
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}
        <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">{t('Ces données sont celles de la dernière synchronisation. Les réservations peuvent avoir changé. Aucun changement ne sera enregistré hors connexion.')}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button className="primary" onClick={onRetry}>{t('Réessayer la connexion')}</button>
          <button className="secondary" onClick={onRemove}>{t('Supprimer la copie hors ligne')}</button>
        </div>
      </header>
      {snapshot.lists.length > 1 && <div className="mb-5">
        <label className="label" htmlFor="offline-wish-list">{t('Choisir une liste')}</label>
        <select id="offline-wish-list" className="field mt-1" value={list?.ownerId ?? ''} onChange={event => setOwnerId(event.target.value)}>
          {snapshot.lists.map(item => <option key={item.ownerId} value={item.ownerId}>{item.ownerName}{item.managed ? ` · ${t('Liste gérée')}` : ''}</option>)}
        </select>
      </div>}
      {list && <section aria-label={list.ownerName}>
        <div className="mb-4">
          <h2 className="font-['Outfit'] text-2xl font-semibold">{list.ownerName}</h2>
          <p className="muted mt-1">{t('Dernière synchronisation : {date}', { date: savedAt })}</p>
          {list.managed && <p className="muted mt-1">{t('La disponibilité affichée peut être périmée.')}</p>}
        </div>
        {list.wishes.length
          ? <ul className="grid gap-4 sm:grid-cols-2">{list.wishes.map(wish => <li className="card p-5" key={wish.id}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-['Outfit'] text-lg font-semibold">{wish.title}</h3>
              {wish.price !== null && <span className="shrink-0 font-semibold text-brand-600">{money(wish.price)}</span>}
            </div>
            {wish.reserved && list.managed && <p className="mt-2 text-sm font-semibold text-brand-600">{t('Réservé lors de la dernière synchronisation')}</p>}
            {wish.description && <p className="muted mt-2 whitespace-pre-wrap">{wish.description}</p>}
            {!!wish.tags.length && <div className="mt-3 flex flex-wrap gap-1.5">{wish.tags.map(tag => <span className="chip" key={tag}>#{tag}</span>)}</div>}
            {wish.url && <a className="mt-4 inline-flex text-sm font-semibold text-brand-600 underline" href={wish.url} target="_blank" rel="noopener noreferrer">{t('Ouvrir le produit')}</a>}
          </li>)}</ul>
          : <p className="muted rounded-xl bg-brand-50 p-5">{t('Cette liste ne contient aucune envie.')}</p>}
      </section>}
    </div>
  </main>
}
