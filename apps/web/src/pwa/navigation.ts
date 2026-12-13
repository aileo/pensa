export function isAppNavigation(url: URL, origin: string, isDevelopment = false) {
  return url.origin === origin
    && url.pathname !== '/api'
    && !url.pathname.startsWith('/api/')
    && (!isDevelopment || url.pathname === '/')
}
