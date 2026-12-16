import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { api, ApiError, dateOf, HandledError, json, list, nameOf, type Family, type Household, type Id, type Occasion, type OccasionSelection, type Onboarding, type Person, type Reservation, type Todo, type Wish } from './api'
import { localizeMessage, occasionLabel, type TranslationKey } from './locale'
import { useTranslation } from './language-context'
import { familyPath, matchRoute, pagePath, personWishesPath, reservationPath, wishPath } from './routes'
import { Avatar } from './components/atoms/Avatar'
import { Icon, type IconName } from './components/atoms/Icon'
import { Empty, SectionTitle } from './components/molecules/Empty'
import { ManagedListsBar } from './components/molecules/ManagedListsBar'
import { SortableWishList } from './components/organisms/SortableWishList'
import { WishCard } from './components/organisms/WishCard'
import { type Modal, type Page, type ReservationStatus, type WishFilters } from './app-types'
import { FamilyHouseholds, FamilyManagement, HouseholdCard, HouseholdPanel, JoinFamily, OccasionForm, RoleBadges } from './features/families/FamilyComponents'
import { Guidance } from './features/dashboard/Guidance'
import { ProfileForm, ProfileMenu } from './features/profile/ProfileComponents'
import { OffListForm, OffListGiftCard, ReservationForm, ReservationRow } from './features/reservations/ReservationComponents'
import { selectionOf, statusNotices } from './features/reservations/model'
import { HistoryPanel } from './features/history/HistoryPanel'
import { SearchPanel } from './features/search/SearchPanel'
import { WishDetail } from './features/wishes/WishDetail'
import { WishEditForm, WishForm } from './features/wishes/WishForm'
import { useReorderQueue, type ReorderQueue } from './reorder'
import { NotificationInbox, NotificationSettings } from './features/notifications/Notifications'
import { disableDevicePush, reconcilePushAccount } from './features/notifications/push'
import { InstallPensa } from './pwa/InstallPensa'
import { clearOfflineSnapshot, offlineWishList, readOfflineSnapshot, saveOfflineSnapshot, type OfflineWishList, type OfflineWishSnapshot } from './features/offline/storage'
import type { NotificationPage } from '../../../packages/contracts/src/index'

const nav: { page: Page; label: TranslationKey; icon: IconName }[] = [
  { page: 'dashboard', label: 'Tableau de bord', icon: 'home' },
  { page: 'wishes', label: 'Mes envies', icon: 'heart' },
  { page: 'household', label: 'Mon foyer', icon: 'home' },
  { page: 'families', label: 'Mes familles', icon: 'users' },
  { page: 'reservations', label: 'Réservations', icon: 'gift' },
  { page: 'history', label: 'Historique', icon: 'clock' },
  { page: 'search', label: 'Rechercher', icon: 'search' },
  { page: 'notifications', label: 'Notifications', icon: 'clock' },
]
const titleByPage: Record<Page, TranslationKey> = {
  dashboard: 'Tableau de bord', wishes: 'Mes envies', household: 'Mon foyer', families: 'Mes familles',
  reservations: 'Réservations', history: 'Historique', search: 'Rechercher', profile: 'Mon profil', notifications: 'Notifications',
}

type PersonWishesFetchState = { status: 'loading' } | { status: 'ready'; items: Wish[]; signature: string } | { status: 'denied'; signature: string }
type PersonGiftsFetchState = { status: 'loading' } | { status: 'ready'; items: Reservation[] } | { status: 'denied' }

