import { expect, it } from 'vitest'
import { pwaManifest } from './manifest'

it('declares an installable standalone app with a usable icon', () => {
  expect(pwaManifest).toMatchObject({
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#fbf8f6',
    background_color: '#fbf8f6',
  })
  expect(pwaManifest.icons).toContainEqual(expect.objectContaining({
    src: '/favicon.svg',
    sizes: 'any',
    type: 'image/svg+xml',
  }))
})
