export const pwaManifest = {
  id: '/',
  name: "Pensa — Organisez les cadeaux, l'esprit tranquille",
  short_name: 'Pensa',
  description: "Organisez les cadeaux de famille, l'esprit tranquille.",
  lang: 'fr',
  start_url: '/',
  scope: '/',
  display: 'standalone' as const,
  background_color: '#fbf8f6',
  theme_color: '#fbf8f6',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' as const },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' as const },
    {
      src: '/favicon.svg',
      sizes: 'any',
      type: 'image/svg+xml',
      purpose: 'any' as const,
    },
  ],
}
