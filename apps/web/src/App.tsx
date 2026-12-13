import { useEffect, useRef, useState } from 'react'
import { api, ApiError, type Person } from './api'
import { Auth } from './features/auth/Auth'
import { AuthenticatedApp } from './AppShell'
import { LanguageControl } from './language'
import { useTranslation } from './language-context'
import { localizeMessage } from './locale'
import { OfflineWishLists } from './features/offline/OfflineWishLists'
import { clearOfflineSnapshot, readOfflineSnapshot, type OfflineWishSnapshot } from './features/offline/storage'
import './index.css'

function App() {
  const { locale, t } = useTranslation()
  const [account, setAccount] = useState<{ person: Person; session: number } | null>(null)
  const [offlineSnapshot, setOfflineSnapshot] = useState<OfflineWishSnapshot | null>(null)
  const session = useRef(0)
  const [authChecked, setAuthChecked] = useState(false)
  const [authAttempt, setAuthAttempt] = useState(0)
  const [sessionError, setSessionError] = useState('')
  const [offlineError, setOfflineError] = useState('')
  const [offlineActionError, setOfflineActionError] = useState('')
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [error, setError] = useState('')
  const activateAccount = async (person: Person) => {
    const snapshot = await readOfflineSnapshot()
    if (snapshot && snapshot.accountId !== String(person.id)) await clearOfflineSnapshot()
    setOfflineError('')
    setOfflineSnapshot(null)
    setAccount({ person, session: ++session.current })
    setError('')
    setSessionError('')
  }
  const onAuth = (person: Person) => { void activateAccount(person).catch(problem => setError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.'))) }
  const retrySession = () => { setAuthChecked(false); setSessionError(''); setOfflineError(''); setOfflineActionError(''); setAuthAttempt(value => value + 1) }

  useEffect(() => {
    let active = true
    async function checkSession() {
      let person: Person
      try {
        person = await api<Person>('/auth/me')
      } catch (problem) {
        if (!active) return
        if (problem instanceof ApiError && problem.status === 401) {
          try {
            await clearOfflineSnapshot()
            if (active) { setOfflineSnapshot(null); setOfflineError('') }
          } catch (storageError) {
            if (active) setOfflineError(storageError instanceof Error ? localizeMessage(storageError.message, locale) : t('Une erreur inattendue est survenue.'))
          }
          if (active) { setAccount(null); setSessionError('') }
        } else if (problem instanceof ApiError && problem.status === 0) {
          try {
            setOfflineSnapshot(await readOfflineSnapshot())
            setSessionError(problem.message)
          } catch (storageError) {
            setOfflineSnapshot(null)
            setOfflineError(storageError instanceof Error ? localizeMessage(storageError.message, locale) : t('Une erreur inattendue est survenue.'))
            setSessionError(problem.message)
          }
        } else {
          setSessionError(problem instanceof Error ? problem.message : t('Une erreur inattendue est survenue.'))
        }
        if (active) setAuthChecked(true)
        return
      }
      if (!active) return
      try {
        const snapshot = await readOfflineSnapshot()
        if (snapshot && snapshot.accountId !== String(person.id)) await clearOfflineSnapshot()
        if (active) { setOfflineSnapshot(null); setOfflineError('') }
      } catch (storageError) {
        if (active) {
          const message = storageError instanceof Error ? localizeMessage(storageError.message, locale) : t('Une erreur inattendue est survenue.')
          setOfflineError(message)
          setSessionError(message)
          setAuthChecked(true)
        }
        return
      }
      if (active) {
        setSessionError('')
        setAccount(current => current && String(current.person.id) === String(person.id) ? current : { person, session: ++session.current })
        setAuthChecked(true)
      }
    }
    void checkSession()
    return () => { active = false }
  }, [locale, t, authAttempt])

  useEffect(() => {
    if (!offlineSnapshot) return
    const reconnect = () => retrySession()
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [offlineSnapshot])

  const removeOfflineCopy = async () => {
    try { await clearOfflineSnapshot(); setOfflineSnapshot(null) }
    catch (problem) { setOfflineActionError(problem instanceof Error ? localizeMessage(problem.message, locale) : t('Une erreur inattendue est survenue.')) }
  }

  if (!account && !authChecked) return <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-brand-600"><LanguageControl/><p role="status">{t('Chargement de Pensa…')}</p></div>
  if (!account && offlineSnapshot) return <OfflineWishLists snapshot={offlineSnapshot} onRetry={retrySession} onRemove={() => void removeOfflineCopy()} error={offlineActionError}/>
  if (!account && sessionError) return <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6"><LanguageControl/><h1>{t('Vérification de la session impossible')}</h1><p role="alert">{sessionError}</p>{offlineError && <p role="alert">{offlineError}</p>}<button className="primary" onClick={retrySession}>{t('Réessayer')}</button></div>
  if (!account) return <>{offlineError && <p role="alert" className="p-4 text-sm text-amber-900">{offlineError}</p>}<Auth mode={authMode} setMode={setAuthMode} onAuth={onAuth} error={error} setError={setError} /></>
  return <>
    {offlineError && <div role="alert" className="border-b border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{offlineError}</div>}
    {sessionError && <div role="alert" className="border-b border-red-200 bg-red-50 p-4 text-sm text-red-800"><p>{t('Vérification de la session impossible')}: {sessionError}</p><button className="secondary mt-2" onClick={retrySession}>{t('Réessayer')}</button></div>}
    <AuthenticatedApp key={account.session} me={account.person} onLogout={() => { setAccount(null); setSessionError('') }} onProfile={person => setAccount(current => current && { ...current, person })} />
  </>
}

export default App
