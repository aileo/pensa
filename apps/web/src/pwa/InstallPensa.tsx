import { useEffect, useState } from 'react'
import { useTranslation } from '../language-context'

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let pendingPrompt: InstallPrompt | null = null

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault()
  pendingPrompt = event as InstallPrompt
})
window.addEventListener('appinstalled', () => { pendingPrompt = null })

function isInstalled() {
  return window.matchMedia?.('(display-mode: standalone)').matches
    || ('standalone' in navigator && navigator.standalone === true)
}

export function InstallPensa() {
  const { t } = useTranslation()
  const [installed, setInstalled] = useState(isInstalled)
  const [instructions, setInstructions] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    const installedHandler = () => { setInstalled(true); setInstructions(false) }
    window.addEventListener('appinstalled', installedHandler)
    return () => window.removeEventListener('appinstalled', installedHandler)
  }, [])

  async function install() {
    setError(false)
    const prompt = pendingPrompt
    if (!prompt) { setInstructions(value => !value); return }
    pendingPrompt = null
    try { await prompt.prompt(); await prompt.userChoice }
    catch { setError(true); setInstructions(true) }
  }

  if (installed) return null
  const agent = navigator.userAgent
  const ios = /iPhone|iPad|iPod/i.test(agent)
  const android = /Android/i.test(agent)
  const firefox = /Firefox|FxiOS/i.test(agent)
  const message = ios
    ? 'Sur iPhone ou iPad, ouvrez le menu de partage du navigateur et choisissez « Sur l’écran d’accueil ». Si cette option manque, ouvrez Pensa dans Safari et réessayez.'
    : android && firefox
      ? 'Dans Firefox, ouvrez le menu ⋮ et choisissez « Installer » ou « Ajouter à l’écran d’accueil ».'
      : android
        ? 'Ouvrez le menu de votre navigateur et choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».'
        : 'Ouvrez le menu de votre navigateur et recherchez « Installer l’application » ou « Ajouter à l’écran d’accueil ». Cette option dépend du navigateur.'
  return <div className="mb-4">
    <button type="button" className="secondary w-full" aria-expanded={instructions} aria-controls="install-pensa-help" onClick={() => void install()}>{t('Installer Pensa')}</button>
    {instructions && <div id="install-pensa-help" className="mt-2 text-sm text-ink-500">
      {error && <p role="alert">{t('Impossible d’ouvrir l’installation. Suivez les étapes ci-dessous.')}</p>}
      <p>{t(message)}</p>
    </div>}
  </div>
}
