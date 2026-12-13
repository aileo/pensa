import { expect, it } from 'vitest'
import { isAppNavigation } from './navigation'

it('serves the app shell for application routes', () => {
  expect(isAppNavigation(new URL('/notifications?unread=true', 'https://pensa.example'), 'https://pensa.example')).toBe(true)
})

it('does not serve the app shell for API routes', () => {
  expect(isAppNavigation(new URL('/api', 'https://pensa.example'), 'https://pensa.example')).toBe(false)
  expect(isAppNavigation(new URL('/api/auth/me', 'https://pensa.example'), 'https://pensa.example')).toBe(false)
})

it('does not serve the app shell for cross-origin routes', () => {
  expect(isAppNavigation(new URL('/notifications', 'https://external.example'), 'https://pensa.example')).toBe(false)
})

it('limits the development fallback to the Vite entry point', () => {
  expect(isAppNavigation(new URL('/', 'https://pensa.example'), 'https://pensa.example', true)).toBe(true)
  expect(isAppNavigation(new URL('/notifications', 'https://pensa.example'), 'https://pensa.example', true)).toBe(false)
})
