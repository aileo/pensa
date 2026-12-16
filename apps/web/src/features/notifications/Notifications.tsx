import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { api, dateOf, json } from '../../api'
import { notificationTypes, type NotificationChannel, type NotificationItem, type NotificationPage, type NotificationPreferences, type NotificationType } from '../../../../../packages/contracts/src/index'
import { useTranslation } from '../../language-context'
import type { TranslationKey } from '../../locale'
import { disableDevicePush, enablePush, registeredDevice, supportsPush, testDevicePush } from './push'

const labels: Record<NotificationType, TranslationKey> = {
  wishlist_additions: 'Nouvelles envies',
  occasion_reminder: 'Occasions à venir',
  reservation_progress: 'Avancement des cadeaux',
  participation_requested: 'Demandes de participation reçues',
  participation_accepted: 'Participations acceptées',
  participation_refused: 'Participations refusées',
  participant_added: 'Ajout à un cadeau',
  reservation_cancelled: 'Annulation de cadeaux',
  managed_list_empty: 'Listes gérées vides',
}

export function NotificationSettings({ userId, onChanged }: { userId: string; onChanged?: () => void }) {
  const { t, locale } = useTranslation()
  const [settings, setSettings] = useState<NotificationPreferences | null>(null)
  const [push, setPush] = useState<{ configured: boolean; publicKey: string | null } | null>(null)
  const [subscribed, setSubscribed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [saved, setSaved] = useState(false)
  const [testSent, setTestSent] = useState(false)
  useEffect(() => {
    let active = true
    Promise.all([
      api<NotificationPreferences>('/notifications/preferences/initialize', json('POST', {
        locale, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      })),
      api<{ configured: boolean; publicKey: string | null }>('/notifications/push'),
      registeredDevice(userId),
    ]).then(([preferences, config, registered]) => {
      if (active) { setSettings(preferences); setPush(config); setSubscribed(registered) }
    }).catch(problem => { if (active) setError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.')) })
    return () => { active = false }
  }, [userId, locale, t, attempt])
  async function save(patch: object) {
    setSaving(true); setError(''); setSaved(false)
    try {
      setSettings(await api<NotificationPreferences>('/notifications/preferences', json('PATCH', patch)))
      setSaved(true); onChanged?.()
    } catch (problem) { setError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.')) }
    finally { setSaving(false) }
  }
  async function device(enabled: boolean) {
    setSaving(true); setError(''); setSaved(false); setTestSent(false)
    try {
      if (enabled && push?.publicKey) await enablePush(userId, push.publicKey)
      else await disableDevicePush()
      setSubscribed(enabled); setSaved(true)
    } catch { setError(t('Impossible de modifier les notifications de cet appareil. Vérifiez les autorisations du navigateur et réessayez.')) }
    finally { setSaving(false) }
  }
  async function sendTest() {
    setSaving(true); setError(''); setTestSent(false)
    try { await testDevicePush(); setTestSent(true) }
    catch { setError(t('Impossible d’envoyer la notification de test. Vérifiez la connexion et les autorisations, puis réessayez.')) }
    finally { setSaving(false) }
  }
  return <section className="card mt-6 space-y-5 p-5 sm:p-7" aria-labelledby="notification-settings-title">
    <h2 id="notification-settings-title" className="text-xl font-semibold">{t('Préférences de notification')}</h2>
    <p className="muted">{t('Choisissez chaque type et chaque canal séparément. Le push peut rester actif sans notification dans l’application.')}</p>
    <p className="muted">{t('Désactiver un type dans l’application masque aussi ses anciens messages. Aucun envoi en attente ne reprend après réactivation.')}</p>
    {error && <div role="alert"><p>{error}</p><button className="secondary mt-2" onClick={() => { setError(''); setAttempt(value => value + 1) }}>{t('Réessayer')}</button></div>}
    {!settings ? <p role="status">{t('Chargement des notifications…')}</p> : <>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <caption className="sr-only">{t('Types et canaux de notification')}</caption>
        <thead><tr><th className="py-3">{t('Type de notification')}</th><th className="px-3">{t('Dans l’application')}</th><th className="px-3">{t('Push navigateur')}</th></tr></thead>
        <tbody>{notificationTypes.map(type => <tr key={type} className="border-t border-line"><th scope="row" className="py-4 pr-3 font-medium">{t(labels[type])}</th>
          {(['in_app', 'push'] as NotificationChannel[]).map(channel => <td key={channel} className="px-3"><input type="checkbox" className="size-5 accent-brand-600" disabled={saving}
            aria-label={`${t(labels[type])} — ${t(channel === 'in_app' ? 'Dans l’application' : 'Push navigateur')}`}
            checked={settings.types[type][channel]} onChange={event => void save({ types: { [type]: { [channel]: event.target.checked } } })}/></td>)}
        </tr>)}</tbody>
      </table></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="label">{t('Langue des notifications')}<select className="field mt-2" disabled={saving} value={settings.locale} onChange={event => void save({ locale: event.target.value })}><option value="fr">Français</option><option value="en">English</option></select></label>
        <form onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); void save({ timeZone: data.get('timeZone') }) }}>
          <label className="label" htmlFor="notification-time-zone">{t('Fuseau horaire')}</label>
          <div className="mt-2 flex gap-2"><input key={settings.timeZone} id="notification-time-zone" className="field min-w-0 flex-1" name="timeZone" defaultValue={settings.timeZone} required disabled={saving}/><button className="secondary shrink-0 whitespace-nowrap" disabled={saving}>{t('Enregistrer')}</button></div>
        </form>
      </div>
      <p className="muted">{t('Rappels à 09:00 dans votre fuseau horaire. Aucun push entre 21:00 et 09:00.')}</p>
      <div className="space-y-3 border-t border-line pt-5">
        <h3 className="font-semibold">{t('Cet appareil')}</h3>
        <p className="muted">{t('Les détails des cadeaux peuvent apparaître sur l’écran verrouillé. Un message déjà livré ne peut pas être retiré à distance.')}</p>
        {!supportsPush() ? <p role="status">{t('Push indisponible sur ce navigateur ou sans HTTPS. La boîte de notifications reste accessible.')}</p>
          : !push?.configured ? <p role="status">{t('Le push n’est pas configuré sur cette instance.')}</p>
            : <><p className="muted">{t(subscribed ? 'Cet appareil est abonné. Activez les types souhaités dans le tableau.' : 'Cet appareil n’est pas abonné. Aucun type n’est activé automatiquement.')}</p>
              <button className="secondary" disabled={saving} onClick={() => void device(!subscribed)}>{t(subscribed ? 'Désabonner cet appareil' : 'Autoriser le push sur cet appareil')}</button></>}
        {supportsPush() && Notification.permission === 'denied' && <p role="status">{t('Les notifications sont bloquées dans ce navigateur. Autorisez-les dans les paramètres du site et de l’appareil.')}</p>}
        {subscribed && <button className="secondary block" disabled={saving} onClick={() => void sendTest()}>{t('Envoyer une notification de test')}</button>}
        {testSent && <p role="status">{t('Test envoyé au service de notifications. Vérifiez si une notification apparaît sur cet appareil.')}</p>}
        <button className="secondary block" disabled={saving} onClick={() => void save({
          types: Object.fromEntries(notificationTypes.map(type => [type, { push: false }])),
        })}>{t('Désactiver tous les push')}</button>
      </div>
      {saved && <p role="status">{t('Préférences enregistrées.')}</p>}
      <span className="sr-only" lang={locale}>{saving ? t('Enregistrement…') : ''}</span>
    </>}
  </section>
}

export function NotificationInbox({ onChanged }: { onChanged: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const notificationId = params.get('notification')
  const [page, setPage] = useState<NotificationPage | null>(null)
  const [opened, setOpened] = useState<NotificationItem | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [unread, setUnread] = useState(false)
  useEffect(() => {
    let active = true
    const load = () => {
      if (document.hidden) return
      api<NotificationPage>(`/notifications?unread=${unread}`).then(data => { if (active) { setPage(data); setError('') } })
        .catch(problem => { if (active) setError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.')) })
    }
    load()
    const interval = window.setInterval(load, 60_000)
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', load)
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', load); document.removeEventListener('visibilitychange', load) }
  }, [t, unread, attempt])
  useEffect(() => {
    if (!notificationId) return
    let active = true
    const load = () => {
      if (document.hidden) return
      api<NotificationItem>(`/notifications/${encodeURIComponent(notificationId)}`).then(item => {
        if (active) { setOpened(item); setError('') }
      }).catch(problem => { if (active) { setOpened(null); setError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.')) } })
    }
    load()
    const interval = window.setInterval(load, 60_000)
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', load)
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', load); document.removeEventListener('visibilitychange', load) }
  }, [notificationId, attempt, t])
  useEffect(() => {
    if (!opened || !notificationId || opened.id !== notificationId) return
    let active = true
    api(`/notifications/${encodeURIComponent(notificationId)}/read`, json('POST', {}))
      .then(() => { if (active) onChanged() })
      .catch(problem => { if (active) setError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.')) })
    return () => { active = false }
  }, [opened, notificationId, onChanged, t])
  async function markAll() {
    setBusy(true); setError('')
    try { await api('/notifications/read', json('POST', {})); setAttempt(value => value + 1); onChanged() }
    catch (problem) { setError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.')) }
    finally { setBusy(false) }
  }
  async function loadMore() {
    if (!page?.nextCursor) return
    setBusy(true)
    try {
      const next = await api<NotificationPage>(`/notifications?unread=${unread}&cursor=${encodeURIComponent(page.nextCursor)}`)
      setPage({ ...next, items: [...new Map([...page.items, ...next.items].map(item => [item.id, item])).values()] })
    } catch (problem) { setError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.')) }
    finally { setBusy(false) }
  }
  return <section className="space-y-5" aria-labelledby="inbox-title">
    <h1 id="inbox-title" className="text-2xl font-semibold">{t('Notifications')}</h1>
    {error && <div role="alert"><p>{error}</p><button className="secondary mt-2" onClick={() => setAttempt(value => value + 1)}>{t('Réessayer')}</button></div>}
    {opened && notificationId === opened.id && <article className="card space-y-3 p-5"><h2 className="font-semibold">{opened.title}</h2><p className="whitespace-pre-line">{opened.body}</p>
      {opened.links.map((link, index) => <button key={`${link.path}:${index}`} className="secondary mr-2" onClick={() => navigate(link.path)}>{link.label}</button>)}
      <button className="secondary block" onClick={() => { setOpened(null); setParams({}); setAttempt(value => value + 1) }}>{t('Fermer')}</button></article>}
    <div className="flex flex-wrap items-center gap-4"><label className="flex items-center gap-2"><input type="checkbox" checked={unread} onChange={event => { setPage(null); setUnread(event.target.checked) }}/>{t('Non lues uniquement')}</label>
      <button className="secondary" disabled={busy || !page?.unreadCount} onClick={() => void markAll()}>{t('Tout marquer comme lu')}</button></div>
    {!page ? <p role="status">{t('Chargement des notifications…')}</p> : !page.items.length ? <p role="status" className="card p-6">{t('Aucune notification.')}</p>
      : <ul className="space-y-3">{page.items.map(item => <li key={item.id}><button className="card w-full space-y-2 p-5 text-left" onClick={() => { setOpened(null); setParams({ notification: item.id }) }}>
        <span className="flex items-center justify-between gap-3"><span className="font-semibold">{item.title}{!item.read && <span className="ml-2 text-sm text-brand-600">● <span className="sr-only">{t('Non lue')}</span></span>}</span><time className="muted text-xs" dateTime={item.createdAt}>{dateOf(item.createdAt)}</time></span>
        <span className="block whitespace-pre-line text-sm">{item.body}</span></button></li>)}</ul>}
    {page?.nextCursor && <button className="secondary" disabled={busy} onClick={() => void loadMore()}>{t('Charger la suite')}</button>}
  </section>
}
