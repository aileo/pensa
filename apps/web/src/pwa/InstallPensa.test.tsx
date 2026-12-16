import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocaleContext } from '../language-context'
import { InstallPensa } from './InstallPensa'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  window.dispatchEvent(new Event('appinstalled'))
  vi.restoreAllMocks()
})
const render = () => act(async () => root.render(
  <LocaleContext.Provider value={{ locale: 'en', setLocale: () => {} }}><InstallPensa/></LocaleContext.Provider>,
))

it('opens Android Firefox installation steps when no native prompt is available', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Android 14; Mobile) Firefox/130.0')
  await render()
  await act(async () => host.querySelector('button')!.click())
  expect(host.textContent).toContain('In Firefox')
  expect(host.textContent).toContain('Add to Home Screen')
  expect(host.querySelector('button')?.getAttribute('aria-expanded')).toBe('true')
})

it('uses a browser-provided prompt when available', async () => {
  const prompt = vi.fn().mockResolvedValue(undefined)
  const event = new Event('beforeinstallprompt', { cancelable: true })
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) })
  window.dispatchEvent(event)
  await render()
  await act(async () => host.querySelector('button')!.click())
  expect(prompt).toHaveBeenCalledOnce()
  expect(host.textContent).not.toContain('Add to Home Screen')
})

it('offers iPhone installation steps instead of claiming a native prompt exists', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone) Safari/605.1')
  await render()
  await act(async () => host.querySelector('button')!.click())
  expect(host.textContent).toContain('Share menu')
})