// Mounted only while the route is on this person (see the call site, which only
// renders it when `selectedPerson` resolves, and keys it by person id). Each mount
// starts fresh at `{ status: 'loading' }`, so navigating away and back — including via
// browser back/forward to the very same history entry, which reuses the same
// `location.key` — always re-resolves this person's wishes/off-list gifts against the
// authorized API before showing anything, instead of reusing cached data that may no
// longer reflect the viewer's current access. The wishes `signature` (filters + revision)
// is a separate, smaller-scoped freshness check *within* a single mount — it only tells
// us whether the currently rendered items match the currently requested filters, so a
// managed-list reorder is never enabled against a stale, about-to-be-replaced filtered view.
function PersonWishesPanel({ person, me, filters, curating, busy, managedMembers, revision, onSelf, onPerson, onFilterChange, onOpenWish, onReserve, onEdit, onRemoveWish, onOpenWishDetail, onOpenOffList, onRequestGift, onOpenReservation, reorderQueue }: {
  person: Person; me: Person; filters: WishFilters; curating: boolean; busy: boolean; managedMembers: Person[]; revision: number
  onSelf: () => void; onPerson: (person: Person) => void; onFilterChange: (key: keyof WishFilters, value: string) => void
  onOpenWish: (owner: Person) => void; onReserve: (wish: Wish) => void; onEdit: (wish: Wish) => void; onRemoveWish: (wish: Wish) => void
  onOpenWishDetail: (wish: Wish) => void; onOpenOffList: (person: Person) => void; onRequestGift: (gift: Reservation) => void; onOpenReservation: (id: Id) => void
  reorderQueue: ReorderQueue
}) {
  const { t } = useTranslation()
  const signature = `${filters.tag}|${filters.availability}|${filters.minPrice}|${filters.maxPrice}|${revision}`
  const [wishesState, setWishesState] = useState<PersonWishesFetchState>({ status: 'loading' })
  const [giftsState, setGiftsState] = useState<PersonGiftsFetchState>({ status: 'loading' })
  useEffect(() => {
    let active = true
    const query = new URLSearchParams()
    if (filters.tag.trim()) query.set('tag', filters.tag.trim())
    if (filters.availability) query.set('availability', filters.availability)
    if (filters.minPrice.trim()) query.set('minPrice', filters.minPrice.trim())
    if (filters.maxPrice.trim()) query.set('maxPrice', filters.maxPrice.trim())
    const suffix = query.size ? `?${query}` : ''
    api<Wish[]>(`/users/${encodeURIComponent(String(person.id))}/wishes${suffix}`).then(data => { if (active) setWishesState({ status: 'ready', items: list(data), signature }) }).catch(() => { if (active) setWishesState({ status: 'denied', signature }) })
    return () => { active = false }
  }, [person.id, filters.tag, filters.availability, filters.minPrice, filters.maxPrice, revision, signature])
  useEffect(() => {
    let active = true
    api<Reservation[]>(`/users/${encodeURIComponent(String(person.id))}/off-list`).then(data => { if (active) setGiftsState({ status: 'ready', items: list(data) }) }).catch(() => { if (active) setGiftsState({ status: 'denied' }) })
    return () => { active = false }
  }, [person.id, revision])

  const wishesReady = wishesState.status === 'ready' && wishesState.signature === signature
  const wishesDenied = wishesState.status === 'denied' && wishesState.signature === signature
  if (wishesDenied) return <Empty icon="users" title={t('Personne introuvable')} text={t('Cette personne n’existe pas ou vous n’avez pas accès à sa liste.')}/>
  const personWishes = wishesReady ? reorderQueue.arrange(String(person.id), wishesState.items) : []
  const personGifts = giftsState.status === 'ready' ? giftsState.items : []
  const filtersActive = !!(filters.tag.trim() || filters.availability || filters.minPrice.trim() || filters.maxPrice.trim())
  const canReorder = curating && !filtersActive && wishesReady
  function reorderWishes(from: number, to: number) {
    if (!wishesReady || busy || from === to || from < 0 || to < 0 || from >= personWishes.length || to >= personWishes.length) return
    reorderQueue.move(String(person.id), personWishes, from, to)
  }
  return <>
    {curating && <ManagedListsBar me={me} managed={managedMembers} activeId={person.id} onSelf={onSelf} onPerson={onPerson}/>}
    {curating && <div className="card mb-6 flex flex-wrap items-center justify-between gap-3 border-sage-200 bg-sage-50 p-4"><div><p className="eyebrow">{t('LISTE GÉRÉE PAR VOTRE FOYER')}</p><p className="muted mt-1">{t('{name} n’a pas de compte : vous tenez sa liste à sa place.', { name: nameOf(person) })}</p></div><button className="primary" onClick={() => onOpenWish(person)}><Icon name="plus" size={17}/> {t('Ajouter une envie')}</button></div>}
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><p className="muted">{t('Une idée qui n’est pas sur sa liste ?')}</p><button className="secondary" onClick={() => onOpenOffList(person)}><Icon name="plus" size={17}/> {t('Prévoir un cadeau hors liste')}</button></div>
    <div className="card mb-6 grid gap-4 p-4 lg:grid-cols-4">
      <div><label className="label" htmlFor="filter-tag">{t('Tag')}</label><input className="field" id="filter-tag" value={filters.tag} onChange={event => onFilterChange('tag', event.target.value)} placeholder={t('Ex. : livres')}/></div>
      <div><label className="label" htmlFor="filter-availability">{t('Disponibilité')}</label><select className="field" id="filter-availability" value={filters.availability} onChange={event => onFilterChange('availability', event.target.value)}><option value="">{t('Toutes')}</option><option value="available">{t('Disponibles')}</option><option value="reserved">{t('Réservées')}</option></select></div>
      <div><label className="label" htmlFor="filter-min-price">{t('Prix minimum (€)')}</label><input className="field" id="filter-min-price" type="number" min="0" step="0.01" value={filters.minPrice} onChange={event => onFilterChange('minPrice', event.target.value)} placeholder="0"/></div>
      <div><label className="label" htmlFor="filter-max-price">{t('Prix maximum (€)')}</label><input className="field" id="filter-max-price" type="number" min="0" step="0.01" value={filters.maxPrice} onChange={event => onFilterChange('maxPrice', event.target.value)} placeholder={t('Sans limite')}/></div>
    </div>
    {!wishesReady && wishesState.status === 'loading' ? <p role="status" className="muted">{t('Chargement de la liste…')}</p> : personWishes.length
      ? curating
        ? <>{filtersActive && <p className="muted mb-4">{t('Supprimez les filtres pour réorganiser cette liste.')}</p>}<SortableWishList wishes={personWishes} busy={busy} canReorder={canReorder} curated onReorder={reorderWishes} onEdit={onEdit} onDelete={onRemoveWish} onReserve={onReserve} onOpen={onOpenWishDetail}/></>
        : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{personWishes.map(wish => <WishCard key={wish.id} wish={wish} mine={String(wish.ownerId) === String(me.id)} curated={curating} onReserve={() => onReserve(wish)} onEdit={() => onEdit(wish)} onDelete={() => onRemoveWish(wish)} onOpen={() => onOpenWishDetail(wish)}/>)}</div>
      : <Empty icon="heart" title={t('Aucune envie trouvée')} text={curating ? t('Ajoutez ses idées de cadeaux pour que vos proches sachent quoi offrir.') : t('Modifiez les filtres pour découvrir d’autres envies.')} action={curating ? <button className="primary" onClick={() => onOpenWish(person)}><Icon name="plus" size={18}/> {t('Ajouter une envie')}</button> : undefined}/>}
    <div className="mt-9"><SectionTitle icon="spark" tone="clay" kicker={t('SANS PASSER PAR LA LISTE')} title={t('Cadeaux prévus hors liste')}/>{giftsState.status === 'loading' ? <p role="status" className="muted">{t('Chargement des cadeaux…')}</p> : personGifts.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{personGifts.map(gift => <OffListGiftCard key={gift.id} gift={gift} me={me} busy={busy} onRequest={() => onRequestGift(gift)} onOpen={() => onOpenReservation(gift.id)}/>)}</div> : <p className="muted rounded-xl bg-brand-50 p-4">{t('Aucun cadeau hors liste partagé pour {name}. Une idée qui n’est pas sur sa liste ? Prévoyez-la ici, sans qu’il ou elle ne le voie.', { name: nameOf(person) })}</p>}</div>
  </>
}
export function AuthenticatedApp({ me, onLogout, onProfile }: { me: Person; onLogout: () => void; onProfile: (person: Person) => void }) {
  const { locale, t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const route = matchRoute(location.pathname)
  const personBackPage = location.state?.fromHousehold === true ? 'household' : 'families'
  const navPage: Page | null = route.page === 'personWishes' ? personBackPage : route.page === 'notFound' ? null : route.page
  const [mobileNav, setMobileNav] = useState(false)
  const [families, setFamilies] = useState<Family[]>([])
  const [households, setHouseholds] = useState<Household[]>([])
  const [users, setUsers] = useState<Person[]>([])
  const [wishes, setWishes] = useState<Wish[]>([])
  const [sharedWishes, setSharedWishes] = useState<Wish[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [dashboard, setDashboard] = useState<Record<string, unknown>>({})
  const routePersonId = route.page === 'personWishes' ? route.personId : undefined
  const isSelfRoute = routePersonId !== undefined && String(routePersonId) === String(me.id)
  const selectedPerson = routePersonId && !isSelfRoute ? users.find(person => String(person.id) === String(routePersonId)) ?? null : null
  const routeFamilyId = route.page === 'families' ? route.familyId : undefined
  const [occasionFamily, setOccasionFamily] = useState<Family | null>(null)
  const [familyNameOverride, setFamilyNameOverride] = useState<{ id: Id; name: string } | null>(null)
  const personFilters: WishFilters = { tag: searchParams.get('tag') ?? '', availability: searchParams.get('availability') ?? '', minPrice: searchParams.get('minPrice') ?? '', maxPrice: searchParams.get('maxPrice') ?? '' }
  const [revision, setRevision] = useState(0)
  const [modal, setModal] = useState<Modal>(null)
  const [selectedWish, setSelectedWish] = useState<Wish | null>(null)
  const [wishOwner, setWishOwner] = useState<Person | null>(null)
  const [occasions, setOccasions] = useState<Occasion[]>([])
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadedAccountData, setLoadedAccountData] = useState<{ me: Person; revision: number } | null>(null)
  const [offlineSnapshot, setOfflineSnapshot] = useState<OfflineWishSnapshot | null>(null)
  const [offlineBusy, setOfflineBusy] = useState(false)
  const offlineLogoutRequested = useRef(false)
  const [unreadNotifications, setUnreadNotifications] = useState(0)
  const [notificationRevision, setNotificationRevision] = useState(0)
  const notificationsChanged = useCallback(() => setNotificationRevision(value => value + 1), [])
  const reorderQueue = useReorderQueue(me.id)
  const [offListRecipient, setOffListRecipient] = useState<Person | null>(null)
  const [offListOccasion, setOffListOccasion] = useState<OccasionSelection | null>(null)
  const accountDataReady = loadedAccountData?.me === me && loadedAccountData.revision === revision
  const refresh = () => { setLoading(true); setRevision(value => value + 1) }
  const handleError = useCallback((problem: unknown) => setError(problem instanceof HandledError ? '' : problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.')), [t])

  useEffect(() => {
    let active = true
    async function initialize() {
      await reconcilePushAccount(String(me.id))
      await api('/notifications/preferences/initialize', json('POST', {
        locale, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      }))
    }
    initialize().catch(problem => { if (active) handleError(problem) })
    return () => { active = false }
  }, [me.id, locale, handleError])
  useEffect(() => {
    let active = true
    const load = () => {
      if (document.hidden) return
      api<NotificationPage>('/notifications').then(page => { if (active) setUnreadNotifications(page.unreadCount) })
        .catch(problem => { if (active) { setUnreadNotifications(0); handleError(problem) } })
    }
    load()
    const interval = window.setInterval(load, 60_000)
    window.addEventListener('focus', load)
    document.addEventListener('visibilitychange', load)
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', load); document.removeEventListener('visibilitychange', load) }
  }, [me.id, notificationRevision, location.pathname, handleError])

  // The root path and a logged-out person's own `/users/:id/wishes` URL are not real
  // destinations; redirect them without ever flashing a "not found" state.
  useEffect(() => {
    if (location.pathname === '/') navigate('/dashboard', { replace: true })
    else if (isSelfRoute) navigate('/wishes', { replace: true })
  }, [location.pathname, isSelfRoute, navigate])

  useEffect(() => {
    let active = true
    Promise.all([
      api<unknown>('/dashboard'), api<Family[]>('/families'), api<Person[]>('/users'),
      api<Wish[]>('/wishes'), api<Reservation[]>('/reservations'), api<Household[]>('/households'),
    ]).then(([dash, familyList, people, wishList, bookings, householdList]) => {
      if (!active) return
      setDashboard(dash && typeof dash === 'object' && !Array.isArray(dash) ? dash as Record<string, unknown> : {})
      setFamilies(list<Family>(familyList)); setUsers(list<Person>(people)); setHouseholds(list<Household>(householdList))
      setWishes(list<Wish>(wishList)); setReservations(list<Reservation>(bookings))
      setLoadedAccountData({ me, revision })
      const relatives = list<Person>(people).filter(relative => relative.id !== me.id)
      void Promise.allSettled(relatives.map(relative => api<Wish[]>(`/users/${encodeURIComponent(String(relative.id))}/wishes`)))
        .then(results => {
          if (active) setSharedWishes(results.flatMap(result => result.status === 'fulfilled' ? list<Wish>(result.value) : []))
        })
    }).catch(problem => { if (active) handleError(problem) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [me, revision, handleError])

  async function perform(action: () => Promise<unknown>, success: string, close = true) {
    setBusy(true); setError('')
    try {
      await reorderQueue.flush()
      await action()
      setWishes(current => reorderQueue.arrange(String(me.id), current))
      reorderQueue.reset()
      if (close) setModal(null)
      setNotice(success); refresh()
      return true
    } catch (problem) { handleError(problem); return false }
    finally { setBusy(false) }
  }
  function go(next: Page) { navigate(pagePath[next]); setMobileNav(false); setError(''); setNotice('') }
  function openReservation(id: Id) { navigate(reservationPath(String(id))); setMobileNav(false); setError(''); setNotice('') }
  async function changeStatus(id: Id, status: ReservationStatus, title?: string) {
    if (status === 'gifted' && !window.confirm(t('Marquer « {title} » comme offert ? Cette étape est définitive.', { title: title ?? '' }))) return false
    return perform(() => api(`/reservations/${id}`, json('PATCH', { status })), t(statusNotices[status]), false)
  }
  function openReserve(wish: Wish) {
    setSelectedWish(wish); setError(''); setModal('reservation')
    api<Occasion[]>(`/occasions?recipientId=${encodeURIComponent(String(wish.ownerId ?? ''))}`).then(data => setOccasions(list(data))).catch(handleError)
  }
  function openOccasion(family: Family) { setOccasionFamily(family); setModal('occasion'); setError('') }
  function openOffList(person?: Person | null, occasion?: Occasion | null) {
    setOffListRecipient(person ?? null); setOffListOccasion(occasion ? selectionOf(occasion) : null)
    setModal('offList'); setError('')
  }
  const requestGift = (gift: Reservation) => perform(() => api(`/reservations/${gift.id}/requests`, json('POST', {})), t('Demande de participation envoyée.'), false)
  async function removeWish(wish: Wish) {
    if (window.confirm(t('Supprimer « {title} » de votre liste ?', { title: wish.title }))) await perform(() => api(`/wishes/${wish.id}`, { method: 'DELETE' }), t('Envie supprimée.'))
  }
  function reorder(from: number, to: number) {
    if (busy || from === to || from < 0 || to < 0 || from >= myWishes.length || to >= myWishes.length) return
    reorderQueue.move(String(me.id), myWishes, from, to)
  }
  const myWishes = reorderQueue.arrange(String(me.id), wishes.filter(wish => String(wish.ownerId) === String(me?.id) || wish.ownerId == null))
  const allPeople = users
  const familyPeople = [...new Map(families.flatMap(family => family.members ?? []).map(person => [String(person.id), person])).values()]
  const activeFamilyRaw = routeFamilyId ? families.find(family => String(family.id) === String(routeFamilyId)) ?? null : null
  const activeFamily = activeFamilyRaw && familyNameOverride && String(familyNameOverride.id) === String(activeFamilyRaw.id) ? { ...activeFamilyRaw, name: familyNameOverride.name } : activeFamilyRaw
  const dashboardOccasions = list<Occasion>(dashboard.occasions)
  const dashboardReservations = list<Reservation>(dashboard.reservations)
  const dashboardParticipating = list<Reservation>(dashboard.participating)
  const dashboardTodos = list<Todo>(dashboard.todos)
  const dashboardOpenGifts = list<Reservation>(dashboard.openGifts)
  const onboarding = dashboard.onboarding as Onboarding | undefined
  const myHousehold = useMemo(() => households.find(household => household.mine), [households])
  const isHouseholdAdmin = myHousehold?.members?.find(member => String(member.id) === String(me.id))?.householdAdmin ?? !!me.householdAdmin
  const otherHouseholds = households.filter(household => !household.mine)
  const curating = isHouseholdAdmin && !!selectedPerson && !!myHousehold?.members?.some(member => String(member.id) === String(selectedPerson.id) && member.managed)
  const managedMembers = useMemo(() => isHouseholdAdmin ? (myHousehold?.members ?? []).filter(member => member.managed) : [], [isHouseholdAdmin, myHousehold])
  useEffect(() => {
    if (!accountDataReady) return
    let active = true
    let running = false
    const refreshSavedCopy = async () => {
      if (!active || running || offlineLogoutRequested.current) return
      running = true
      let syncing = false
      try {
        const previous = await readOfflineSnapshot()
        if (!active) return
        if (!previous) { setOfflineSnapshot(null); return }
        if (previous.accountId !== String(me.id)) {
          await clearOfflineSnapshot()
          if (active) setOfflineSnapshot(null)
          return
        }
        setOfflineSnapshot(previous)
        if (!navigator.onLine) return
        syncing = true
        setOfflineBusy(true)
        const results = await Promise.allSettled([
          api<Wish[]>('/wishes'),
          ...managedMembers.map(member => api<Wish[]>(`/users/${encodeURIComponent(String(member.id))}/wishes`)),
        ])
        if (!active || offlineLogoutRequested.current) return
        const statusOf = (result: PromiseSettledResult<Wish[]>) => result.status === 'rejected' && result.reason instanceof ApiError ? result.reason.status : null
        if (results.some(result => statusOf(result) === 401)) {
          await clearOfflineSnapshot()
          if (active) setOfflineSnapshot(null)
          return
        }
        const ownResult = results[0]
        if (ownResult.status === 'rejected' && [403, 404].includes(statusOf(ownResult) ?? 0)) {
          await clearOfflineSnapshot()
          if (active) setOfflineSnapshot(null)
          return
        }
        const previousByOwner = new Map(previous.lists.map(saved => [saved.ownerId, saved]))
        const ownList = ownResult.status === 'fulfilled'
          ? offlineWishList(String(me.id), nameOf(me), false, list<Wish>(ownResult.value))
          : previousByOwner.get(String(me.id))
        if (!ownList) return
        const nextLists: OfflineWishList[] = [ownList]
        managedMembers.forEach((member, index) => {
          const result = results[index + 1]
          if (result.status === 'fulfilled') {
            nextLists.push(offlineWishList(String(member.id), nameOf(member), true, list<Wish>(result.value)))
          } else if (![401, 403, 404].includes(statusOf(result) ?? 0)) {
            const oldList = previousByOwner.get(String(member.id))
            if (oldList) nextLists.push(oldList)
          }
        })
        const nextSnapshot: OfflineWishSnapshot = { schemaVersion: 1, accountId: String(me.id), accountName: nameOf(me), lists: nextLists }
        if (offlineLogoutRequested.current) return
        await saveOfflineSnapshot(nextSnapshot)
        if (active) setOfflineSnapshot(nextSnapshot)
        const failed = results.find(result => result.status === 'rejected' && ![401, 403, 404].includes(statusOf(result) ?? 0))
        if (failed?.status === 'rejected' && active) handleError(failed.reason)
      } catch (problem) {
        if (active) handleError(problem)
      } finally {
        running = false
        if (active && syncing) setOfflineBusy(false)
      }
    }
    void refreshSavedCopy()
    window.addEventListener('online', refreshSavedCopy)
    return () => { active = false; window.removeEventListener('online', refreshSavedCopy) }
  }, [accountDataReady, me, managedMembers, handleError])
  const curatesOwner = (ownerId: string) => managedMembers.some(member => String(member.id) === ownerId)
  const openWish = (owner: Person | null = null) => { setWishOwner(owner); setModal('wish'); setError('') }
  const openPerson = (person: Person) => {
    setMobileNav(false); setError(''); setNotice('')
    navigate(String(person.id) === String(me.id) ? pagePath.wishes : personWishesPath(String(person.id)), { state: { fromHousehold: route.page === 'household' || (route.page === 'personWishes' && personBackPage === 'household') } })
  }
  async function saveOfflineCopy() {
    if (offlineLogoutRequested.current) return
    setOfflineBusy(true)
    setError('')
    try {
      const [ownWishes, ...managedLists] = await Promise.all([
        api<Wish[]>('/wishes'),
        ...managedMembers.map(member => api<Wish[]>(`/users/${encodeURIComponent(String(member.id))}/wishes`)),
      ])
      if (offlineLogoutRequested.current) return
      const savedAt = new Date().toISOString()
      const snapshot: OfflineWishSnapshot = {
        schemaVersion: 1,
        accountId: String(me.id),
        accountName: nameOf(me),
        lists: [
          offlineWishList(String(me.id), nameOf(me), false, list<Wish>(ownWishes), savedAt),
          ...managedMembers.map((member, index) => offlineWishList(String(member.id), nameOf(member), true, list<Wish>(managedLists[index]), savedAt)),
        ],
      }
      await saveOfflineSnapshot(snapshot)
      setOfflineSnapshot(snapshot)
      setNotice(t('Listes enregistrées pour une consultation hors ligne.'))
    } catch (problem) {
      if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) {
        try { await clearOfflineSnapshot(); setOfflineSnapshot(null) }
        catch (storageError) { handleError(storageError); return }
      }
      handleError(problem)
    } finally { setOfflineBusy(false) }
  }
  async function removeOfflineCopy() {
    setOfflineBusy(true)
    try {
      await clearOfflineSnapshot()
      setOfflineSnapshot(null)
      setNotice(t('Copie hors ligne supprimée.'))
    } catch (problem) { handleError(problem) }
    finally { setOfflineBusy(false) }
  }
  const logout = async () => {
    offlineLogoutRequested.current = true
    try { await clearOfflineSnapshot(); setOfflineSnapshot(null) }
    catch (problem) { offlineLogoutRequested.current = false; handleError(problem); return }
    const ok = await perform(async () => {
      try { await disableDevicePush() }
      catch { console.warn('Device push cleanup failed; closing the server session and its subscriptions.') }
      await api('/auth/logout', { method: 'POST' })
    }, t('Déconnexion réussie.'))
    if (ok) { navigate(pagePath.dashboard, { replace: true }); onLogout() }
    else offlineLogoutRequested.current = false
  }
  const setPersonFilter = (key: keyof WishFilters, value: string) => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      if (value) next.set(key, value); else next.delete(key)
      return next
    }, { replace: true })
  }

  return <div className="min-h-screen bg-surface lg:flex">
    {mobileNav && <button className="fixed inset-0 z-30 bg-ink-900/40 lg:hidden" aria-label={t('Fermer le menu')} onClick={() => setMobileNav(false)} />}
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[260px] shrink-0 flex-col overflow-y-auto border-r border-line bg-white px-4 py-7 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${mobileNav ? 'translate-x-0' : '-translate-x-full'}`}>
      <button className="mb-11 flex items-center gap-2.5 px-3 text-left" onClick={() => go('dashboard')} aria-label={t('Pensa, accueil')}><span className="flex size-10 items-center justify-center rounded-2xl bg-brand-600 text-white"><Icon name="gift" size={23}/></span><span className="font-['Outfit'] text-[27px] font-extrabold tracking-[-.06em] text-ink-900">pensa<span className="text-brand-400">.</span></span></button>
      <span className="eyebrow mb-3 px-3">{t('Menu principal')}</span>
      <nav aria-label={t('Navigation principale')} className="space-y-1">
        {nav.map(item => <button key={item.page} onClick={() => go(item.page)} aria-current={navPage === item.page ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold transition ${navPage === item.page ? 'bg-brand-50 text-brand-600' : 'text-ink-500 hover:bg-brand-50 hover:text-brand-600'}`}><Icon name={item.icon} size={19}/>{t(item.label)}</button>)}
      </nav>
      <div className="mt-auto px-2">
        <InstallPensa/>
        <div className="mb-5 rounded-2xl bg-brand-50 p-4"><Icon name="spark" size={20} className="mb-2 text-brand-500"/><p className="font-['Outfit'] text-sm font-bold">{t('Rien à retenir')}</p><p className="mt-1 text-xs leading-relaxed text-ink-500">{t('Pensa suit les dates, les listes et les cadeaux à votre place.')}</p></div>
        <p className="mb-2 px-1 text-xs leading-relaxed text-ink-500">{t('Application entièrement générée par IA. Code ouvert sous licence MIT.')}</p>
      </div>
    </aside>
    <div className="min-w-0 flex-1">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-line bg-white/95 px-3 backdrop-blur lg:h-[74px] lg:px-9">
        <div className="flex min-w-0 flex-1 items-center gap-2 lg:gap-3"><button className="icon-button lg:hidden" aria-label={t('Ouvrir le menu')} onClick={() => setMobileNav(true)}><Icon name="menu"/></button><p className="truncate font-['Outfit'] text-lg font-semibold">{selectedPerson ? nameOf(selectedPerson) : activeFamily ? activeFamily.name : route.page === 'notFound' ? t('Page introuvable') : t(titleByPage[navPage ?? 'dashboard'])}</p></div>
        <div className="flex shrink-0 items-center gap-1 lg:gap-3"><button className="secondary relative" aria-label={`${t('Notifications')} (${unreadNotifications})`} onClick={() => go('notifications')}><Icon name="clock"/>{unreadNotifications > 0 && <span className="text-xs font-bold">{unreadNotifications}</span>}</button><button className="icon-button" aria-label={t('Rechercher')} onClick={() => go('search')}><Icon name="search"/></button><span className="hidden h-7 w-px bg-line sm:block"/><ProfileMenu me={me} busy={busy} onProfile={() => go('profile')} onLogout={() => void logout()}/></div>
      </header>
      <main className="mx-auto max-w-[1300px] px-3 pb-10 pt-5 sm:px-5 lg:px-9 lg:pb-16 lg:pt-10">
        {!!reorderQueue.error && <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><p>{t('Ordre non enregistré. Réessayez avant de quitter la page.')}</p><p>{localizeMessage(reorderQueue.error instanceof Error ? reorderQueue.error.message : t('Une erreur inattendue est survenue.'), locale)}</p><button className="secondary mt-3" disabled={busy} onClick={() => { setError(''); setBusy(true); void reorderQueue.flush(true).catch(handleError).finally(() => setBusy(false)) }}>{t('Réessayer')}</button></div>}
        {!reorderQueue.error && reorderQueue.touched && <p role="status" className="muted mb-3">{t(reorderQueue.pending ? 'Enregistrement de l’ordre…' : 'Ordre enregistré.')}</p>}
        {error && <div role="alert" className="mb-6 flex items-start justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{localizeMessage(error, locale)}<button aria-label={t('Masquer l’erreur')} onClick={() => setError('')}><Icon name="close" size={16}/></button></div>}
        {notice && <div role="status" className="mb-6 flex items-start justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{localizeMessage(notice, locale)}<button aria-label={t('Masquer la notification')} onClick={() => setNotice('')}><Icon name="close" size={16}/></button></div>}
        {loading && <p role="status" className="muted mb-3">{t('Actualisation des données…')}</p>}
        {route.page === 'dashboard' && <><div className="compact-panel relative mb-8 overflow-hidden rounded-[26px] bg-brand-100 px-7 py-9 sm:px-10 sm:py-11"><div className="relative z-10 max-w-[580px]"><p className="eyebrow mb-3">{t('VOTRE ORGANISATION DU JOUR')}</p><h1 className="font-['Outfit'] text-3xl font-bold leading-tight tracking-tight text-ink-900 sm:text-[42px]">{t('Bonjour {name}', { name: me.firstName || t('vous') })} <span aria-hidden="true">👋</span></h1><p className="mt-3 max-w-md text-sm leading-relaxed text-ink-500 sm:text-base">{t('Voici ce qui arrive et ce qu’il reste à faire. Le reste vous attend ici, vous n’avez rien à retenir.')}</p><button className="primary mt-6" onClick={() => openWish()}><Icon name="plus" size={18}/> {t('Ajouter une envie')}</button></div><div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-20 size-72 rounded-full border-[38px] border-white/20 sm:right-0"/><div aria-hidden="true" className="pointer-events-none absolute -bottom-36 right-20 size-72 rounded-full bg-white/25"/></div>
          <div className="mb-9 grid gap-4 sm:grid-cols-3">{[
            { label: t('Mes envies'), count: myWishes.length, icon: 'heart' as IconName, color: 'bg-brand-50 text-brand-500', target: 'wishes' as Page },
            { label: t('Mes familles'), count: families.length, icon: 'users' as IconName, color: 'bg-clay-50 text-clay-500', target: 'families' as Page },
            { label: t('Réservations'), count: reservations.length, icon: 'gift' as IconName, color: 'bg-sage-50 text-sage-600', target: 'reservations' as Page },
          ].map(stat => <button key={stat.target} onClick={() => go(stat.target)} className="compact-panel card flex items-center gap-4 p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md"><span className={`rounded-2xl p-3 ${stat.color}`}><Icon name={stat.icon} size={23}/></span><span><strong className="block font-['Outfit'] text-2xl">{stat.count}</strong><span className="muted">{stat.label}</span></span><Icon name="chevron" size={17} className="ml-auto text-ink-400"/></button>)}</div>
          <Guidance me={me} onboarding={onboarding} todos={dashboardTodos} busy={busy} onAddWish={() => openWish()} onGo={go} onPerson={openPerson} onReservation={openReservation} onStatus={changeStatus}/>
          {managedMembers.length > 0 && <div className="mb-9"><SectionTitle icon="heart" tone="sage" kicker={t('LES LISTES QUE JE TIENS')} title={t('Les listes gérées par mon foyer')}/><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{managedMembers.map(member => <button key={member.id} onClick={() => openPerson(member)} className="compact-panel card flex items-center gap-4 p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"><Avatar person={member}/><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{nameOf(member)}</span><span className="muted">{t('Voir et compléter sa liste')}</span></span><Icon name="chevron" size={17} className="shrink-0 text-ink-400"/></button>)}</div></div>}
          <section className="mb-9" aria-label={t('Les personnes de mes familles')}>
            <SectionTitle icon="users" kicker={t('VOS PROCHES')} title={t('Les personnes de mes familles')}/>
            {familyPeople.length ? <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{familyPeople.map(person => <li key={person.id}><button type="button" onClick={() => openPerson(person)} aria-label={String(person.id) === String(me.id) ? t('Voir mes envies') : t('Voir les envies de {name}', { name: nameOf(person) })} className="compact-panel card flex min-h-11 w-full items-center gap-4 p-5 text-left transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"><Avatar person={person}/><span className="min-w-0 flex-1 truncate font-semibold">{nameOf(person)}{String(person.id) === String(me.id) && <span className="muted font-normal"> {t('(vous)')}</span>}</span><Icon name="chevron" size={17} className="shrink-0 text-ink-400"/></button></li>)}</ul> : !loading && <Empty icon="users" title={t('Aucune personne dans vos familles')} text={t('Les membres de vos familles apparaîtront ici.')}/>}
          </section>
          {dashboardOpenGifts.length > 0 && <div className="mb-9"><SectionTitle icon="spark" tone="clay" kicker={t('HORS LISTE')} title={t('Cadeaux ouverts aux participations')}/><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{dashboardOpenGifts.map(gift => <OffListGiftCard key={gift.id} gift={gift} me={me} busy={busy} showRecipient onRequest={() => void requestGift(gift)} onOpen={() => openReservation(gift.id)} onRecipient={gift.recipient ? () => openPerson(gift.recipient!) : undefined}/>)}</div></div>}
          <div className="mb-9 grid grid-cols-1 gap-5 *:min-w-0 lg:grid-cols-2">
            <div><SectionTitle icon="calendar" kicker={t('À VENIR')} title={t('Les prochaines occasions')}/>{dashboardOccasions.length ? <div className="card divide-y divide-line-soft">{dashboardOccasions.slice(0, 4).map(occasion => {
              const label = occasionLabel(occasion.name, locale, { kind: occasion.kind, year: occasion.nextDate ? Number(occasion.nextDate.slice(0, 4)) : null, birthDate: occasion.person?.birthDate })
              const entry = <><span className="rounded-xl bg-brand-50 p-2 text-brand-600"><Icon name="calendar" size={19}/></span><div className="min-w-0 flex-1 text-left"><p className="truncate font-semibold">{label} · {nameOf(occasion.person)}</p><p className="muted">{dateOf(occasion.nextDate)}</p></div></>
              const person = occasion.person
              return person
                ? <div key={`${occasion.id}-${person.id}`} className="flex flex-wrap items-center gap-3 p-4"><button type="button" className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left transition hover:bg-brand-50" onClick={() => openPerson(person)} aria-label={t('Voir les envies de {name}', { name: nameOf(person) })}>{entry}<Icon name="chevron" size={17} className="shrink-0 text-ink-400"/></button>{String(person.id) !== String(me.id) && selectionOf(occasion) && <button className="secondary !px-3 !py-2 text-xs" onClick={() => openOffList(person, occasion)} aria-label={t('Prévoir un cadeau hors liste pour {name}', { name: nameOf(person) })}><Icon name="gift" size={16}/> {t('Cadeau hors liste')}</button>}</div>
                : <div key={occasion.id} className="flex items-center gap-3 p-4">{entry}</div>
            })}</div> : <Empty icon="calendar" title={t('Aucune date à venir')} text={t('Les occasions de vos proches apparaîtront ici.')}/>}</div>
            <div><SectionTitle icon="gift" kicker={t('EN PRÉPARATION')} title={t('Les cadeaux partagés')}/>{dashboardReservations.length || dashboardParticipating.length ? <div className="compact-panel card p-6"><p className="text-lg font-semibold">{t(dashboardReservations.length === 1 ? '{count} réservation organisée' : '{count} réservations organisées', { count: dashboardReservations.length })}</p><p className="muted mt-2">{t(dashboardParticipating.length === 1 ? '{count} cadeau auquel vous participez' : '{count} cadeaux auxquels vous participez', { count: dashboardParticipating.length })}</p><button className="secondary mt-5" onClick={() => go('reservations')}>{t('Voir les réservations')} <Icon name="arrow" size={16}/></button></div> : <Empty icon="gift" title={t('Encore rien à préparer')} text={t('Réservez une envie pour organiser un cadeau.')}/>}</div>
          </div>
          <SectionTitle icon="heart" kicker={t('POUR VOUS')} title={t('Les envies de vos proches')} action={<button className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline" onClick={() => go('families')}>{t('Voir la famille')} <Icon name="arrow" size={15}/></button>}/>
          {sharedWishes.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{sharedWishes.slice(0, 4).map(wish => <WishCard key={wish.id} wish={wish} mine={false} onReserve={() => openReserve(wish)} onOpen={() => navigate(wishPath(String(wish.id)))}/>)}</div> : <Empty icon="users" title={t('Aucune envie partagée pour l’instant')} text={t('Les envies de vos proches apparaîtront ici dès qu’ils les partageront.')} action={<button className="secondary" onClick={() => go('families')}>{t('Voir ma famille')}</button>}/>}
        </>}
        {route.page === 'wishes' && (route.wishId
          ? <WishDetail key={route.wishId} id={route.wishId} me={me} users={users} busy={busy} curates={curatesOwner} onReserve={wish => openReserve(wish)} onEdit={wish => { setSelectedWish(wish); setModal('editWish') }} onDelete={wish => void removeWish(wish)}/>
          : <><ManagedListsBar me={me} managed={managedMembers} activeId={null} onSelf={() => go('wishes')} onPerson={openPerson}/><div className="mb-7 flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow mb-2">{t('VOTRE LISTE PERSONNELLE')}</p><h1 className="font-['Outfit'] text-3xl font-bold">{t('Mes envies')} <span className="text-brand-500">({myWishes.length})</span></h1><p className="muted mt-2">{t('Notez vos idées une fois : vos proches sauront quoi offrir.')}</p></div><div className="flex flex-wrap gap-2"><button className="secondary" disabled={!accountDataReady || offlineBusy || busy} onClick={() => void saveOfflineCopy()}>{t(offlineBusy ? 'Enregistrement…' : offlineSnapshot ? 'Mettre à jour la copie hors ligne' : 'Enregistrer mes listes hors ligne')}</button>{offlineSnapshot && <button className="secondary" disabled={offlineBusy || busy} onClick={() => void removeOfflineCopy()}>{t('Supprimer la copie hors ligne')}</button>}<button className="primary" onClick={() => openWish()}><Icon name="plus" size={18}/> {t('Ajouter une envie')}</button></div></div>{offlineSnapshot && <p className="muted mb-4" role="status">{t('Copie hors ligne enregistrée, y compris les listes gérées accessibles.')}</p>}{myWishes.length ? <><p className="muted mb-4">{t('Glissez les envies ou utilisez les flèches pour changer leur priorité.')}</p><SortableWishList wishes={myWishes} busy={busy} canReorder onReorder={reorder} onEdit={wish => { setSelectedWish(wish); setModal('editWish') }} onDelete={wish => void removeWish(wish)} onOpen={wish => navigate(wishPath(String(wish.id)))}/></> : <Empty icon="heart" title={t('Votre liste est encore vide')} text={t('Collez le lien d’un produit et nous vous aiderons à l’ajouter.')} action={<button className="primary" onClick={() => openWish()}><Icon name="plus" size={18}/> {t('Ajouter une envie')}</button>}/>}</>)}
        {route.page === 'household' && <><SectionTitle icon="home" kicker={t('VOTRE FOYER')} title={t('Mon foyer')}/>{myHousehold && <HouseholdPanel household={myHousehold} me={me} isAdmin={isHouseholdAdmin} busy={busy} perform={perform} handleError={handleError} onPerson={openPerson} onGift={openOffList}/>}</>}
        {(route.page === 'families' || route.page === 'personWishes') && <><SectionTitle icon="users" kicker={t('VOS PROCHES')} title={selectedPerson ? t('Les envies de {name}', { name: nameOf(selectedPerson) }) : activeFamily ? activeFamily.name : routePersonId ? t('Personne introuvable') : routeFamilyId ? t('Famille introuvable') : t('Mes familles')} action={routePersonId || routeFamilyId ? <button className="secondary" onClick={() => go(routePersonId ? personBackPage : 'families')}><Icon name="arrowLeft" size={16}/> {t(routePersonId && personBackPage === 'household' ? 'Retour au foyer' : 'Retour aux familles')}</button> : isHouseholdAdmin ? <button className="primary" onClick={() => setModal('family')}><Icon name="plus" size={18}/> {t('Créer une famille')}</button> : undefined}/>
          {routePersonId ? (selectedPerson
            ? <PersonWishesPanel key={String(selectedPerson.id)} person={selectedPerson} me={me} filters={personFilters} curating={curating} busy={busy} managedMembers={managedMembers} revision={revision} onSelf={() => go('wishes')} onPerson={openPerson} onFilterChange={setPersonFilter} onOpenWish={openWish} onReserve={openReserve} onEdit={wish => { setSelectedWish(wish); setModal('editWish') }} onRemoveWish={wish => void removeWish(wish)} onOpenWishDetail={wish => navigate(wishPath(String(wish.id)))} onOpenOffList={openOffList} onRequestGift={gift => void requestGift(gift)} onOpenReservation={openReservation} reorderQueue={reorderQueue}/>
            : !loading ? <Empty icon="users" title={t('Personne introuvable')} text={t('Cette personne n’existe pas ou vous n’avez pas accès à sa liste.')}/> : null)
          : routeFamilyId ? (activeFamily ? <><div className="compact-panel card mb-6 flex flex-wrap items-center justify-between gap-3 p-5"><div><p className="eyebrow">{t('LES MEMBRES')}</p><p className="muted mt-1">{t('Découvrez les envies des membres de cette famille.')}</p></div>{activeFamily.admin && <button className="secondary" onClick={() => openOccasion(activeFamily)}><Icon name="calendar" size={18}/> {t('Ajouter une occasion')}</button>}</div><FamilyHouseholds family={activeFamily} me={me} onPerson={openPerson} onGift={openOffList}/>{activeFamily.admin && <FamilyManagement key={activeFamily.id} family={activeFamily} busy={busy} perform={perform} handleError={handleError} onRename={name => setFamilyNameOverride({ id: activeFamily.id, name })}/>}</>
            : !loading ? <Empty icon="users" title={t('Famille introuvable')} text={t('Cette famille n’existe pas ou vous n’y avez plus accès.')}/> : null)
          : <>
              <div><p className="muted mb-5">{t('Les familles relient votre foyer à d’autres foyers pour organiser les cadeaux ensemble.')}</p>
              {families.length ? <div className="grid gap-5 lg:grid-cols-2">{families.map(family => <article className="compact-panel card flex flex-col p-6" key={family.id}><div className="flex items-start gap-4"><div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600"><Icon name="users" size={25}/></div><div className="min-w-0 flex-1"><h3 className="font-['Outfit'] text-xl font-semibold">{family.name}</h3><p className="muted mt-1">{family.admin ? t('Famille administrée') : t('Famille partagée')}</p></div></div>{!!family.households?.length && <ul className="mt-5 space-y-3">{family.households.map(household => <li key={household.id} className="rounded-xl bg-brand-50 p-3"><p className="text-sm font-semibold text-ink-700">{household.name}</p><ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">{household.members?.map(member => <li key={member.id} className="flex flex-wrap items-center gap-1.5 text-sm"><span>{nameOf(member)}</span><RoleBadges person={member}/></li>)}</ul></li>)}</ul>}<div className="mt-5 flex gap-2"><button className="secondary flex-1 !px-2" onClick={() => navigate(familyPath(String(family.id)))}>{t('Voir la famille')} <Icon name="arrow" size={16}/></button>{family.admin && <button className="icon-button" onClick={() => openOccasion(family)} aria-label={t('Créer une occasion pour {name}', { name: family.name })}><Icon name="calendar" size={19}/></button>}</div></article>)}</div> : <Empty icon="users" title={isHouseholdAdmin ? t('Créez votre première famille') : t('Votre foyer ne fait partie d’aucune famille')} text={isHouseholdAdmin ? t('Réunissez les foyers avec qui vous organisez les cadeaux.') : t('Un admin de votre foyer peut créer une famille ou en rejoindre une.')} action={isHouseholdAdmin ? <button className="primary" onClick={() => setModal('family')}>{t('Créer une famille')}</button> : undefined}/>}
              {isHouseholdAdmin ? <JoinFamily busy={busy} perform={perform}/> : <p className="muted mt-6 rounded-xl bg-brand-50 p-4">{t('Seul un admin du foyer peut rejoindre ou créer une famille.')}</p>}</div>
              {otherHouseholds.length > 0 && <div className="mt-9"><SectionTitle icon="users" kicker={t('DANS VOS FAMILLES')} title={t('Les autres foyers')}/><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{otherHouseholds.map(household => <HouseholdCard key={household.id} household={household} me={me} onPerson={openPerson} onGift={openOffList}/>)}</div></div>}
            </>}
        </>}
        {route.page === 'reservations' && <><SectionTitle icon="gift" kicker={t('CADEAUX EN PRÉPARATION')} title={t('Mes réservations')} action={<button className="secondary" onClick={() => openOffList()}><Icon name="plus" size={17}/> {t('Prévoir un cadeau hors liste')}</button>}/>{route.reservationId && !loading && !reservations.some(reservation => String(reservation.id) === String(route.reservationId)) && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{t('Réservation introuvable ou non accessible.')}</p>}{reservations.length ? <div className="space-y-4">{reservations.map(reservation => <ReservationRow key={reservation.id} reservation={reservation} me={me} users={allPeople} busy={busy} perform={perform} onStatus={changeStatus} focused={String(route.reservationId) === String(reservation.id)}/>)}</div> : <Empty icon="gift" title={t('Aucune réservation pour le moment')} text={t('Explorez les listes de vos proches pour leur préparer une surprise.')} action={<button className="primary" onClick={() => go('families')}>{t('Découvrir les envies')} <Icon name="arrow" size={17}/></button>}/>}</>}
        {route.page === 'history' && <HistoryPanel key={`${me.id}:${location.key}:${locale}`} revision={revision}/>}
        {route.page === 'search' && <SearchPanel key={String(me.id)} revision={revision}/>}
        {route.page === 'profile' && <><SectionTitle icon="user" kicker={t('VOTRE ESPACE')} title={t('Mon profil')}/><div className="compact-panel card max-w-2xl p-6 sm:p-8"><div className="flex items-center gap-4 border-b border-line pb-6"><Avatar person={me} size="lg"/><div><h2 className="font-['Outfit'] text-xl font-semibold">{nameOf(me)}</h2><p className="muted">{t('Votre compte Pensa')}</p></div></div><dl className="space-y-5 py-6"><div><dt className="eyebrow mb-1">{t('ADRESSE E-MAIL')}</dt><dd>{me.email || t('Non renseignée')}</dd></div><div><dt className="eyebrow mb-1">{t('DATE DE NAISSANCE')}</dt><dd>{dateOf(me.birthDate) || t('Non renseignée')}</dd></div></dl><ProfileForm me={me} busy={busy} perform={perform} onSaved={onProfile}/></div><NotificationSettings userId={String(me.id)} onChanged={notificationsChanged}/></>}
        {route.page === 'notifications' && <><NotificationInbox onChanged={notificationsChanged}/><NotificationSettings userId={String(me.id)} onChanged={notificationsChanged}/></>}
        {route.page === 'notFound' && <Empty icon="search" title={t('Page introuvable')} text={t('Cette page n’existe pas ou l’adresse est incorrecte.')} action={<button className="primary" onClick={() => go('dashboard')}>{t('Retour au tableau de bord')}</button>}/>}
      </main>
    </div>
    {modal && <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/50 p-2 lg:p-4" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null) }}><div role="dialog" aria-modal="true" aria-labelledby="modal-title" className="max-h-[calc(100dvh-1rem)] w-full max-w-lg overflow-y-auto rounded-[24px] bg-white p-4 shadow-2xl lg:max-h-[90vh] lg:p-8"><div className="mb-4 flex items-start justify-between gap-3 lg:mb-6"><div className="min-w-0 [overflow-wrap:anywhere]"><p className="eyebrow mb-1">{t('PENSA')}</p><h2 id="modal-title" className="font-['Outfit'] text-2xl font-bold">{t(modal === 'wish' ? 'Ajouter une envie' : modal === 'family' ? 'Créer une famille' : modal === 'occasion' ? 'Nouvelle occasion' : modal === 'editWish' ? 'Modifier l’envie' : modal === 'offList' ? 'Prévoir un cadeau hors liste' : 'Réserver une envie')}</h2></div><button className="icon-button" onClick={() => setModal(null)} aria-label={t('Fermer')}><Icon name="close"/></button></div>
      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {modal === 'wish' && <WishForm owner={wishOwner} busy={busy} perform={perform} handleError={handleError} onClose={() => setModal(null)}/>}
      {modal === 'family' && <form onSubmit={event => { event.preventDefault(); const name = String(new FormData(event.currentTarget).get('name')).trim(); if (name) void perform(() => api('/families', json('POST', { name })), t('Famille créée.')) }}><label className="label" htmlFor="family-name">{t('Nom de la famille')}</label><input className="field" id="family-name" name="name" placeholder={t('Ex. : La famille Martin')} required/><button disabled={busy} className="primary mt-5 w-full">{t('Créer la famille')}</button></form>}
      {modal === 'occasion' && occasionFamily && <OccasionForm family={occasionFamily} busy={busy} perform={perform}/>}
      {modal === 'editWish' && selectedWish && <WishEditForm wish={selectedWish} busy={busy} perform={perform}/>}
      {modal === 'reservation' && selectedWish && <ReservationForm wish={selectedWish} reservations={reservations} occasions={occasions} people={allPeople} me={me} busy={busy} perform={perform}/>}
      {modal === 'offList' && <OffListForm recipient={offListRecipient} occasion={offListOccasion} people={allPeople} me={me} busy={busy} perform={perform}/>}
    </div></div>}
  </div>
}
